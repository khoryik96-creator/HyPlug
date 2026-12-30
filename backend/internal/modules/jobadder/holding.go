package jobadder

// The archive as a holding area (1.205.0). hp jobadder-import
// -archive-only keeps JobAdder's companies, contacts, jobs, placements and
// invoices in the archive without making any of them live (people, notes
// and files are only ever in the archive until brought in), and remembers
// the hold for the company: a later run, with or without -archive-only,
// holds too, so nothing is released by accident. hp jobadder-release then
// makes live what was held, through the same import functions and rules as
// a plain run (each found or made once, HyPlug's Bin respected, nothing
// fires), puts held invoices on their jobs, and ends the hold. What someone
// left out of it on the Waiting list (00348) stays held, with what hangs off
// it, for a release after it is put back: the hold ends all the same, and an
// import never makes live what still waits.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Held is why a record is only in the archive: -archive-only held it,
// until hp jobadder-release.
const Held = "held"

// errScoresOld: a release with triage would sort contacts by scores older than their records.
var errScoresOld = errors.New("contacts not scored on their newest record")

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
	// every contact, those left out by an earlier triage too. When no contact is scored, every
	// one is made live; when some are, every one must be (hp jobadder-contacts again).
	Buckets []string
	// ChosenRun is the run that asked for only some records (00361): those alone are made live, and
	// the hold stays for the rest ("": everything waiting, and the hold ends).
	ChosenRun string
}

// Released is what a release did (or, dry, would do): what was held, and
// the counts of making it live (as an import's).
type Released struct {
	Holding                                             bool
	Companies, Contacts, Jobs, Placements, InvoicesHeld int    // held before the release (invoices: on no job yet)
	LeftOut                                             [4]int // companies, contacts, jobs, placements someone left out: they stay
	Counts                                              ImportCounts
	ContactsScored                                      int // of those a release with triage may make live, the contacts with a score
}

// Release makes live what the company's archive holds, and ends its hold.
func (s *Service) Release(ctx context.Context, opts ReleaseOptions) (Released, error) {
	if opts.Progress == nil {
		opts.Progress = io.Discard
	}
	im := &importer{s: s, opts: ImportOptions{Tenant: opts.Tenant, DryRun: opts.DryRun, Progress: opts.Progress},
		who: authz.System(opts.Tenant), companyInBin: map[string]bool{}, releasing: true, chosenRun: opts.ChosenRun}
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
		aside, err := q.CountJobadderSetAside(ctx)
		if err != nil {
			return err
		}
		for _, c := range aside {
			out.LeftOut[slices.Index([]string{"companies", "contacts", "jobs", "placements"}, c.Entity)] = int(c.N)
		}
		if im.triage != nil {
			sc, err := q.CountJobadderContactScores(ctx)
			if err != nil {
				return err
			}
			out.ContactsScored = int(sc.Scored)
			if sc.Scored > 0 && sc.NotScored > 0 {
				return fmt.Errorf("%w: %d contacts are new or changed since they were scored: run hp jobadder-contacts again first, "+
					"or release with -contacts all", errScoresOld, sc.NotScored)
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
	im.say("Releasing companies…")
	if err := im.eachHeld(ctx, "companies", false, im.writeCompanies); err != nil {
		return err
	}
	im.say("Giving companies their files and details…")
	if err := im.companyDetails(ctx); err != nil {
		return err
	}
	for _, step := range []struct {
		entity string
		write  func(context.Context, pgx.Tx, []rec) error
	}{{"contacts", im.writeContacts}, {"jobs", im.writeJobs}, {"placements", im.writePlacements}} {
		im.say("Releasing %s…", step.entity)
		if err := im.eachHeld(ctx, step.entity, false, step.write); err != nil {
			return err
		}
	}
	im.say("Giving contacts, jobs and placements their files…")
	if err := im.giveRecordsFiles(ctx); err != nil {
		return err
	}
	if len(im.nowLive) > 0 {
		im.say("Giving jobs their contacts released now…")
		if err := im.eachHeld(ctx, "jobs", true, im.relinkJobs); err != nil {
			return err
		}
	}
	im.say("Putting invoices on their jobs…")
	if err := im.linkInvoices(ctx); err != nil {
		return err
	}
	im.say("Putting people in HyPlug on the jobs made live, as they were in JobAdder…")
	if err := im.putApplications(ctx); err != nil {
		return err
	}
	summary := im.summary()
	raw, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	return im.write(ctx, func(tx pgx.Tx) error {
		q := store.New(tx)
		if im.chosenRun == "" { // of only some records, the rest goes on waiting
			if err := q.EndJobadderHold(ctx); err != nil {
				return err
			}
		}
		if err := q.DropLiveJobadderContactHealth(ctx); err != nil { // made live: HyPlug's now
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
// With live, the records of the entity made live instead.
func (im *importer) eachHeld(ctx context.Context, entity string, live bool, write func(context.Context, pgx.Tx, []rec) error) error {
	after := ""
	for {
		n := 0
		err := im.write(ctx, func(tx pgx.Tx) error {
			// Contacts left out by an earlier triage come round again: this release may take their bucket.
			rows, err := store.New(tx).JobadderHeldRecords(ctx, store.JobadderHeldRecordsParams{Entity: entity, AfterID: after, RowLimit: batchSize,
				WithTriaged: entity == "contacts", Live: live, ChosenRun: im.chosenRun})
			if err != nil || len(rows) == 0 {
				return err
			}
			n, after = len(rows), rows[len(rows)-1].ID
			batch := make([]rec, len(rows))
			for i, r := range rows {
				b := rec{jobadderID: r.JobadderID, raw: []byte(r.Record), kept: []byte(r.Record), sha: r.RecordSha256}
				if r.PayOriginal != nil && r.PayFields != nil {
					b.raw = []byte(*r.PayOriginal)
					if err := json.Unmarshal([]byte(*r.PayFields), &b.pay); err != nil {
						return err
					}
				}
				if batch[i], err = newRec(entity, b, &store.JobadderRecordsByJobadderIDsRow{ID: r.ID, JobadderID: r.JobadderID,
					RecordSha256: r.RecordSha256, TargetID: r.TargetID, TargetVersion: r.TargetVersion, MatchedBy: r.MatchedBy, LeftOut: r.LeftOut,
					Edits: r.Edits}); err != nil {
					return err
				}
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

// relinkJobs gives the live jobs of a batch the contacts this release made
// live after an earlier one kept them back, by triage or as left out (their
// jobs went live without them). A job released in this run has them
// already; one changed in HyPlug since is left as it is, as by any run.
func (im *importer) relinkJobs(ctx context.Context, tx pgx.Tx, batch []rec) error {
	var again []rec
	for _, r := range batch {
		if im.releasedJobs[r.jobadderID] {
			continue
		}
		if j := ReadJob(r.read); j.Contact.ID != "" && im.nowLive[j.Contact.ID] {
			r.again = true
			again = append(again, r)
		}
	}
	if len(again) == 0 {
		return nil
	}
	return im.writeJobs(ctx, tx, again)
}
