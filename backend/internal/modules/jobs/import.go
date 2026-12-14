package jobs

// hp jobadder-import's jobs (1.196.0): a JobAdder job becomes a job here,
// its JobAdder status kept as written (Status is HyPlug's reading of it:
// open, on_hold, filled or closed), on its company and contact. The
// importer runs this in its own transaction and audits it; nothing is
// queued (no ad, no AI reading, no matching) and no audit action anything
// listens for is recorded. A newer extraction changes the job only if no
// one has since.

import (
	"context"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ImportedJob is a job as JobAdder had it.
type ImportedJob struct {
	CompanyID                           string
	ContactID                           *string
	Title                               string
	Status                              string // open, on_hold, filled or closed
	SourceStatus, Location, Description *string
	CreatedAt                           *time.Time
}

func fitsIn(s *string, n int) *string {
	if s == nil || utf8.RuneCountInString(*s) > n {
		return nil
	}
	return s
}

// ImportJob makes an imported job (id "") or brings it up to date with a
// newer extraction, if its version is still the one the import left
// (changed false: someone changed it since; it stays). It returns the
// job's version now.
func (m *Module) ImportJob(ctx context.Context, tx pgx.Tx, id string, version int, in ImportedJob) (string, int, bool, error) {
	q := store.New(tx)
	if in.ContactID != nil { // as a job made here: its contact works at its company (one found by email may work elsewhere)
		info, err := m.service.contacts.Info(ctx, tx, []string{*in.ContactID})
		if err != nil {
			return "", 0, false, err
		}
		if c, ok := info[*in.ContactID]; !ok || c.CompanyID != in.CompanyID {
			in.ContactID = nil
		}
	}
	location, description, status := fitsIn(in.Location, 200), fitsIn(in.Description, 20000), fitsIn(in.SourceStatus, 200)
	if id == "" {
		intake := time.Now().UTC()
		if in.CreatedAt != nil {
			intake = *in.CreatedAt
		}
		row, err := q.InsertImportedJob(ctx, store.InsertImportedJobParams{CompanyID: in.CompanyID, ContactID: in.ContactID, Title: in.Title,
			Status: in.Status, Location: location, Description: description, SourceStatus: status, CreatedAt: in.CreatedAt,
			IntakeDate: pgtype.Date{Time: time.Date(intake.Year(), intake.Month(), intake.Day(), 0, 0, 0, 0, time.UTC), Valid: true}})
		return row.ID, int(row.Version), true, err
	}
	v, err := q.UpdateImportedJob(ctx, store.UpdateImportedJobParams{ID: id, ExpectedVersion: int32(version), CompanyID: in.CompanyID, //nolint:gosec // versions are small
		ContactID: in.ContactID, Title: in.Title, Status: in.Status, Location: location, Description: description, SourceStatus: status})
	if database.IsNoRows(err) {
		return id, version, false, nil
	}
	return id, int(v), err == nil, err
}
