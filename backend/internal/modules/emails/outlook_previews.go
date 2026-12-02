package emails

// Word attachments previewed as Outlook previews them. When someone opens a
// Word file (.docx, .doc, .rtf or .odt) attached to an email or draft, a copy
// of it goes to the AI worker, which makes a PDF of it with LibreOffice, as it
// does for CVs and job descriptions (email.attachment_render_pdf); the
// browser asks until it is ready, then shows it. The PDF is the person's own,
// like their mailbox index: kept a day (email.attachment_pdfs_expire, queued
// with it), and forgotten at once when Outlook sync is turned off or another
// mailbox is connected (dropOutlookIndex). A file larger than the AI worker
// takes (a candidate's upload limit) is refused before it is fetched.

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/pdfcopy"
)

// How long a PDF is kept (made again after), and when one is made again:
// still not made after 30 minutes with no job for it, or failed 10 minutes
// ago (ForgetStaleOutlookPreview, on the database's clock).
const (
	previewKept    = 24 * time.Hour     // the expiry job runs this long after a PDF is asked for
	previewLinkTTL = 7 * 24 * time.Hour // the worker's link to the copy (it works only while its job waits or runs)
	previewNotMade = "No PDF could be made of this file."
)

// previewKinds are a preview's jobs: while one waits or runs, it is not made again.
var previewKinds = []api.JobKind{api.JobKindEmailAttachmentRenderPdf, api.JobKindEmailAttachmentPdfRendered}

// previewLimit is the largest attachment previewed: what the AI worker
// downloads (a candidate's upload limit), and never more than an attachment
// is fetched at all.
func (s *Service) previewLimit() int64 {
	if s.deps.Documents != nil {
		return min(s.deps.Documents.MaxUploadBytes(), outlookAttachmentLimit)
	}
	return outlookAttachmentLimit
}

// sizeSaid is a limit as people read it: "10 MB", "500 KB".
func sizeSaid(bytes int64) string {
	if bytes >= 1<<20 {
		return fmt.Sprintf("%d MB", (bytes+(1<<19))>>20)
	}
	return fmt.Sprintf("%d KB", max(1, (bytes+512)>>10))
}

func previewTooLarge(limit int64) func() error {
	return func() error {
		return apperr.New(api.ErrorCodeOUTLOOKATTACHMENTTOOLARGE,
			"This file is over "+sizeSaid(limit)+", too large to preview. Download it to open it in Word.")
	}
}

// previewKey is how an attachment is known in the table: its Outlook id is
// long, so its hash.
func previewKey(graphID []byte) string {
	sum := sha256.Sum256(graphID)
	return hex.EncodeToString(sum[:])
}

func previewOut(row store.EmailOutlookPreview) api.OutlookAttachmentPdf {
	out := api.OutlookAttachmentPdf{Status: api.PdfStatus(row.Status), Error: nullable.NewNullNullable[string]()}
	if row.Error != nil {
		out.Error = nullable.NewNullableWithValue(*row.Error)
	}
	return out
}

// previewFiles are the stored files of forgotten PDFs: deleted once the
// transaction that forgot them has committed.
func previewFiles(rows []store.EmailOutlookPreview) []string {
	var keys []string
	for _, r := range rows {
		for _, k := range []*string{r.SourceKey, r.PdfKey} {
			if k != nil {
				keys = append(keys, *k)
			}
		}
	}
	return keys
}

func (s *Service) deleteFiles(ctx context.Context, keys []string) {
	for _, k := range keys {
		if err := s.files.Delete(k); err != nil {
			logx.From(ctx).Warn("outlook preview: could not delete a file", "error", err)
		}
	}
}

// attachmentKey checks an attachment id from a link and gives its key.
func attachmentKey(attachmentID string) (string, error) {
	id, err := base64.RawURLEncoding.Strict().DecodeString(attachmentID)
	if err != nil || !outlookGraphID.Match(id) {
		return "", apperr.NotFound("Outlook attachment")
	}
	return previewKey(id), nil
}

// makeOutlookPreview starts the PDF of a Word attachment, or says how it is
// going. A copy of the attachment is fetched from Outlook only the first time.
func (s *Service) makeOutlookPreview(ctx context.Context, p authz.Principal, messageID, attachmentID string) (api.OutlookAttachmentPdf, error) {
	key, err := attachmentKey(attachmentID)
	if err != nil {
		return api.OutlookAttachmentPdf{}, err
	}
	row, found, err := s.outlookPreview(ctx, p, messageID, key)
	if err != nil || found {
		return previewOut(row), err
	}
	limit := s.previewLimit()
	data, name, err := s.downloadOutlookAttachmentUpTo(ctx, p, messageID, attachmentID, limit, previewTooLarge(limit))
	if err != nil {
		return api.OutlookAttachmentPdf{}, err
	}
	if kind, ok := filekind.Detect(name, data); !ok || !filekind.Office(kind) {
		return api.OutlookAttachmentPdf{}, apperr.Validation(apperr.FieldErrors{{Field: "attachmentId",
			Message: "is not a Word file (.docx, .doc, .rtf or .odt), so no PDF is made of it"}})
	}
	source := p.TenantID + "/omp_" + newKey()
	if err := s.files.Put(source, data); err != nil {
		return api.OutlookAttachmentPdf{}, err
	}
	var out api.OutlookAttachmentPdf
	added := false
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		added = false
		q := store.New(tx)
		if _, _, err := loadOutlookMessage(ctx, q, p.UserID, messageID); err != nil {
			return err // gone, or Outlook disconnected, while the copy was fetched
		}
		// Held until committed, so turning Outlook sync off now waits, then forgets this PDF too.
		if _, err := q.LockOutlookPreviewMessage(ctx, messageID); database.IsNoRows(err) {
			return apperr.NotFound("Outlook message")
		} else if err != nil {
			return err
		}
		row, err := q.AddOutlookPreview(ctx, store.AddOutlookPreviewParams{MessageID: messageID, Attachment: key, FileName: name, SourceKey: &source})
		if database.IsNoRows(err) { // asked for at the same moment elsewhere: that one makes it
			row, err = q.OutlookPreview(ctx, store.OutlookPreviewParams{MessageID: messageID, Attachment: key})
			out = previewOut(row)
			return err
		}
		if err != nil {
			return err
		}
		added = true
		if _, err := jobqueue.Enqueue(ctx, tx, p.TenantID, api.JobKindEmailAttachmentRenderPdf, api.OutlookAttachmentRenderPdfJob{
			PreviewId: row.ID, DownloadUrl: s.files.SignedURL(source, previewLinkTTL),
		}); err != nil {
			return err
		}
		if _, err := jobqueue.EnqueueAt(ctx, tx, p.TenantID, api.JobKindEmailAttachmentPdfsExpire, api.OutlookAttachmentPdfsExpireJob{},
			row.CreatedAt.Add(previewKept+time.Minute)); err != nil {
			return err
		}
		out = previewOut(row)
		return audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdf_requested", EntityType: "outlook_preview", EntityID: row.ID})
	})
	if err != nil || !added {
		s.deleteFiles(ctx, []string{source})
	}
	return out, err
}

// outlookPreview is the PDF asked for before, if any, of an attachment of the
// person's own email or draft. One to make again is forgotten (and made again
// by the caller): still not made long after it was asked for with no job for
// it, failed a while ago, or ready but its file gone (removed when a clean-up
// was rolled back).
func (s *Service) outlookPreview(ctx context.Context, p authz.Principal, messageID, key string) (store.EmailOutlookPreview, bool, error) {
	var row store.EmailOutlookPreview
	var found bool
	var stale []string
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		found, stale = false, nil
		q := store.New(tx)
		if _, _, err := loadOutlookMessage(ctx, q, p.UserID, messageID); err != nil {
			return err
		}
		r, err := q.OutlookPreview(ctx, store.OutlookPreviewParams{MessageID: messageID, Attachment: key})
		if database.IsNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		waiting := false // a job for it waits or runs (a busy worker): it comes
		if r.Status == string(api.PdfStatusQueued) {
			if waiting, err = jobqueue.Active(ctx, tx, previewKinds, "previewId", r.ID); err != nil {
				return err
			}
		}
		missing := r.Status == string(api.PdfStatusReady) && r.PdfKey != nil && !s.fileThere(*r.PdfKey)
		if !waiting {
			gone, err := q.ForgetStaleOutlookPreview(ctx, store.ForgetStaleOutlookPreviewParams{ID: r.ID, FileMissing: missing})
			if err == nil {
				stale = previewFiles([]store.EmailOutlookPreview{gone})
				return audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdf_forgotten", EntityType: "outlook_preview", EntityID: gone.ID,
					Changes: map[string]any{"status": gone.Status, "why": "made again"}})
			}
			if !database.IsNoRows(err) {
				return err
			}
		}
		row, found = r, true
		return nil
	})
	if err == nil {
		s.deleteFiles(ctx, stale)
	}
	return row, found, err
}

// fileThere reports whether a stored file can be opened.
func (s *Service) fileThere(key string) bool {
	f, err := s.files.Open(key)
	if err != nil {
		return false
	}
	_ = f.Close()
	return true
}

// outlookPreviewPdf opens the PDF made of an attachment of the person's own
// email or draft.
func (s *Service) outlookPreviewPdf(ctx context.Context, p authz.Principal, messageID, attachmentID string) (io.ReadCloser, string, error) {
	key, err := attachmentKey(attachmentID)
	if err != nil {
		return nil, "", err
	}
	var row store.EmailOutlookPreview
	err = database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		if _, _, err := loadOutlookMessage(ctx, q, p.UserID, messageID); err != nil {
			return err
		}
		row, err = q.OutlookPreview(ctx, store.OutlookPreviewParams{MessageID: messageID, Attachment: key})
		return err
	})
	if database.IsNoRows(err) || err == nil && row.PdfKey == nil {
		return nil, "", apperr.NotFound("PDF of this attachment")
	}
	if err != nil {
		return nil, "", err
	}
	f, err := s.files.Open(*row.PdfKey)
	if errors.Is(err, os.ErrNotExist) { // forgotten a moment ago
		return nil, "", apperr.NotFound("PDF of this attachment")
	}
	return f, pdfcopy.FileName(row.FileName), err
}

// savePreviewPdf handles email.attachment_pdf_rendered: the PDF, or why it
// could not be made. The attachment's copy is no longer needed either way.
func (s *Service) savePreviewPdf(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var result api.OutlookAttachmentPdfRenderedJob
	if err := job.Decode(&result); err != nil {
		return err
	}
	saved, err := pdfcopy.Save(s.files, job.TenantID, result.PreviewId, job.ID, result.PdfBase64, result.Error)
	if err != nil {
		return err
	}
	source, err := store.New(tx).SaveOutlookPreview(ctx, store.SaveOutlookPreviewParams{
		ID: result.PreviewId, Status: saved.Status, PdfKey: saved.Key, Error: saved.Error,
	})
	if database.IsNoRows(err) {
		// Forgotten meanwhile (a day old, Outlook turned off), or not waited
		// for: this result's own file goes, unless it is the live copy (this
		// same job, run twice at once, saved it first).
		logx.From(ctx).Info("outlook preview gone or not waited for; dropping its PDF", "preview_id", result.PreviewId)
		live, err := store.New(tx).OutlookPreviewPdfKey(ctx, result.PreviewId)
		if err != nil && !database.IsNoRows(err) {
			return err
		}
		if pdfcopy.Superseded(saved.Key, live) {
			s.deleteFiles(ctx, []string{*saved.Key})
		}
		return nil
	}
	if err != nil {
		return err
	}
	if source != nil {
		s.deleteFiles(ctx, []string{*source})
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdf_made", EntityType: "outlook_preview", EntityID: result.PreviewId,
		Changes: map[string]any{"status": saved.Status}})
}

// expirePreviews handles email.attachment_pdfs_expire: the company's PDFs
// kept a day go, with their files (as the system: whoever asked for them,
// even someone since gone or no longer allowed Outlook).
func (s *Service) expirePreviews(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	gone, err := store.New(tx).ExpireOutlookPreviews(ctx)
	if err != nil || len(gone) == 0 {
		return err
	}
	if len(gone) == 500 { // more than one batch: the rest next
		if _, err := jobqueue.Enqueue(ctx, tx, job.TenantID, api.JobKindEmailAttachmentPdfsExpire, api.OutlookAttachmentPdfsExpireJob{}); err != nil {
			return err
		}
	}
	if err := audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdfs_expired", EntityType: "outlook_preview", EntityID: gone[0].ID,
		Changes: map[string]any{"count": len(gone)}}); err != nil {
		return err
	}
	s.deleteFiles(ctx, previewFiles(gone))
	return nil
}

// previewDied ends a PDF whose AI job ended without a result (failed for
// good, or cancelled after a restore): it is failed, not waited for, unless
// another job for it is under way.
func (s *Service) previewDied(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
	var p api.OutlookAttachmentRenderPdfJob
	if err := job.Decode(&p); err != nil {
		return err
	}
	kinds := []api.JobKind{api.JobKindEmailAttachmentRenderPdf, api.JobKindEmailAttachmentPdfRendered}
	if active, err := jobqueue.Active(ctx, tx, kinds, "previewId", p.PreviewId); err != nil || active {
		return err
	}
	failed, msg := string(api.PdfStatusFailed), previewNotMade
	source, err := store.New(tx).SaveOutlookPreview(ctx, store.SaveOutlookPreviewParams{ID: p.PreviewId, Status: failed, Error: &msg})
	if database.IsNoRows(err) {
		return nil // forgotten, or no longer waited for
	}
	if err != nil {
		return err
	}
	if source != nil {
		s.deleteFiles(ctx, []string{*source})
	}
	return audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdf_failed", EntityType: "outlook_preview", EntityID: p.PreviewId,
		Changes: map[string]any{"why": string(job.Kind)}})
}

// dropOutlookIndex forgets the mailbox's index (Outlook sync turned off, or
// another mailbox connected) and the PDFs of its attachments, whose files
// the caller deletes once committed.
func dropOutlookIndex(ctx context.Context, q *store.Queries) ([]string, error) {
	// The index first: removing its emails waits for a PDF being asked for
	// (LockOutlookPreviewMessage) to be added, so the next statement sees it.
	if err := q.RemoveOutlookSync(ctx); err != nil {
		return nil, err
	}
	gone, err := q.ForgetOutlookPreviews(ctx)
	return previewFiles(gone), err
}

// MakeOutlookAttachmentPdf handles POST /v1/outlook/messages/{messageId}/attachments/{attachmentId}/pdf.
func (h *HTTP) MakeOutlookAttachmentPdf(ctx context.Context, r api.MakeOutlookAttachmentPdfRequestObject) (api.MakeOutlookAttachmentPdfResponseObject, error) {
	p, err := mailboxUser(ctx)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.makeOutlookPreview(ctx, p, r.MessageId, r.AttachmentId)
	if err != nil {
		return nil, err
	}
	return api.MakeOutlookAttachmentPdf202JSONResponse(out), nil
}

// GetOutlookAttachmentPdf handles GET /v1/outlook/messages/{messageId}/attachments/{attachmentId}/pdf.
func (h *HTTP) GetOutlookAttachmentPdf(ctx context.Context, r api.GetOutlookAttachmentPdfRequestObject) (api.GetOutlookAttachmentPdfResponseObject, error) {
	p, err := mailboxUser(ctx)
	if err != nil {
		return nil, err
	}
	f, name, err := h.svc.outlookPreviewPdf(ctx, p, r.MessageId, r.AttachmentId)
	if err != nil {
		return nil, err
	}
	disposition := mime.FormatMediaType("inline", map[string]string{"filename": name})
	return api.GetOutlookAttachmentPdf200ApplicationoctetStreamResponse{
		Body: f, Headers: api.GetOutlookAttachmentPdf200ResponseHeaders{ContentDisposition: disposition, CacheControl: "private, no-store"},
	}, nil
}
