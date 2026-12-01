package emails

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

const outlookReadingFields = "?$select=body,from,sender,toRecipients,ccRecipients,sentDateTime,importance"

// outlookBody is a message as the reading pane shows it: who it is from and
// to, its formatting made safe, and its plain text. Outlook is read after
// the transaction that checks who may read it ends.
func (s *Service) outlookBody(ctx context.Context, p authz.Principal, id string) (api.OutlookMessageBody, error) {
	out := api.OutlookMessageBody{To: []api.OutlookPerson{}, Cc: []api.OutlookPerson{}, Importance: api.OutlookMessageBodyImportanceNormal,
		Html: apiconv.OrNull[string](nil), From: apiconv.OrNull[api.OutlookPerson](nil), SentAt: apiconv.OrNull[time.Time](nil)}
	var path, token string
	// Reading only: never the mailbox's lock, which a sync holds while it
	// fetches from Microsoft (up to 45 s); the message opens at once instead.
	// A token refreshed meanwhile is saved on its own (mailboxAccess).
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		box, row, err := loadOutlookMessage(ctx, store.New(tx), p.UserID, id)
		if err != nil {
			return err
		}
		if token, err = s.mailboxAccess(ctx, box); err != nil {
			return outlookFailure(err, false)
		}
		path = s.outlookMessagePath(row)
		return nil
	})
	if err != nil {
		return out, err
	}
	var remote outlookRemoteMessage
	if err := s.outlookRequest(ctx, token, http.MethodGet, path+outlookReadingFields, nil, &remote); err != nil {
		return out, outlookFailure(err, false)
	}
	from := remote.From
	if from.EmailAddress.Address == "" {
		from = remote.Sender
	}
	if from.EmailAddress.Address != "" {
		sender := person(from)
		out.From = apiconv.OrNull(&sender)
	}
	for _, r := range remote.ToRecipients {
		out.To = append(out.To, person(r))
	}
	for _, r := range remote.CcRecipients {
		out.Cc = append(out.Cc, person(r))
	}
	if !remote.SentDateTime.IsZero() {
		out.SentAt = apiconv.OrNull(&remote.SentDateTime)
	}
	switch strings.ToLower(remote.Importance) {
	case "high":
		out.Importance = api.OutlookMessageBodyImportanceHigh
	case "low":
		out.Importance = api.OutlookMessageBodyImportanceLow
	}
	body := remote.Body.Content
	if strings.EqualFold(remote.Body.ContentType, "html") {
		if len(body) <= readingHTMLLimit {
			shown, blocked := readableHTML(body, s.inlineImages(ctx, token, path, contentIDs(body)))
			if shown != "" {
				out.Html = apiconv.OrNull(&shown)
				out.BlockedImages = blocked
			}
		}
		body = TextFromHTML(SanitizeHTML(body))
	}
	out.Text = truncate(body, 40000)
	out.Truncated = out.Text != body && out.Html.IsNull()
	return out, nil
}

// pictureLike: a file that may be a picture, by its type or its name.
func pictureLike(contentType, name string) bool {
	if strings.HasPrefix(strings.ToLower(contentType), "image/") {
		return true
	}
	switch strings.ToLower(path.Ext(name)) {
	case ".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp":
		return true
	}
	return false
}

func person(r outlookRecipient) api.OutlookPerson {
	return api.OutlookPerson{Name: truncate(strings.TrimSpace(r.EmailAddress.Name), 300), Address: truncate(strings.TrimSpace(r.EmailAddress.Address), 320)}
}

// inlineImagesAtOnce is how many pictures sent with a message are fetched
// from Outlook at the same time (a signature's logo, banner and icons).
const inlineImagesAtOnce = 4

// inlineImages are the pictures sent with a message that its HTML shows
// (content id -> data: URI), within limits; one that cannot be had is left
// out (the message shows its alt text). Those marked inline are fetched
// several at once; then, for any still missing, pictures some mail apps send
// unmarked (or as a plain file type), one by one until all are found.
func (s *Service) inlineImages(ctx context.Context, token, path string, wanted map[string]bool) map[string]string {
	out := map[string]string{}
	if len(wanted) == 0 {
		return out
	}
	var page outlookPage[outlookAttachment]
	if s.outlookRequest(ctx, token, http.MethodGet, path+"/attachments?$select=id,name,size,isInline,contentType&$top=50", nil, &page) != nil || page.Value == nil {
		return out
	}
	var marked, unmarked []outlookAttachment
	for _, a := range *page.Value {
		if !a.file() || a.Size <= 0 || a.Size > inlineImageLimit || !outlookGraphID.MatchString(a.ID) {
			continue
		}
		if a.IsInline {
			marked = append(marked, a)
		} else if pictureLike(a.ContentType, a.Name) {
			unmarked = append(unmarked, a)
		}
	}
	marked = marked[:min(len(marked), inlineImagesAtMost)]
	var mu sync.Mutex
	total := 0
	keep := func(id, uri string, size int) {
		mu.Lock()
		defer mu.Unlock()
		if out[id] == "" && total+size <= inlineImagesLimit {
			total += size
			out[id] = uri
		}
	}
	var wg sync.WaitGroup
	slots := make(chan struct{}, inlineImagesAtOnce)
	for _, a := range marked {
		wg.Add(1)
		go func() {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			if id, uri, size := s.inlineImage(ctx, token, path, a.ID, wanted); uri != "" {
				keep(id, uri, size)
			}
		}()
	}
	wg.Wait()
	for i, a := range unmarked {
		if len(out) >= len(wanted) || len(marked)+i >= inlineImagesAtMost {
			break
		}
		if id, uri, size := s.inlineImage(ctx, token, path, a.ID, wanted); uri != "" {
			keep(id, uri, size)
		}
	}
	return out
}

// inlineImage is one picture sent with a message, if its HTML shows it: its
// content id, as a data: URI, and its size; "" for anything else.
func (s *Service) inlineImage(ctx context.Context, token, path, attachmentID string, wanted map[string]bool) (string, string, int) {
	var file struct {
		ContentID, ContentType, ContentBytes string
	}
	if s.outlookRequest(ctx, token, http.MethodGet, path+"/attachments/"+url.PathEscape(attachmentID), nil, &file) != nil {
		return "", "", 0
	}
	id := contentID(file.ContentID)
	if !wanted[id] {
		return "", "", 0
	}
	data, err := base64.StdEncoding.DecodeString(file.ContentBytes)
	if err != nil || len(data) > inlineImageLimit {
		return "", "", 0
	}
	// The type the bytes are, whatever the file says it is.
	kind := strings.SplitN(http.DetectContentType(data), ";", 2)[0]
	if !imageTypes[kind] {
		return "", "", 0
	}
	return id, "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(data), len(data)
}
