package jobadder

// The archive as a holding area (1.205.0). hp jobadder-import
// -archive-only keeps JobAdder's companies, contacts, jobs, placements and
// invoices in the archive without making any of them live (people, notes
// and files are only ever in the archive until brought in), and remembers
// the hold for the company: a later run, with or without -archive-only,
// holds too, so nothing is released by accident. hp jobadder-release then
// makes live what was held, through the same import functions and rules as
// a plain run (each found or made once, HyPlug's Bin respected, nothing
// fires), puts held invoices on their jobs, and ends the hold.

import (
	"context"
	"encoding/json"
	"errors"
	"io"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Held is why a record is only in the archive: -archive-only held it,
// until hp jobadder-release.
const Held = "held"

// Triaged is why a contact is only in the archive: a release with triage
// left its health bucket out (1.226.0), until a release that takes it.
const Triaged = "triaged"

// startHold starts the company's hold (-archive-only) and reads whether
// its records are held, in the run's first transaction.
func (im *importer) startHold(ctx context.Context, tx pgx.Tx) error {
	q := store.New(tx)
	if im.opts.ArchiveOnly {
		if err := q.SetJobadderHold(ctx); err != nil {
			return err
		}
	}
	since, err := q.GetJobadderHold(ctx)
	if database.IsNoRows(err) {
		return nil
	}
	if err != nil {
		return err
	}
	im.hold, im.counts.Holding, im.counts.HeldSince = true, true, &since
	return nil
}

// ReleaseOptions is one run of hp jobadder-release.
type ReleaseOptions struct {
	Tenant   string
	DryRun   bool // count what would be made live, write nothing
	Progress io.Writer
	// Buckets are the contacts' health buckets made live (1.226.0: keep and check, say); nil:
	// every contact, those left out by an earlier triage too. One never scored is made live.
	Buckets []string
}

// Released is what a release did (or, dry, would do): what was held, and
// the counts of making it live (as an import's).
type Released struct {
	Holding                                             bool
	Companies, Contacts, Jobs, Placements, InvoicesHeld int // held before the release (invoices: on no job yet)
	Counts                                              ImportCounts
}

// Release makes live what the company's archive holds, and ends its hold.
func (s *Service) Release(ctx context.Context, opts ReleaseOptions) (Released, error) {
	if opts.Progress == nil {
		opts.Progress = io.Discard
	}
	im := &importer{s: s, opts: ImportOptions{Tenant: opts.Tenant, DryRun: opts.DryRun, Progress: opts.Progress},
		who: authz.System(opts.Tenant), companyInBin: map[string]bool{}, releasing: true}
	if opts.Buckets != nil {
		im.triage = map[string]bool{}
		for _, b := range opts.Buckets {
			im.triage[b] = true
		}
	}
	if err := im.checkCompany(ctx); err != nil {
		return Released{}, err
	}
	var err error
	if im.stage, err = openStage(ctx, s.pool, opts.Tenant, !opts.DryRun); err != nil { // one run at a time (the import's lock)
		return Released{}, err
	}
	defer im.stage.close(ctx)
	var out Released
	if !opts.DryRun {
		err := im.release(ctx, &out)
		out.Counts = im.counts
		return out, err
	}
	err = database.InTx(ctx, s.pool, im.who, func(tx pgx.Tx) error {
		im.dry = tx
		if err := im.release(ctx, &out); err != nil {
			return err
		}
		return errDry
	})
	im.dry, out.Counts = nil, im.counts
	if !errors.Is(err, errDry) {
		return out, err
	}
	return out, nil
}

func (im *importer) release(ctx context.Context, out *Released) error {
	err := im.write(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		_, err := q.GetJobadderHold(ctx)
		out.Holding = err == nil
		if err != nil && !database.IsNoRows(err) {
			return err
		}
		counts, err := q.CountJobadderHeld(ctx)
		if err != nil {
			return err
		}
		for _, c := range counts {
			switch c.Entity {
			case "companies":
				out.Companies = int(c.Held)
			case "contacts":
				out.Contacts = int(c.Held)
			case "jobs":
				out.Jobs = int(c.Held)
			case "placements":
				out.Placements = int(c.Held)
			}
		}
		n, err := q.CountJobadderInvoicesOnNoJob(ctx)
		out.InvoicesHeld = int(n)
		if err != nil {
			return err
		}
		id, err := q.StartJobadderImport(ctx, store.StartJobadderImportParams{Snapshot: "hp jobadder-release", Source: ""})
		im.run = id
		return err
	})
	if err != nil {
		return err
	}
	for _, step := range []struct {
		entity string
		write  func(context.Context, pgx.Tx, []rec) error
	}{{"companies", im.writeCompanies}, {"contacts", im.writeContacts}, {"jobs", im.writeJobs}, {"placements", im.writePlacements}} {
		im.say("Releasing %s…", step.entity)
		if err := im.eachHeld(ctx, step.entity, step.write); err != nil {
			return err
		}
	}
	im.say("Putting invoices on their jobs…")
	if err := im.linkInvoices(ctx); err != nil {
		return err
	}
	summary := im.summary()
	raw, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	return im.write(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		if err := q.EndJobadderHold(ctx); err != nil {
			return err
		}
		if err := q.FinishJobadderImport(ctx, store.FinishJobadderImportParams{ID: im.run, Counts: raw}); err != nil {
			return err
		}
		return im.s.audit(ctx, tx, "jobadder.released", "jobadder_import", im.run, summary)
	})
}

// eachHeld hands an entity's held records to write, a batch at a time,
// each batch in one write transaction, as an import reads them from the
// export (the record as extracted, its pay apart, and what was kept of it).
func (im *importer) eachHeld(ctx context.Context, entity string, write func(context.Context, pgx.Tx, []rec) error) error {
	after := ""
	for {
		n := 0
		err := im.write(ctx, func(tx pgx.Tx) error {
			// Contacts left out by an earlier triage come round again: this release may take their bucket.
			rows, err := store.New(tx).JobadderHeldRecords(ctx, store.JobadderHeldRecordsParams{Entity: entity, AfterID: after, RowLimit: batchSize,
				WithTriaged: entity == "contacts"})
			if err != nil || len(rows) == 0 {
				return err
			}
			n, after = len(rows), rows[len(rows)-1].ID
			batch := make([]rec, len(rows))
			for i, r := range rows {
				b := rec{jobadderID: r.JobadderID, raw: []byte(r.Record), kept: []byte(r.Record), sha: r.RecordSha256,
					old: &store.JobadderRecordsByJobadderIDsRow{ID: r.ID, JobadderID: r.JobadderID, RecordSha256: r.RecordSha256,
						TargetID: r.TargetID, TargetVersion: r.TargetVersion, MatchedBy: r.MatchedBy, LeftOut: r.LeftOut}}
				if r.PayOriginal != nil && r.PayFields != nil {
					b.raw = []byte(*r.PayOriginal)
					if err := json.Unmarshal([]byte(*r.PayFields), &b.pay); err != nil {
						return err
					}
				}
				batch[i] = b
			}
			return write(ctx, tx, batch)
		})
		if err != nil || n < batchSize {
			return err
		}
	}
}

// linkInvoices puts the invoices on no job on their jobs, now made.
func (im *importer) linkInvoices(ctx context.Context) error {
	return im.write(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		jobIDs, err := q.JobadderUnlinkedInvoiceJobs(ctx)
		if err != nil {
			return err
		}
		jobs, _, err := im.targets(ctx, tx, q, "jobs", jobIDs)
		if err != nil {
			return err
		}
		for jobadderID, id := range jobs {
			n, err := q.LinkJobadderInvoices(ctx, store.LinkJobadderInvoicesParams{JobOrderID: id, JobJobadderID: jobadderID})
			if err != nil {
				return err
			}
			im.counts.Invoices.Updated += int(n)
		}
		return nil
	})
}
