package documents

// Client links (shortlists module): a candidate's CVs that may go on one,
// with the text read from each, and what the CVs on a link are now.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/documents/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// ClientCV is one of a candidate's CVs, as stored, with its text.
type ClientCV struct {
	ID, Source, FileName, ContentType string
	PdfStatus                         *string
	Main                              bool
	CreatedAt                         time.Time
	Text                              string // as read when it was uploaded; "" when it was not
	ReadWhole                         bool   // all of it was read: false for a scan not read, or read in part
	// The contact details its reading found ("" none): with a CV the
	// candidate sent, theirs, on their profile or not.
	Email, Phone, LinkedIn string
}

// CVsForClient returns a candidate's CVs, newest first (never a reference
// file, or one in the Bin), or with onlyID only that one of theirs, in the
// caller's transaction (row-level security: only those the user may see).
// The caller leaves out those with a salary the user may not see.
func (m *Module) CVsForClient(ctx context.Context, tx pgx.Tx, candidateID, onlyID string) ([]ClientCV, error) {
	arg := store.CVsForClientParams{CandidateID: candidateID}
	if onlyID != "" {
		arg.OnlyID = &onlyID
	}
	rows, err := store.New(tx).CVsForClient(ctx, arg)
	out := make([]ClientCV, len(rows))
	for i, r := range rows {
		out[i] = ClientCV{
			ID: r.ID, Source: r.Source, FileName: r.FileName, ContentType: r.ContentType,
			PdfStatus: r.PdfStatus, Main: r.IsMain, CreatedAt: r.CreatedAt, Text: r.ExtractedText,
			ReadWhole: r.Status == "extracted" && !r.ReadInPart, Email: r.ReadEmail, Phone: r.ReadPhone, LinkedIn: r.ReadLinkedin,
		}
	}
	return out, err
}

// CVName is a CV's file name in HyPlug, and the type of file a client gets
// of it: its PDF copy's once that is made.
type CVName struct{ FileName, ClientType string }

// CVNames returns the names of the CVs of ids that are still there, in the
// caller's transaction: those deleted or in the Bin are left out.
func (m *Module) CVNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]CVName, error) {
	out := map[string]CVName{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).CVsStillThere(ctx, ids)
	for _, r := range rows {
		n := CVName{FileName: r.FileName, ClientType: r.ContentType}
		if r.HasPdf {
			n.ClientType = filekind.PDF
		}
		out[r.ID] = n
	}
	return out, err
}

// EnsurePDF has a Word document's PDF copy made when it has none (one
// uploaded before previews began), in the caller's transaction, which has
// checked that the user may open it. One that failed is not tried again.
func (m *Module) EnsurePDF(ctx context.Context, tx pgx.Tx, tenantID, id string) error {
	row, err := store.New(tx).GetDocument(ctx, id)
	if database.IsNoRows(err) {
		return apperr.NotFound("document")
	}
	if err != nil || row.PdfStatus != nil || !filekind.Office(row.ContentType) {
		return err
	}
	_, err = m.service.pdfCopy(ctx, tx, tenantID, row, false)
	return err
}
