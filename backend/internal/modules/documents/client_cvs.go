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
	// File reads its file, when asked. It checks nothing (these are the user's
	// to see, but for one with a salary: the caller's to leave out first).
	File func() ([]byte, error)
}

// Contact is an email, phone and LinkedIn profile read from a CV ("" none).
type Contact struct{ Email, Phone, LinkedIn string }

// ContactsInOwnCVs returns the contact details read from the CVs a candidate
// sent, on their profile or not, in the caller's transaction.
func (m *Module) ContactsInOwnCVs(ctx context.Context, tx pgx.Tx, candidateID string) ([]Contact, error) {
	rows, err := store.New(tx).ContactsInOwnCVs(ctx, candidateID)
	out := make([]Contact, len(rows))
	for i, r := range rows {
		out[i] = Contact{Email: r.Email, Phone: r.Phone, LinkedIn: r.Linkedin}
	}
	return out, err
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
			ReadWhole: r.Status == "extracted" && !r.ReadInPart, File: func() ([]byte, error) { return m.stored(ctx, r.StorageKey) },
		}
	}
	return out, err
}

// CVName is a CV's file name in HyPlug, the type of file a client gets of
// it (its PDF copy's once that is made), and when it was added or made.
type CVName struct {
	FileName, ClientType string
	CreatedAt            time.Time
}

// CVNames returns the names of the CVs of ids that are still there, in the
// caller's transaction: those deleted or in the Bin are left out.
func (m *Module) CVNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]CVName, error) {
	out := map[string]CVName{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := store.New(tx).CVsStillThere(ctx, ids)
	for _, r := range rows {
		n := CVName{FileName: r.FileName, ClientType: r.ContentType, CreatedAt: r.CreatedAt}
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

// MadeCV is a formatted CV with whose it is, for looking through them all.
type MadeCV struct {
	ClientCV
	CandidateID, CreatedBy string
	BinnedAt               *time.Time             // when it was deleted, or replaced by a newer one
	MadeAt, Until          time.Time              // until it was replaced (by another of its name, or in the Bin), or now
	Sizes                  []int64                // in bytes, of its file and of its PDF copy
	PDF                    func() ([]byte, error) // reads its PDF copy (nil when it has none)
}

// FormattedCVsAfter returns up to limit formatted CVs after one (by id: ""
// from the start), those in the Bin too, in the caller's transaction.
func (m *Module) FormattedCVsAfter(ctx context.Context, tx pgx.Tx, after string, limit int) ([]MadeCV, error) {
	return readWithBin(ctx, tx, func(q *store.Queries) ([]MadeCV, error) {
		rows, err := q.FormattedCVsAfter(ctx, store.FormattedCVsAfterParams{After: after, MaxRows: int32(limit)}) //nolint:gosec // a small number
		out := make([]MadeCV, len(rows))
		for i, r := range rows {
			out[i] = m.madeCV(ctx, store.FormattedCVsByIDRow{
				ID: r.ID, CandidateID: r.CandidateID, FileName: r.FileName, ContentType: r.ContentType, SizeBytes: r.SizeBytes, StorageKey: r.StorageKey,
				PdfKey: r.PdfKey, CreatedBy: r.CreatedBy, BinnedAt: r.BinnedAt, CreatedAt: r.CreatedAt, Until: r.Until,
			})
			out[i].Text = r.ExtractedText
		}
		return out, err
	})
}

// FormattedCVs returns those of some formatted CVs that are not deleted for
// good, those in the Bin too, without their text, in the caller's transaction.
func (m *Module) FormattedCVs(ctx context.Context, tx pgx.Tx, ids []string) ([]MadeCV, error) {
	return readWithBin(ctx, tx, func(q *store.Queries) ([]MadeCV, error) {
		rows, err := q.FormattedCVsByID(ctx, ids)
		out := make([]MadeCV, len(rows))
		for i, r := range rows {
			out[i] = m.madeCV(ctx, r)
		}
		return out, err
	})
}

// readWithBin reads documents with those in the Bin among them.
func readWithBin(ctx context.Context, tx pgx.Tx, read func(*store.Queries) ([]MadeCV, error)) (out []MadeCV, err error) {
	return out, withBinnedDocuments(ctx, tx, func() error {
		out, err = read(store.New(tx))
		return err
	})
}

func (m *Module) madeCV(ctx context.Context, r store.FormattedCVsByIDRow) MadeCV {
	out := MadeCV{
		ClientCV: ClientCV{ID: r.ID, Source: "formatted", FileName: r.FileName, ContentType: r.ContentType,
			File: func() ([]byte, error) { return m.stored(ctx, r.StorageKey) }},
		CandidateID: r.CandidateID, CreatedBy: r.CreatedBy, BinnedAt: r.BinnedAt, MadeAt: r.CreatedAt, Until: r.Until, Sizes: []int64{r.SizeBytes},
	}
	if r.PdfKey != nil {
		out.PDF = func() ([]byte, error) { return m.stored(ctx, *r.PdfKey) }
		if f, err := m.service.files.Open(*r.PdfKey); err == nil { // one that is not there is told of where it is read
			if info, err := f.Stat(); err == nil {
				out.Sizes = append(out.Sizes, info.Size())
			}
			_ = f.Close()
		}
	}
	return out
}
