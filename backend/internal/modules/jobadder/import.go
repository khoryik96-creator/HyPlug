package jobadder

// hp jobadder-import: MigratorX's export into the archive, exactly as
// extracted. The export is checked first (every part, every object's
// SHA-256), its indexes staged in the database, then the people, their
// notes and their files are written in batches, each batch one transaction
// of the company (as the system) with an audit entry naming the rows (ids
// only). A dry run checks and reads the same, and writes nothing.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/export"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// ImportOptions is one run of the importer.
type ImportOptions struct {
	Tenant string // the company (tnt_...)
	DryRun bool   // check and count, write nothing
	// ArchiveOnly holds the companies, contacts, jobs, placements and
	// invoices in the archive (none made live) until hp jobadder-release;
	// the company's hold is remembered, so later runs hold too.
	ArchiveOnly bool
	Manifest    string   // the manifest ZIP
	Parts       []string // the object part ZIPs (any order)
	Progress    io.Writer
}

// FileCounts is what a run did with files.
type FileCounts struct {
	Added, Unchanged int
	NoOwner          int      // of no one (or no note, or company) in the archive
	NotKept          []string // too large, or a virus found: where JobAdder served them
}

// ImportCounts is what a run did (or, dry, would do): numbers and ids only.
type ImportCounts struct {
	People struct {
		Added, Updated, Unchanged int
		Kept                      int // brought into HyPlug since: left as they were
		Erased                    int // deleted for good in HyPlug since: left out
		NoProfile                 int // only referred to in the export: no profile to keep
		WithPay                   int // with fields that hold pay (kept in their own table)
	}
	Notes struct {
		Added, Updated, Unchanged int
		NotAboutPeople            int // about no one in the archive (a company's, a job's): not kept yet
	}
	Files        FileCounts  // people's and their notes'
	Later        LaterCounts // what of it went to people already in HyPlug (bring_later.go)
	CompanyFiles FileCounts  // companies' (1.271.0)
	// Detailed counts the companies given what else JobAdder has of them, in what was empty in HyPlug
	// (Filled), those given a category among them, and the files put with their documents.
	Detailed struct{ Filled, Categories, Files, FilesNotPlaced int }
	Objects  int // objects checked

	RecordFiles FileCounts // contacts', jobs' and placements' (1.304.0)
	// Given counts the files put with the contacts, jobs and placements in HyPlug they are of.
	Given struct{ Contacts, Jobs, Placements, NotPlaced int }

	// Holding: the company's records are held in the archive (since
	// HeldSince): those new to HyPlug are kept there (Held) and nothing live
	// is made or changed, until hp jobadder-release.
	Holding   bool
	HeldSince *time.Time

	// Part 2: JobAdder's companies and contacts (found in HyPlug by the
	// duplicate rules' exact keys, else made), jobs, placements and invoices.
	// InBin counts those only in the archive as they, or the company,
	// contact or job they hang off, are in HyPlug's Bin (until restored).
	// LeftOut counts those someone left out of Make live that an import met
	// (a release does not read them), and LeftOutWith those kept waiting as
	// the company or job they hang off is left out (00348).
	Companies struct {
		Added, Matched, Unchanged int
		InBin                     int // one in HyPlug's Bin: not used, none made beside it
		Held                      int // held in the archive (-archive-only)
		LeftOut                   int
	}
	Contacts struct {
		Added, Matched, Unchanged int
		NoCompany                 int // their company not in HyPlug: kept in the archive only
		InBin                     int // they or their company in HyPlug's Bin: kept in the archive only
		Held                      int // held in the archive (-archive-only)
		Triaged                   int // kept in the archive by triage (1.226.0): a bucket not released
		LeftOut, LeftOutWith      int
	}
	Jobs struct {
		Added, Updated, Unchanged int
		Kept                      int // changed in HyPlug since: left as they are
		NoCompany                 int // kept in the archive only
		InBin                     int // their company or contact in HyPlug's Bin: kept in the archive only (one made before: left as it is)
		Held                      int // held in the archive (-archive-only); one live already: left as it is, its newer extraction for a run after the release
		Relinked                  int // given their contact, kept back by triage or left out before and made live by this release (1.226.1)
		LeftOut, LeftOutWith      int
	}
	Placements struct {
		Added, Updated, Unchanged int
		NoJob, NoStartDate        int // kept in the archive only
		InBin                     int // their job's company or contact in HyPlug's Bin: kept in the archive only
		FeesUnread                int // a salary or fee given that HyPlug cannot hold as written: none recorded for it
		Held                      int // held in the archive (-archive-only); one live already: left as it is
		LeftOut, LeftOutWith      int
	}
	Invoices struct {
		Added, Updated, Unchanged int
		NoJob                     int // of a job not in HyPlug (kept, on no job)
		InBin                     int // of a job whose company or contact is in HyPlug's Bin (kept, on no job)
		AmountsUnread             int // not added to the totals (not an amount as written)
		Held                      int // of a job held in the archive: on it once released
	}
	Applications ApplicationCounts // JobAdder's job applications (import_applications.go)
	// Years are the export's jobs (by when made), placements (by start) and
	// invoices (by date) per year, with the fees and invoiced amounts: only
	// the command prints them; they are never logged, kept or audited.
	Years map[int]*Year
}

// Year is a year's count, and its fees and invoiced amounts per currency
// (cancelled placements not counted).
type Year struct {
	Jobs, Placements, Invoices int
	Fees, Invoiced             map[string]*big.Rat
}

// year is the tally of a day's year (0: no day given).
func (c *ImportCounts) year(t *time.Time) *Year {
	y := 0
	if t != nil {
		y = t.Year()
	}
	if c.Years == nil {
		c.Years = map[int]*Year{}
	}
	if c.Years[y] == nil {
		c.Years[y] = &Year{Fees: map[string]*big.Rat{}, Invoiced: map[string]*big.Rat{}}
	}
	return c.Years[y]
}

// add adds an amount (exact, as written) to a currency's total.
func add(totals map[string]*big.Rat, cur, amount string) {
	v, ok := new(big.Rat).SetString(amount)
	if !ok {
		return
	}
	if totals[cur] == nil {
		totals[cur] = new(big.Rat)
	}
	totals[cur].Add(totals[cur], v)
}

// maxRecordBytes bounds a saved JSON response read whole (MigratorX indexes
// none larger than 32 MiB).
const maxRecordBytes = 32 << 20

// maxFileBytes bounds a file kept in the file store (read whole to be
// checked for viruses).
const maxFileBytes = 256 << 20

// batchSize is how many records a write transaction takes.
const batchSize = 200

// importer is one run.
type importer struct {
	s       *Service
	opts    ImportOptions
	who     authz.Principal
	stage   *stage
	objects *export.Objects
	run     string // the jobadder_import row ("" on a dry run)
	counts  ImportCounts
	cache   blobCache
	// companyInBin are the JobAdder companies found in HyPlug's Bin this
	// run (by JobAdder id): nothing is put on them.
	companyInBin map[string]bool
	dry          pgx.Tx // a dry run's one transaction (rolled back at the end)
	hold         bool   // the company's records are held in the archive (-archive-only)
	// triage: the contacts' buckets a release makes live (1.226.0); nil: every contact.
	// Contacts never scored are made live as before.
	triage    map[string]bool
	releasing bool   // hp jobadder-release (a plain run keeps those left out by triage out)
	chosenRun string // the run whose records alone a release makes live (00361); "": everything waiting
	// nowLive are the JobAdder contacts this release made live: jobs an earlier one made
	// live without them (kept back by triage, or left out) are given them (1.226.1).
	nowLive      map[string]bool
	releasedJobs map[string]bool // the JobAdder jobs this release wrote
}

// Import runs the importer.
func (s *Service) Import(ctx context.Context, opts ImportOptions) (ImportCounts, error) {
	if opts.Progress == nil {
		opts.Progress = io.Discard
	}
	m, err := export.OpenManifest(opts.Manifest)
	if err != nil {
		return ImportCounts{}, err
	}
	defer func() { _ = m.Close() }()
	im := &importer{s: s, opts: opts, who: authz.System(opts.Tenant), companyInBin: map[string]bool{}}
	if err := im.checkCompany(ctx); err != nil {
		return ImportCounts{}, err
	}
	im.stage, err = openStage(ctx, s.pool, opts.Tenant, !opts.DryRun)
	if err != nil {
		return ImportCounts{}, err
	}
	defer im.stage.close(ctx)
	im.say("Reading the export's indexes (%s)…", opts.Manifest)
	if err := im.stage.load(ctx, m); err != nil {
		return ImportCounts{}, err
	}
	im.say("Checking %d object parts (every file's SHA-256)…", len(m.Parts))
	paths, err := im.verify(ctx, m)
	if err != nil {
		return ImportCounts{}, err
	}
	if err := im.stage.index(ctx); err != nil {
		return ImportCounts{}, err
	}
	if n, err := im.stage.missing(ctx); err != nil {
		return ImportCounts{}, err
	} else if n > 0 {
		return ImportCounts{}, fmt.Errorf("%w: the indexes point at %d objects no part holds", export.ErrIntegrity, n)
	}
	im.objects = export.NewObjects(paths)
	defer func() { _ = im.objects.Close() }()
	if opts.DryRun { // one transaction, rolled back: later steps see what earlier ones would write
		err := database.InTx(ctx, s.pool, im.who, func(tx pgx.Tx) error {
			im.dry = tx
			if err := im.start(ctx, m); err != nil {
				return err
			}
			if err := im.steps(ctx); err != nil {
				return err
			}
			return errDry
		})
		im.dry, im.run = nil, ""
		if !errors.Is(err, errDry) {
			return im.counts, err
		}
		return im.counts, nil
	}
	if err := im.stage.holdPeople(ctx, opts.Tenant); err != nil {
		return ImportCounts{}, err
	}
	if err := im.start(ctx, m); err != nil {
		return ImportCounts{}, err
	}
	if err := im.steps(ctx); err != nil {
		return im.counts, err
	}
	if err := im.finish(ctx); err != nil {
		return im.counts, err
	}
	return im.counts, nil
}

// steps writes the archive's people, notes and files, gives what is new to
// those in HyPlug already, then writes the companies, contacts, jobs,
// placements, invoices and job applications.
func (im *importer) steps(ctx context.Context) error {
	for _, step := range []struct {
		what string
		run  func(context.Context) error
	}{{"people", im.people}, {"notes", im.notes}, {"files", im.filesThenPeopleIn},
		{"new notes and CVs of people in HyPlug already", im.later}, {"companies", im.companies},
		{"companies' files", im.companyFiles}, {"companies' details", im.companyDetails}, {"contacts", im.contacts},
		{"jobs", im.jobs}, {"placements", im.placements}, {"contacts', jobs' and placements' files", im.recordFiles},
		{"those files onto the records in HyPlug", im.giveRecordsFiles}, {"invoices", im.invoices},
		{"job applications", im.applications}, {"applications of people in HyPlug onto their jobs", im.putApplications}} {
		im.say("Importing %s…", step.what)
		if err := step.run(ctx); err != nil {
			return err
		}
	}
	return nil
}

func (im *importer) say(format string, args ...any) {
	_, _ = fmt.Fprintf(im.opts.Progress, format+"\n", args...)
}

// checkCompany refuses a company that is not on the server.
func (im *importer) checkCompany(ctx context.Context) error {
	if im.opts.Tenant == "" {
		return errors.New("-company is required (the company's tnt_ id)")
	}
	var exists bool
	err := database.InTx(ctx, im.s.pool, im.who, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM tenant WHERE id = app_current_tenant())`).Scan(&exists)
	})
	if err == nil && !exists {
		err = fmt.Errorf("no company %s", im.opts.Tenant)
	}
	return err
}

// verify checks every part and stages where each object is.
func (im *importer) verify(ctx context.Context, m *export.Manifest) ([]string, error) {
	var rows [][]any
	flush := func() error {
		if len(rows) == 0 {
			return nil
		}
		err := im.stage.objects(ctx, rows)
		rows = rows[:0]
		return err
	}
	paths, err := export.VerifyParts(m, im.opts.Parts, func(part int, o export.Object) error {
		im.counts.Objects++
		rows = append(rows, []any{o.ID, part, o.SHA256, o.Bytes})
		if len(rows) >= 1000 {
			return flush()
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return paths, flush()
}

// start records the run, and whether the company's records are held.
func (im *importer) start(ctx context.Context, m *export.Manifest) error {
	return im.write(ctx, func(tx pgx.Tx) error {
		id, err := store.New(tx).StartJobadderImport(ctx, store.StartJobadderImportParams{
			Snapshot: cut(m.Snapshot, 200), Source: cut(m.Report.Summary.Source, 200), Demo: m.Demo,
		})
		im.run = id
		if err != nil {
			return err
		}
		return im.startHold(ctx, tx)
	})
}

// finish records what the run did (numbers only) and audits it.
func (im *importer) finish(ctx context.Context) error {
	summary := im.summary()
	raw, err := json.Marshal(summary)
	if err != nil {
		return err
	}
	return database.InTx(ctx, im.s.pool, im.who, func(tx pgx.Tx) error {
		if err := store.New(tx).FinishJobadderImport(ctx, store.FinishJobadderImportParams{ID: im.run, Counts: raw}); err != nil {
			return err
		}
		return im.s.audit(ctx, tx, "jobadder.import_finished", "jobadder_import", im.run, summary)
	})
}

// summary is the run's counts as kept and audited (numbers only).
func (im *importer) summary() map[string]any { return countsSummary(im.counts) }

// countsSummary is a run's counts as kept and audited (numbers only).
func countsSummary(c ImportCounts) map[string]any {
	return map[string]any{
		"people": map[string]int{"added": c.People.Added, "updated": c.People.Updated, "unchanged": c.People.Unchanged,
			"kept": c.People.Kept, "erased": c.People.Erased, "noProfile": c.People.NoProfile, "withPay": c.People.WithPay},
		"notes": map[string]int{"added": c.Notes.Added, "updated": c.Notes.Updated, "unchanged": c.Notes.Unchanged,
			"notAboutPeople": c.Notes.NotAboutPeople},
		"files": map[string]int{"added": c.Files.Added, "unchanged": c.Files.Unchanged, "noOwner": c.Files.NoOwner, "notKept": len(c.Files.NotKept)},
		"later": map[string]int{"people": c.Later.People, "filled": c.Later.Filled, "notes": c.Later.Notes, "cvs": c.Later.CVs, "cvsLeft": c.Later.CVsLeft,
			"inBin": c.Later.InBin, "failed": c.Later.Failed},
		"companyFiles": map[string]int{"added": c.CompanyFiles.Added, "unchanged": c.CompanyFiles.Unchanged, "noOwner": c.CompanyFiles.NoOwner,
			"notKept": len(c.CompanyFiles.NotKept)},
		"companyDetails": map[string]int{"filled": c.Detailed.Filled, "categories": c.Detailed.Categories, "files": c.Detailed.Files,
			"filesNotPlaced": c.Detailed.FilesNotPlaced},
		"recordFiles": map[string]int{"added": c.RecordFiles.Added, "unchanged": c.RecordFiles.Unchanged, "noOwner": c.RecordFiles.NoOwner,
			"notKept": len(c.RecordFiles.NotKept)},
		"recordFilesGiven": map[string]int{"contacts": c.Given.Contacts, "jobs": c.Given.Jobs, "placements": c.Given.Placements, "filesNotPlaced": c.Given.NotPlaced},
		"objects":          c.Objects,
		"holding":          c.Holding,
		"companies": map[string]int{"added": c.Companies.Added, "matched": c.Companies.Matched, "unchanged": c.Companies.Unchanged,
			"inBin": c.Companies.InBin, "held": c.Companies.Held, "leftOut": c.Companies.LeftOut},
		"contacts": map[string]int{"added": c.Contacts.Added, "matched": c.Contacts.Matched, "unchanged": c.Contacts.Unchanged,
			"noCompany": c.Contacts.NoCompany, "inBin": c.Contacts.InBin, "held": c.Contacts.Held, "triaged": c.Contacts.Triaged,
			"leftOut": c.Contacts.LeftOut, "leftOutWith": c.Contacts.LeftOutWith},
		"jobs": map[string]int{"added": c.Jobs.Added, "updated": c.Jobs.Updated, "unchanged": c.Jobs.Unchanged, "kept": c.Jobs.Kept,
			"noCompany": c.Jobs.NoCompany, "inBin": c.Jobs.InBin, "held": c.Jobs.Held, "relinked": c.Jobs.Relinked,
			"leftOut": c.Jobs.LeftOut, "leftOutWith": c.Jobs.LeftOutWith},
		"placements": map[string]int{"added": c.Placements.Added, "updated": c.Placements.Updated, "unchanged": c.Placements.Unchanged,
			"noJob": c.Placements.NoJob, "noStartDate": c.Placements.NoStartDate, "inBin": c.Placements.InBin, "feesUnread": c.Placements.FeesUnread,
			"held": c.Placements.Held, "leftOut": c.Placements.LeftOut, "leftOutWith": c.Placements.LeftOutWith},
		"invoices": map[string]int{"added": c.Invoices.Added, "updated": c.Invoices.Updated, "unchanged": c.Invoices.Unchanged,
			"noJob": c.Invoices.NoJob, "inBin": c.Invoices.InBin, "held": c.Invoices.Held},
		"applications": map[string]int{"added": c.Applications.Added, "updated": c.Applications.Updated, "unchanged": c.Applications.Unchanged,
			"noPerson": c.Applications.NoPerson, "noJob": c.Applications.NoJob, "put": c.Applications.Put, "moved": c.Applications.Moved,
			"held": c.Applications.Held, "inBin": c.Applications.InBin, "failed": c.Applications.Failed},
	}
}

// write runs f in one transaction of the company, unless the run is dry
// (then f runs inside the dry run's one transaction, rolled back at the
// end: it writes nothing that stays).
func (im *importer) write(ctx context.Context, f func(tx pgx.Tx) error) error {
	if im.dry == nil {
		return database.InTx(ctx, im.s.pool, im.who, f)
	}
	return pgx.BeginFunc(ctx, im.dry, f) // a savepoint
}

var errDry = errors.New("dry run: rolled back")

// blobCache keeps the last few saved responses read (a page of 100
// candidates is one response).
type blobCache struct {
	ids  []string
	data [][]byte
}

func (im *importer) blob(id string, part int, sha string, size int64) ([]byte, error) {
	for i, cached := range im.cache.ids {
		if cached == id {
			return im.cache.data[i], nil
		}
	}
	data, err := im.objects.Read(part, id, sha, size, maxRecordBytes)
	if err != nil {
		return nil, err
	}
	if len(im.cache.ids) >= 4 {
		im.cache.ids, im.cache.data = im.cache.ids[1:], im.cache.data[1:]
	}
	im.cache.ids, im.cache.data = append(im.cache.ids, id), append(im.cache.data, data)
	return data, nil
}
