package documents

// Word documents also come as a PDF (formatted CVs to send, CVs sent as Word
// to preview): the Python worker turns the Word file into one with
// LibreOffice, and the Go worker saves it with the document.

import (
	"context"
	"io"
	"mime"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/pdfcopy"
)

// queuePdf asks the Python worker for a document's PDF, at rank in the queue.
func (s *Service) queuePdf(ctx context.Context, tx pgx.Tx, tenantID, id, key string, rank int) error {
	if err := store.New(tx).QueuePdf(ctx, id); err != nil {
		return err
	}
	_, err := jobqueue.EnqueueRanked(ctx, tx, tenantID, api.JobKindDocumentRenderPdf, api.DocumentRenderPdfJob{
		DocumentId: id, DownloadUrl: s.files.SignedURL(key, downloadLinkTTL),
	}, rank)
	return err
}

// savePdf handles document.pdf_rendered: the PDF, or why there is none. It
// opens its own transaction (OutsideJobHandlers), so that a file is deleted
// only once nothing refers to it for good. Run again, it changes nothing.
func (s *Service) savePdf(ctx context.Context, job jobqueue.Job) error {
	var result api.DocumentPdfRenderedJob
	if err := job.Decode(&result); err != nil {
		return err
	}
	save := pdfcopy.Save
	if result.Refused == nil { // a worker from before PDFs were compared with their Word file
		save = pdfcopy.SaveUnchecked
	}
	saved, err := save(s.files, job.TenantID, result.DocumentId, job.ID, result.PdfBase64, result.Error)
	if err != nil {
		return err
	}
	var gone *string // the file nothing refers to any more
	err = database.InTx(ctx, s.pool, authz.System(job.TenantID), func(tx pgx.Tx) error {
		var kept bool
		var err error
		gone, kept, err = s.setPdf(ctx, tx, store.SavePdfParams{ID: result.DocumentId, PdfStatus: &saved.Status, PdfKey: saved.Key, PdfError: saved.Error},
			result.Refused != nil && *result.Refused)
		if database.IsNoRows(err) {
			// Gone, or not waited for: this result's own file goes, unless it is
			// the live copy (this same job, run twice at once, saved it first).
			logx.From(ctx).Info("document gone or its PDF not waited for; dropping it", "document_id", result.DocumentId)
			gone, err = s.unwanted(ctx, tx, result.DocumentId, saved.Key)
			return err
		}
		if err != nil {
			return err
		}
		if kept {
			return pdfNotRemade(ctx, tx, result.DocumentId, string(job.Kind))
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "document.pdf_rendered", EntityType: "document", EntityID: result.DocumentId, Changes: map[string]any{"status": saved.Status}})
	})
	if err == nil && gone != nil {
		s.removeFiles(ctx, result.DocumentId, []string{*gone})
	}
	return err
}

// unwanted is the file of a PDF no one waits for, to delete: none when it is
// the document's live copy.
func (s *Service) unwanted(ctx context.Context, tx pgx.Tx, id string, saved *string) (*string, error) {
	var live *string
	row, err := store.New(tx).GetDocument(ctx, id)
	if err == nil {
		live = row.PdfKey
	} else if !database.IsNoRows(err) {
		return nil, err
	}
	if !pdfcopy.Superseded(saved, live) {
		return nil, nil //nolint:nilnil // nothing to delete
	}
	return saved, nil
}

// Pdf opens a document's PDF.
func (s *Service) Pdf(ctx context.Context, p authz.Principal, id string) (Document, io.ReadCloser, error) {
	var row store.Document
	var f io.ReadCloser
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		closeFile(&f) // a transaction tried again
		var err error
		row, err = store.New(tx).GetDocument(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("document")
		}
		if err != nil {
			return err
		}
		if row.PdfKey == nil { // nothing to open: only refused to those who may not see it
			if _, err := s.salaryCV(ctx, tx, row); err != nil {
				return err
			}
			return apperr.NotFound("PDF of this document")
		}
		f, err = s.openFile(ctx, tx, row, *row.PdfKey, "PDF of this document")
		return err
	})
	if err != nil {
		closeFile(&f)
		return Document{}, nil, err
	}
	return fromRow(row), f, nil
}

// GetDocumentPdf handles GET /v1/documents/{documentId}/pdf.
func (h *HTTP) GetDocumentPdf(ctx context.Context, req api.GetDocumentPdfRequestObject) (api.GetDocumentPdfResponseObject, error) {
	doc, f, err := h.svc.Pdf(ctx, authz.MustFromContext(ctx), req.DocumentId)
	if err != nil {
		return nil, err
	}
	disposition := mime.FormatMediaType("attachment", map[string]string{"filename": pdfcopy.FileName(doc.FileName)})
	return api.GetDocumentPdf200ApplicationoctetStreamResponse{
		Body: f, Headers: api.GetDocumentPdf200ResponseHeaders{ContentDisposition: &disposition},
	}, nil
}

// MakePdf queues a Word document's PDF copy when it has none (one uploaded
// before previews began), or, again (a person asked: "Make the PDF
// again"), when it failed, or is from before PDFs were compared with their
// Word file (that one stays until the new one is saved): from its file,
// through a newly signed link (one from a failed attempt may have expired,
// or been signed elsewhere). Anything else is returned as it is: a failed
// copy is never tried again on its own, on every view.
func (s *Service) MakePdf(ctx context.Context, p authz.Principal, id string, again bool) (Document, error) {
	var out Document
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		q := store.New(tx)
		row, err := q.GetDocument(ctx, id)
		if database.IsNoRows(err) {
			return apperr.NotFound("document")
		}
		if err != nil {
			return err
		}
		if _, err := s.salaryCV(ctx, tx, row); err != nil {
			return err
		}
		queued, err := s.pdfCopy(ctx, tx, p.TenantID, row, again)
		if err != nil {
			return err
		}
		if queued {
			if row, err = q.GetDocument(ctx, id); err != nil {
				return err
			}
		}
		out = fromRow(row)
		return nil
	})
	return out, err
}

// pdfCopy queues an Office document's PDF copy when it has none, or, again,
// when it failed or was never compared with its Word file; queued says
// whether it did. One on its way already (an import's, or HyPlug's own
// upkeep's) goes with people's own work from now on.
func (s *Service) pdfCopy(ctx context.Context, tx pgx.Tx, tenantID string, row store.Document, again bool) (queued bool, err error) {
	if err := jobqueue.Raise(ctx, tx, pdfKinds, "documentId", []string{row.ID}, jobqueue.RankNormal); err != nil {
		return false, err
	}
	var key string
	q := store.New(tx)
	switch failed := row.PdfStatus != nil && *row.PdfStatus == string(api.PdfStatusFailed); {
	case !filekind.Office(row.ContentType):
	case row.PdfStatus == nil:
		key, err = q.QueuePdfIfNone(ctx, row.ID) // two asking at once: one queues it
	case failed && again:
		key, err = q.QueuePdfAgain(ctx, row.ID)
	case again && row.PdfKey != nil && !pdfcopy.Checked(*row.PdfKey):
		key, err = s.uncheckedFile(ctx, tx, row)
	}
	if database.IsNoRows(err) || (key == "" && err == nil) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindDocumentRenderPdf, api.DocumentRenderPdfJob{
		DocumentId: row.ID, DownloadUrl: s.files.SignedURL(key, downloadLinkTTL),
	}); err != nil {
		return false, err
	}
	return true, audit.Record(ctx, tx, audit.Entry{Action: "document.pdf_requested", EntityType: "document", EntityID: row.ID,
		Changes: map[string]any{"again": again}})
}

// MakeDocumentPdf handles POST /v1/documents/{documentId}/pdf.
func (h *HTTP) MakeDocumentPdf(ctx context.Context, req api.MakeDocumentPdfRequestObject) (api.MakeDocumentPdfResponseObject, error) {
	again := req.Body != nil && req.Body.Again != nil && *req.Body.Again
	doc, err := h.svc.MakePdf(ctx, authz.MustFromContext(ctx), req.DocumentId, again)
	if err != nil {
		return nil, err
	}
	return api.MakeDocumentPdf202JSONResponse(documentToAPI(doc, false)), nil
}
