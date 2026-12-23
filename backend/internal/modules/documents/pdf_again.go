package documents

// PDFs made again on their own: until pdfcopy.Mark, LibreOffice's PDF of a
// Word file was kept as it came, and one of a formatted CV whose About box
// touches the table above it (most often one edited in the Word-like editor)
// could leave most of the CV out. The PDF there is stays, and is shown,
// until the new one takes its place, or the worker says that the document
// cannot be shown right (then neither is).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/pdfcopy"
)

// remakeAgainAfter is how long a PDF that could not be made again is left
// before it is tried again on its own.
const remakeAgainAfter = 24 * time.Hour

// RemakePDFs queues making again the PDFs of formatted CVs that are from
// before PDFs were compared with their Word file, those in first before the
// others, then newest first, at most limit on their way at a time, in the
// caller's transaction. One that could not be made again is left for a day.
// They run after everything else the AI worker does. It returns how many.
func (m *Module) RemakePDFs(ctx context.Context, tx pgx.Tx, tenantID string, first []string, limit int) (int, error) {
	skip, err := audit.Lately(ctx, tx, pdfFailed, "document", remakeAgainAfter)
	if err != nil {
		return 0, err
	}
	rows, err := store.New(tx).UncheckedPdfs(ctx, store.UncheckedPdfsParams{
		Mark: pdfcopy.Mark, First: first, Skip: skip, MaxCount: int32(min(limit, 10000)), //nolint:gosec // capped
	})
	if err != nil {
		return 0, err
	}
	queued := 0
	for _, r := range rows {
		active, err := jobqueue.Active(ctx, tx, pdfKinds, "documentId", r.ID)
		if err != nil {
			return queued, err
		}
		if active {
			continue
		}
		if _, err := jobqueue.EnqueueLow(ctx, tx, tenantID, api.JobKindDocumentRenderPdf, api.DocumentRenderPdfJob{
			DocumentId: r.ID, DownloadUrl: m.service.files.SignedURL(r.StorageKey, downloadLinkTTL),
		}); err != nil {
			return queued, err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "document.pdf_requested", EntityType: "document", EntityID: r.ID,
			Changes: map[string]any{"again": true, "by": "upkeep"}}); err != nil {
			return queued, err
		}
		queued++
	}
	return queued, nil
}

// pdfKinds are the jobs of a PDF being made and saved.
var pdfKinds = []api.JobKind{api.JobKindDocumentRenderPdf, api.JobKindDocumentPdfRendered}

// uncheckedFile is the Word file of a document whose PDF is to be made
// again, locked (two asking at once: one queues it); "" when it is on its way.
func (s *Service) uncheckedFile(ctx context.Context, tx pgx.Tx, row store.Document) (string, error) {
	if _, err := store.New(tx).LockDocument(ctx, row.ID); err != nil {
		return "", err
	}
	if active, err := jobqueue.Active(ctx, tx, pdfKinds, "documentId", row.ID); err != nil || active {
		return "", err
	}
	return row.StorageKey, nil
}

// pdfFailed is the audit entry of a PDF that could not be made.
const pdfFailed = "document.pdf_failed"

// setPdf saves how a document's PDF went. gone is the file of the one it
// replaces, to delete once the transaction is committed. A PDF that could
// not be made (refused: made, but wrong) never takes the place of one there
// is from before: the document is left as it is (kept). No rows
// (database.IsNoRows): the document is gone, or no PDF of it is waited for.
func (s *Service) setPdf(ctx context.Context, tx pgx.Tx, params store.SavePdfParams, refused bool) (gone *string, kept bool, err error) {
	q := store.New(tx)
	was, err := q.GetDocument(ctx, params.ID)
	if err != nil {
		return nil, false, err
	}
	if params.PdfKey == nil && !refused && was.PdfKey != nil && !pdfcopy.Checked(*was.PdfKey) {
		return nil, true, nil
	}
	params.Mark = pdfcopy.Mark
	if _, err := q.SavePdf(ctx, params); err != nil {
		return nil, false, err
	}
	if pdfcopy.Superseded(was.PdfKey, params.PdfKey) {
		gone = was.PdfKey
	}
	return gone, false, nil
}

// pdfNotRemade records that a PDF could not be made again and the one there
// is was kept: it is not asked for again for remakeAgainAfter.
func pdfNotRemade(ctx context.Context, tx pgx.Tx, id, why string) error {
	logx.From(ctx).Warn("a PDF could not be made again; the one there is stays", "document_id", id, "why", why)
	return audit.Record(ctx, tx, audit.Entry{Action: pdfFailed, EntityType: "document", EntityID: id,
		Changes: map[string]any{"why": why, "kept": true}})
}
