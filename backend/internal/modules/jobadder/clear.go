package jobadder

// hp jobadder-clear (1.205.0): a trial of the archive wiped, to run the
// import again. Every archive record not brought into or made live in
// HyPlug goes: the people never brought in (and not deleted for good in
// HyPlug, nor named by a placement made live), their notes about no one
// kept, their files and their notes' files (removed from the file store
// too, once the removal has committed), their job applications, the
// companies, contacts, jobs and placements not made live (held, in HyPlug's
// Bin, of no company, job or start date), the invoices on no job, and the runs nothing kept comes from
// any more. Nothing live is touched, nor any archive row linked to it. The
// company's hold (-archive-only) stays as it is. Audited with counts only.

import (
	"context"
	"errors"
	"io"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ClearOptions is one run of hp jobadder-clear.
type ClearOptions struct {
	Tenant string
	DryRun bool // count what would go, remove nothing
	Log    io.Writer
}

// Cleared is what a clear removed (or, dry, would remove).
type Cleared struct {
	People, Notes, Files                          int
	Companies, Contacts, Jobs, Placements, Others int // jobadder_record rows (Others: none expected)
	Invoices, Runs, Applications                  int
	FilesNotRemoved                               int // stored files that could not be removed from the file store
}

// Clear removes the company's archive records never brought into HyPlug.
func (s *Service) Clear(ctx context.Context, opts ClearOptions) (Cleared, error) {
	if opts.Log == nil {
		opts.Log = io.Discard
	}
	im := &importer{s: s, opts: ImportOptions{Tenant: opts.Tenant}, who: authz.System(opts.Tenant)}
	if err := im.checkCompany(ctx); err != nil {
		return Cleared{}, err
	}
	st, err := openStage(ctx, s.pool, opts.Tenant, !opts.DryRun) // not while an import or a release runs
	if err != nil {
		return Cleared{}, err
	}
	defer st.close(ctx)
	var out Cleared
	var keys []string
	err = database.InTx(ctx, s.pool, im.who, func(tx pgx.Tx) error {
		if keys, err = s.clear(ctx, tx, opts.Tenant, &out); err != nil {
			return err
		}
		if opts.DryRun {
			return errDry
		}
		return nil
	})
	if errors.Is(err, errDry) {
		return out, nil
	}
	if err != nil {
		return Cleared{}, err
	}
	for _, key := range keys { // once the rows are gone: a file left over is only space
		if err := s.files.Delete(key); err != nil {
			out.FilesNotRemoved++
			_, _ = io.WriteString(opts.Log, "could not remove stored file "+key+": "+err.Error()+"\n")
		}
	}
	return out, nil
}

// clear removes the rows, in tx, and returns the stored files to remove.
func (s *Service) clear(ctx context.Context, tx pgx.Tx, tenantID string, out *Cleared) ([]string, error) {
	q := store.New(tx)
	inUse, err := s.deps.Placements.ArchivePeopleInUse(ctx, tx)
	if err != nil {
		return nil, err
	}
	if inUse == nil {
		inUse = []string{}
	}
	ids, err := q.JobadderPeopleToClear(ctx, inUse)
	if err != nil {
		return nil, err
	}
	var keys []string
	if len(ids) > 0 {
		if keys, err = q.JobadderFilesToErase(ctx, ids); err != nil {
			return nil, err
		}
		notes, err := q.ClearJobadderNotesOnlyAbout(ctx, ids)
		if err != nil {
			return nil, err
		}
		if _, err := q.ClearJobadderFilesOfPeople(ctx, ids); err != nil {
			return nil, err
		}
		people, err := q.ClearJobadderPeople(ctx, ids)
		if err != nil {
			return nil, err
		}
		out.People, out.Notes, out.Files = int(people), int(notes), len(keys)
	}
	ofCompanies, err := q.JobadderCompanyFilesToClear(ctx)
	if err != nil {
		return nil, err
	}
	keys = append(keys, ofCompanies...)
	out.Files += len(ofCompanies)
	records, err := q.ClearJobadderRecords(ctx)
	if err != nil {
		return nil, err
	}
	for _, r := range records {
		switch r.Entity {
		case "companies":
			out.Companies = int(r.Removed)
		case "contacts":
			out.Contacts = int(r.Removed)
		case "jobs":
			out.Jobs = int(r.Removed)
		case "placements":
			out.Placements = int(r.Removed)
		case "applications":
			out.Applications = int(r.Removed)
		default:
			out.Others += int(r.Removed)
		}
	}
	invoices, err := q.ClearJobadderInvoices(ctx)
	if err != nil {
		return nil, err
	}
	runs, err := q.ClearJobadderImports(ctx)
	if err != nil {
		return nil, err
	}
	out.Invoices, out.Runs = int(invoices), int(runs)
	return keys, s.audit(ctx, tx, "jobadder.archive_cleared", "tenant", tenantID, map[string]any{
		"people": out.People, "notes": out.Notes, "files": out.Files, "companies": out.Companies, "contacts": out.Contacts,
		"jobs": out.Jobs, "placements": out.Placements, "invoices": out.Invoices, "runs": out.Runs,
	})
}
