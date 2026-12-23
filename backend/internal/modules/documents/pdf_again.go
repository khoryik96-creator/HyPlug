package documents

// PDFs made again on their own: until pdfcopy.Mark, LibreOffice's PDF of a
// Word file was kept as it came, and one of a CV edited in the Word-like
// editor could leave most of the CV out. The PDF there is stays, and is
// shown, until the new one takes its place.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/pdfcopy"
)

// RemakePDFs queues making again the PDFs of these documents that are from
// before PDFs were compared with their Word file (none when it is so
// already, failed, or on its way), newest first, at most limit, in the
// caller's transaction. It returns how many.
func (m *Module) RemakePDFs(ctx context.Context, tx pgx.Tx, tenantID string, ids []string, limit int) (int, error) {
	if len(ids) == 0 {
		return 0, nil
	}
	rows, err := store.New(tx).UncheckedPdfs(ctx, store.UncheckedPdfsParams{
		Ids: ids, Mark: pdfcopy.Mark, MaxCount: int32(min(limit, 10000)), //nolint:gosec // capped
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
		if _, err := jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindDocumentRenderPdf, api.DocumentRenderPdfJob{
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

// setPdf saves how a document's PDF went; the file of the one it replaces
// goes. No rows (database.IsNoRows): the document is gone, or no PDF of it
// is waited for.
func (s *Service) setPdf(ctx context.Context, tx pgx.Tx, params store.SavePdfParams) error {
	q := store.New(tx)
	was, err := q.GetDocument(ctx, params.ID)
	if err != nil {
		return err
	}
	params.Mark = pdfcopy.Mark
	if _, err := q.SavePdf(ctx, params); err != nil {
		return err
	}
	if pdfcopy.Superseded(was.PdfKey, params.PdfKey) {
		_ = s.files.Delete(*was.PdfKey)
	}
	return nil
}
