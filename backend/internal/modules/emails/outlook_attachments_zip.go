package emails

// Download all: a message's file attachments in one .zip, as Outlook's
// "Download all" does. The zip is sent as it is made, each file copied from
// Outlook as it arrives: the first bytes go out at once, nothing waits for
// every file, and no file is held in memory whole. Few are made at once
// (zipSlots).

import (
	"archive/zip"
	"context"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// outlookZipLimit is the most the files of one message may weigh together.
const outlookZipLimit = 60 << 20

// outlookZipFileTime is how long each file may take to reach the person: the
// server's write time limit is moved on by this much as each file starts.
const outlookZipFileTime = 2 * time.Minute

// zipNames gives each file a name of its own in the zip: a second "CV.pdf"
// is "CV (2).pdf" (names compared ignoring case, as Windows does).
type zipNames map[string]bool

func (n zipNames) take(name string) string {
	ext := path.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	out := name
	for i := 2; n[strings.ToLower(out)]; i++ {
		out = stem + " (" + strconv.Itoa(i) + ")" + ext
	}
	n[strings.ToLower(out)] = true
	return out
}

// zipSlots limits how many zips are made at once: each holds a connection
// to Outlook per file and a deflate buffer.
type zipSlots struct {
	mu            sync.Mutex
	perUser       map[string]int
	total         int
	userMax, most int
}

// newZipSlots allows two zips per person, four on the server.
func newZipSlots() *zipSlots { return &zipSlots{perUser: map[string]int{}, userMax: 2, most: 4} }

// take reserves a slot for the user; false when they or the server have
// none free. release gives it back (once).
func (z *zipSlots) take(user string) (release func(), ok bool) {
	z.mu.Lock()
	defer z.mu.Unlock()
	if z.total >= z.most || z.perUser[user] >= z.userMax {
		return nil, false
	}
	z.total++
	z.perUser[user]++
	var once sync.Once
	return func() {
		once.Do(func() {
			z.mu.Lock()
			defer z.mu.Unlock()
			z.total--
			if z.perUser[user]--; z.perUser[user] <= 0 {
				delete(z.perUser, user)
			}
		})
	}, true
}

func zipsBusy() error {
	return apperr.New(api.ErrorCodeOUTLOOKDOWNLOADSBUSY,
		"Other attachment downloads are still being made. Try again when one has finished.")
}

// outlookZip is a zip ready to be sent: the files to put in it and what is
// left out. Its slot is held until it has been sent.
type outlookZip struct {
	ctx           context.Context //nolint:containedctx // the request's, for the files fetched while the response is written
	svc           *Service
	token, target string
	files         []outlookAttachment
	leftOut       []string
	release       func()
}

func (s *Service) downloadAllOutlookAttachments(ctx context.Context, p authz.Principal, messageID string) (*outlookZip, error) {
	release, ok := s.zips.take(p.TenantID + "/" + p.UserID)
	if !ok {
		return nil, zipsBusy()
	}
	z, err := s.planOutlookZip(ctx, p, messageID)
	if err != nil {
		release()
		return nil, err
	}
	z.release = release
	return z, nil
}

func (s *Service) planOutlookZip(ctx context.Context, p authz.Principal, messageID string) (*outlookZip, error) {
	target, token, err := s.outlookAttachmentAccess(ctx, p, messageID)
	if err != nil {
		return nil, err
	}
	var page outlookPage[outlookAttachment]
	if err := s.outlookRequest(ctx, token, http.MethodGet, target+outlookAttachmentFields+"&$top="+strconv.Itoa(outlookAttachmentPage), nil, &page); err != nil {
		return nil, outlookFailure(err, false)
	}
	if page.Value == nil {
		return nil, outlookFailure(&outlookGraphError{status: http.StatusBadGateway}, false)
	}
	z := &outlookZip{ctx: ctx, svc: s, token: token, target: target}
	var total int64
	for _, a := range *page.Value {
		if a.IsInline || !a.file() || !outlookGraphID.MatchString(a.ID) {
			continue
		}
		if a.Size < 0 || a.Size > outlookAttachmentLimit {
			z.leftOut = append(z.leftOut, outlookAttachmentName(a.Name)+": over 20 MB; download it from Outlook")
			continue
		}
		z.files = append(z.files, a)
		total += a.Size
	}
	if len(z.files) == 0 {
		return nil, apperr.NotFound("Outlook file attachment")
	}
	if total > outlookZipLimit {
		return nil, apperr.New(api.ErrorCodeOUTLOOKATTACHMENTTOOLARGE,
			"These attachments are over 60 MB together. Download them one by one, or from Outlook.")
	}
	if page.Next != "" {
		z.leftOut = append(z.leftOut, "more attachments than shown here: open the message in Outlook for the rest")
	}
	return z, nil
}

// write makes the zip into w, each file as Outlook sends it. A file Outlook
// will not give is left out (and said so); one cut off half-way stops the
// zip, as its entry cannot be taken back. deadline moves the response's
// write time limit on before each file.
func (z *outlookZip) write(w io.Writer, deadline func(time.Time)) error {
	archive := zip.NewWriter(w)
	names := zipNames{}
	now := time.Now()
	leftOut := z.leftOut
	for _, a := range z.files {
		deadline(time.Now().Add(outlookZipFileTime))
		name := outlookAttachmentName(a.Name)
		response, err := z.svc.openOutlookResponse(z.ctx, z.token, http.MethodGet, z.target+"/"+url.PathEscape(a.ID)+"/$value", nil, "")
		if err == nil && response.StatusCode != http.StatusOK {
			_ = response.Body.Close()
			err = fmt.Errorf("outlook answered %d", response.StatusCode)
		}
		if err != nil {
			if z.ctx.Err() != nil {
				return z.ctx.Err()
			}
			leftOut = append(leftOut, name+": Outlook did not give it; download it from Outlook")
			continue
		}
		entry, err := archive.CreateHeader(&zip.FileHeader{Name: names.take(name), Method: zip.Deflate, Modified: now})
		if err == nil {
			var n int64
			n, err = io.Copy(entry, io.LimitReader(response.Body, outlookAttachmentLimit+1))
			if err == nil && n > outlookAttachmentLimit {
				err = attachmentTooLarge()
			}
		}
		_ = response.Body.Close()
		if err != nil {
			return err
		}
	}
	if len(leftOut) > 0 {
		entry, err := archive.CreateHeader(&zip.FileHeader{Name: names.take("Left out.txt"), Method: zip.Deflate, Modified: now})
		if err != nil {
			return err
		}
		if _, err := fmt.Fprintf(entry, "Not in this zip:\r\n- %s\r\n", strings.Join(leftOut, "\r\n- ")); err != nil {
			return err
		}
	}
	return archive.Close()
}

// VisitDownloadAllOutlookAttachmentsResponse sends the zip as it is made
// (its length is not known until then), and gives its slot back.
func (z *outlookZip) VisitDownloadAllOutlookAttachmentsResponse(w http.ResponseWriter) error {
	defer z.release()
	control := http.NewResponseController(w)
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": "Attachments.zip"}))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_ = control.Flush() // the headers at once: the download starts
	return z.write(w, func(at time.Time) { _ = control.SetWriteDeadline(at) })
}

// DownloadAllOutlookAttachments handles GET /v1/outlook/messages/{messageId}/attachments/zip.
func (h *HTTP) DownloadAllOutlookAttachments(ctx context.Context, r api.DownloadAllOutlookAttachmentsRequestObject) (api.DownloadAllOutlookAttachmentsResponseObject, error) {
	p, err := mailboxUser(ctx)
	if err != nil {
		return nil, err
	}
	z, err := h.svc.downloadAllOutlookAttachments(ctx, p, r.MessageId)
	if err != nil {
		return nil, err
	}
	return z, nil
}
