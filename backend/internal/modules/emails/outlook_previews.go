package emails

// Word attachments previewed as Outlook previews them. When someone opens a
// Word file (.docx, .doc, .rtf or .odt) attached to an email or draft, a copy
// of it goes to the AI worker, which makes a PDF of it with LibreOffice, as it
// does for CVs and job descriptions (email.attachment_render_pdf); the
// browser asks until it is ready, then shows it. The PDF is the person's own,
// like their mailbox index: kept a day (previewKept), and forgotten with its
// email or draft, or when Outlook sync is turned off or the mailbox changed
// (forgetOldPreviews runs with each sync; dropOutlookIndex).

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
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

const (
	previewKept    = 24 * time.Hour     // a PDF is made again after this
	previewTooLong = 30 * time.Minute   // still not made (the worker was down): made again
	previewLinkTTL = 7 * 24 * time.Hour // the worker's link to the copy (it works only while its job waits or runs)
)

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
	data, name, err := s.downloadOutlookAttachment(ctx, p, messageID, attachmentID)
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
		out = previewOut(row)
		return audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdf_requested", EntityType: "outlook_preview", EntityID: row.ID})
	})
	if err != nil || !added {
		s.deleteFiles(ctx, []string{source})
	}
	return out, err
}

// outlookPreview is the PDF asked for before, if any, of an attachment of the
// person's own email or draft. One still not made long after it was asked for
// is forgotten (and made again by the caller).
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
		if r.Status == string(api.PdfStatusQueued) && time.Since(r.CreatedAt) > previewTooLong {
			gone, err := q.ForgetSlowOutlookPreview(ctx, store.ForgetSlowOutlookPreviewParams{ID: r.ID, Before: time.Now().Add(-previewTooLong)})
			if err == nil {
				stale = previewFiles([]store.EmailOutlookPreview{gone})
				return nil // made again
			}
			if !database.IsNoRows(err) {
				return err
			}
			// Made (or forgotten) meanwhile: as it is now.
			if r, err = q.OutlookPreview(ctx, store.OutlookPreviewParams{MessageID: messageID, Attachment: key}); err != nil {
				if database.IsNoRows(err) {
					return nil
				}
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
		// Forgotten meanwhile (a day old, its email gone, Outlook turned off):
		// only this result's own file goes.
		logx.From(ctx).Info("outlook preview gone or not waited for; dropping its PDF", "preview_id", result.PreviewId)
		if saved.Key != nil {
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

// forgetOldPreviews forgets the person's PDFs kept a day, or whose email or
// draft has left the mailbox's index (run with each sync).
func (s *Service) forgetOldPreviews(ctx context.Context, p authz.Principal) {
	var gone []store.EmailOutlookPreview
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		gone, err = store.New(tx).ForgetOldOutlookPreviews(ctx, time.Now().Add(-previewKept))
		if err != nil || len(gone) == 0 {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "outlook.attachment_pdfs_forgotten", EntityType: "user", EntityID: p.UserID,
			Changes: map[string]any{"count": len(gone)}})
	})
	if err != nil {
		logx.From(ctx).Warn("outlook preview: could not forget old PDFs", "error", err)
		return
	}
	s.deleteFiles(ctx, previewFiles(gone))
}

// dropOutlookIndex forgets the mailbox's index (Outlook sync turned off, or
// another mailbox connected) and the PDFs of its attachments, whose files
// the caller deletes once committed.
func dropOutlookIndex(ctx context.Context, q *store.Queries) ([]string, error) {
	gone, err := q.ForgetOutlookPreviews(ctx)
	if err != nil {
		return nil, err
	}
	return previewFiles(gone), q.RemoveOutlookSync(ctx)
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
