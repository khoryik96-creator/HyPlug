package jobs

// A private link to a job's original JD or an ad's blind JD (1.103.0), for a
// message that cannot carry files (WhatsApp): anyone with the link opens the
// file for at least 90 days, and for 90 more each time it is opened (1.295.1;
// 14 days in all before), since recruiters send the same link again: in a
// message saved as a template, or copied from an older chat. The link names
// its tenant (tnt_….secret); only a hash of the secret is kept, and it is
// checked within that tenant.

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"mime"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// SharedFileLife is how long a private link to a JD opens after it was made or
// last opened.
const SharedFileLife = 90 * 24 * time.Hour

// SharedFile is a private link made for a JD.
type SharedFile struct {
	URL, FileName string
	ExpiresAt     time.Time
}

// What follows the secret is left out: in a message, words typed straight
// after a link become part of it.
var sharedToken = regexp.MustCompile(`^(tnt_[0-9a-hjkmnp-tv-z]{26})\.([A-Za-z0-9_-]{43})`)

func secretHash(secret string) []byte {
	sum := sha256.Sum256([]byte(secret))
	return sum[:]
}

// newSharedSecret draws a link's secret: 43 letters and digits, without "_"
// and "-", since WhatsApp reads "_" around words as italics.
func newSharedSecret() (string, error) {
	raw := make([]byte, 32)
	for {
		if _, err := rand.Read(raw); err != nil {
			return "", err
		}
		if secret := base64.RawURLEncoding.EncodeToString(raw); !strings.ContainsAny(secret, "_-") {
			return secret, nil // about one draw in four
		}
	}
}

// ShareFile makes a private link to one of the job's original JDs
// (jdFileID) or to one of its ads' blind JD as a PDF (adID).
func (s *Service) ShareFile(ctx context.Context, p authz.Principal, jobID string, jdFileID, adID *string) (SharedFile, error) {
	if (jdFileID == nil) == (adID == nil) {
		return SharedFile{}, apperr.Validation(apperr.FieldErrors{{Field: "jdFileId", Message: "choose the original JD or an ad's blind JD"}})
	}
	secret, err := newSharedSecret()
	if err != nil {
		return SharedFile{}, err
	}
	var out SharedFile
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		kind, fileName, err := sharedFileOf(ctx, tx, q, s, jobID, jdFileID, adID)
		if err != nil {
			return err
		}
		row, err := q.CreateSharedFile(ctx, store.CreateSharedFileParams{
			JdFileID: jdFileID, AdID: adID, TokenHash: secretHash(secret), CreatedBy: p.UserID, ExpiresAt: time.Now().Add(SharedFileLife),
		})
		if err != nil {
			return err
		}
		out = SharedFile{URL: strings.TrimRight(s.publicURL, "/") + "/v1/public/shared-files/" + p.TenantID + "." + secret, FileName: fileName, ExpiresAt: row.ExpiresAt}
		return audit.Record(ctx, tx, audit.Entry{Action: "job.file_shared", EntityType: "job", EntityID: jobID, Changes: map[string]any{
			"kind": kind, "jdFileId": jdFileID, "adId": adID, "sharedFileId": row.ID, "expiresAt": row.ExpiresAt,
		}})
	})
	return out, err
}

// sharedFileOf checks the JD or ad is the job's own, and names its file.
func sharedFileOf(ctx context.Context, tx pgx.Tx, q *store.Queries, s *Service, jobID string, jdFileID, adID *string) (kind, fileName string, err error) {
	if jdFileID != nil {
		jd, err := q.JdFileJob(ctx, *jdFileID)
		if database.IsNoRows(err) || (err == nil && deref(jd.JobID) != jobID) {
			return "", "", apperr.NotFound("job description")
		}
		return "original", jd.FileName, err
	}
	row, err := getAdRow(ctx, q, *adID)
	if err != nil {
		return "", "", err
	}
	if row.JobOrderID != jobID {
		return "", "", apperr.NotFound("job ad")
	}
	ad := adFromRow(row)
	if err := s.withBlind(ctx, tx, &ad); err != nil {
		return "", "", err
	}
	return "blind", ExportFileName(ad.Blind.Title, "blind", "pdf"), nil
}

// OpenSharedFile returns the file a private link opens, counting the visit and
// moving the link's end on; not found when it has ended, is not one, or its
// job is in the bin.
func (s *Service) OpenSharedFile(ctx context.Context, token string) (JDDownload, error) {
	m := sharedToken.FindStringSubmatch(token)
	if m == nil {
		return JDDownload{}, apperr.NotFound("shared file")
	}
	p := authz.System(m[1])
	var row store.OpenSharedFileRow
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		row, err = store.New(tx).OpenSharedFile(ctx, store.OpenSharedFileParams{TokenHash: secretHash(m[2]), OpenUntil: time.Now().Add(SharedFileLife)})
		if database.IsNoRows(err) {
			return apperr.NotFound("shared file")
		}
		if err != nil {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "job.shared_file_opened", EntityType: "job_shared_file", EntityID: row.ID,
			Changes: map[string]any{"expiresAt": row.ExpiresAt}})
	})
	if err != nil {
		return JDDownload{}, err
	}
	if row.JdFileID != nil {
		return s.JDFileData(ctx, p, *row.JdFileID)
	}
	ad, err := s.ExportAd(ctx, p, *row.AdID, "blind", "pdf")
	return JDDownload{FileName: ad.FileName, ContentType: "application/pdf", Data: ad.Data}, err
}

// ShareJobFile handles POST /v1/jobs/{jobId}/shared-files.
func (h *HTTP) ShareJobFile(ctx context.Context, req api.ShareJobFileRequestObject) (api.ShareJobFileResponseObject, error) {
	f, err := h.svc.ShareFile(ctx, authz.MustFromContext(ctx), req.JobId, req.Body.JdFileId, req.Body.AdId)
	if err != nil {
		return nil, err
	}
	return api.ShareJobFile201JSONResponse{Url: f.URL, FileName: f.FileName, ExpiresAt: f.ExpiresAt}, nil
}

// sharedGone is the page a link that opens nothing shows, to the candidate
// holding it. It names each reason, as none is certain: a link whose JD was
// deleted is gone with it.
const sharedGone = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Link not available</title></head>` +
	`<body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5;color:#1f2937"><h1 style="font-size:1.4rem">This link does not open</h1>` +
	`<p>The job description may have been replaced or taken down, the link may not have been used for 90 days, or part of it may be missing.</p>` +
	`<p>Ask the recruiter who sent it for a new one.</p></body></html>`

// OpenSharedJobFile handles GET /v1/public/shared-files/{token}: a PDF opens
// in the browser; any other file (a Word JD) downloads, never shown as a page.
func (h *HTTP) OpenSharedJobFile(ctx context.Context, req api.OpenSharedJobFileRequestObject) (api.OpenSharedJobFileResponseObject, error) {
	f, err := h.svc.OpenSharedFile(ctx, req.Token)
	if e, ok := apperr.As(err); ok && e.Code == api.ErrorCodeNOTFOUND {
		return api.OpenSharedJobFile404TexthtmlResponse{Body: strings.NewReader(sharedGone), ContentLength: int64(len(sharedGone))}, nil
	}
	if err != nil {
		return nil, err
	}
	if f.ContentType == "application/pdf" {
		disposition := mime.FormatMediaType("inline", map[string]string{"filename": f.FileName})
		return api.OpenSharedJobFile200ApplicationpdfResponse{Body: bytes.NewReader(f.Data), ContentLength: int64(len(f.Data)),
			Headers: api.OpenSharedJobFile200ResponseHeaders{ContentDisposition: &disposition}}, nil
	}
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": f.FileName})
	return api.OpenSharedJobFile200ApplicationoctetStreamResponse{Body: bytes.NewReader(f.Data), ContentLength: int64(len(f.Data)),
		Headers: api.OpenSharedJobFile200ResponseHeaders{ContentDisposition: &disposition}}, nil
}
