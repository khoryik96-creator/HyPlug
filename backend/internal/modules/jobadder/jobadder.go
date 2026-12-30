// Package jobadder is the JobAdder archive (1.196.0): an agency's history in
// JobAdder, brought in exactly as MigratorX extracted it (hp
// jobadder-import), kept read-only, found in candidate search and brought
// into HyPlug a person at a time ("Bring into HyPlug", through the one
// duplicate check). Nothing is cleaned, renamed, merged or worked out on the
// way in; a person's pay fields are kept apart, behind
// candidates.compensation:read. Then (part 2) the account's companies and
// contacts are found in HyPlug by the duplicate rules' exact keys or made,
// its jobs and placements (fees behind placements.fees:read) made through
// their modules, and its invoices kept here; nothing fires for any of them.
//
// Layout (the same in every module):
//
//	jobadder.go     the module's public API: what internal/app and other modules may use
//	domain*.go      the rules, as pure functions on plain values (unit tested)
//	import*.go      hp jobadder-import (internal/export reads MigratorX's export)
//	service.go      use cases: one transaction each, rules + storage + audit
//	bring.go        Bring into HyPlug (bring_group.go: with JobAdder's own duplicates; bring_batch.go: many at once)
//	bring_all*.go   Bring in all (1.262.0): everyone left in the archive, in one run in the background
//	company_details.go what else JobAdder has of a company made live: its category, LinkedIn page and place, and its files
//	holding.go      hp jobadder-import -archive-only's hold and hp jobadder-release
//	clear.go        hp jobadder-clear
//	list.go         the archive's list, with who is in HyPlug already (alike.go: JobAdder's own duplicates)
//	cv*.go          the CV check (1.206.0): the archive's résumés read before anyone is brought in
//	waiting*.go     the Waiting list (1.254.0): what a release would make live, what it would leave in the archive, and changing both
//	domain_extras.go what else a person's record says that HyPlug has a place for: work status, IT skills, salary with its currency
//	domain_edits.go what someone changed of a waiting record: ApplyEdits is the one place it is put into the record
//	transfer*.go    Send to HyPlug (1.250.0): MigratorX's export uploaded, then imported, sorted and released on the job queue
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/jobadder.sql); private to this module
package jobadder

import (
	"context"
	"encoding/json"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/salaryview"
)

// Files is the file store the archive's files are kept in (each checked for
// viruses as it is put).
type Files interface {
	Put(key string, data []byte) error
	Delete(key string) error
	Open(key string) (*os.File, error)
	SignedURL(key string, ttl time.Duration) string // a link the AI worker downloads a résumé by
}

// Incoming is an archive person as the candidates module takes them.
type Incoming struct {
	FirstName, LastName                                                         string
	KnownName                                                                   string // as far as it is a person's (knownName): what the duplicate check compares
	Email, Phone, AltPhone, LinkedinURL, CurrentTitle, CurrentCompany, Location *string
	Extras                                                                      Extras // for what HyPlug lacks of them
}

// Brought is who they are in HyPlug now.
type Brought struct {
	CandidateID string
	Joined      bool
	By          string // email, linkedin or phone ("" when made)
	Filled      []string
	Flagged     bool // made, and put on Possible duplicates with a candidate of another name
}

// Looking is an archive person as the duplicate check reads them, to say
// who they already are in HyPlug before anyone brings them in.
type Looking struct {
	Name            string // as far as it is a person's (knownName)
	Emails, Phones  []string
	LinkedinProfile string // app_linkedin_profile's key ("" none)
}

// Match is the candidate an archive person already is (CandidateID "" for
// no one): by email, linkedin or phone; Possible when they have another
// name.
type Match struct {
	CandidateID, CandidateName, By string
	Possible                       bool
}

// Candidates brings someone in through the one duplicate check, in the
// caller's transaction (the candidates module), with what their other
// JobAdder records add; InHyPlug says who each of some people already is by
// the same rules (only candidates the user may see), SameName whether two
// names are one person's, as the check reads them, AnotherName whether two
// with one address have clearly different ones, and WhoIs what tells who a
// candidate is (also one in the Bin, in the Bin's own transaction).
// HoldMerging has merges of a candidate wait until tx ends, and says whether
// they are still there (not in the Bin, nor merged away). MergedIn is what
// each merge into a candidate that can still be undone moved here
// (MoveCandidateKeeping). GiveExtras fills what a candidate here lacks from
// their records and says which fields; held: not yet, a merge into them can
// still be undone.
type Candidates interface {
	GiveExtras(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string, records ...Extras) (filled []string, held bool, err error)
	MergedIn(ctx context.Context, tx pgx.Tx, candidateID string) ([]json.RawMessage, error)
	BringIn(ctx context.Context, tx pgx.Tx, p authz.Principal, in Incoming, others ...Incoming) (Brought, error)
	InHyPlug(ctx context.Context, tx pgx.Tx, people []Looking) ([]Match, error)
	SameName(a, b string) bool
	AnotherName(a, b string) bool
	WhoIs(ctx context.Context, tx pgx.Tx, candidateID string) (Looking, error)
	HoldMerging(ctx context.Context, tx pgx.Tx, candidateID string) (there bool, err error)
}

// Users acts for a user who started a bulk Bring into HyPlug (the identity
// module): false when they can no longer sign in. UserNames are who changed
// the Waiting list or started a Bring in all, also those who have left.
type Users interface {
	PrincipalFor(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error)
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// Notes writes a note copied from JobAdder in the caller's transaction (the
// notes module): a plain note marked as from JobAdder, dated as JobAdder
// dated it (writtenAt; today when nil), never counted as anyone's activity.
// MoveNotes moves some of a candidate's notes to another (an undone merge).
type Notes interface {
	MoveNotes(ctx context.Context, tx pgx.Tx, fromID, toID string, ids []string) error
	ImportNote(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, body, from string, writtenAt *time.Time) (string, error)
}

// Documents keeps a CV for a candidate in the caller's transaction (the
// documents module); undo removes a file kept, if the transaction rolls back.
// The free rules alone read it (1.254.15). MoveCVs moves some of theirs, as
// MoveNotes; CountAgain has what some say count for whose they are now, and OwnerOf
// is who that is ("": deleted). RestoreReplaced puts back the CVs that gave
// their place to another by themselves (CVKept.Replaced) where there is room
// again. GiveAnswers is for what the paid AI answers after they were brought
// in: that CV is read again with it, and nothing is asked anew.
// ImportedWaiting is how many imported CVs the free rules have still to read.
type Documents interface {
	AddCV(ctx context.Context, tx pgx.Tx, tenantID, candidateID string, cv CVIn) (kept CVKept, undo func(), err error)
	MoveCVs(ctx context.Context, tx pgx.Tx, fromID, toID string, ids []string) error
	CountAgain(ctx context.Context, tx pgx.Tx, tenantID string, ids []string) error
	OwnerOf(ctx context.Context, tx pgx.Tx, id string) (candidateID string, err error)
	RestoreReplaced(ctx context.Context, tx pgx.Tx, ids []string) error
	GiveAnswers(ctx context.Context, tx pgx.Tx, tenantID, documentID string, known Answered) error
	ImportedWaiting(ctx context.Context, tx pgx.Tx) (int, error)
}

// CVKept is what became of a résumé: the candidate's CV it is (ID; "" when the
// profile has no room for it or HyPlug does not take its kind), whether it is
// new (else they had that very file already), and the CV that went to the Bin
// for it ("" for none).
type CVKept struct {
	ID       string
	Added    bool
	Replaced string
}

// CVIn is a résumé of the archive, to be one of a candidate's CVs. It comes
// among them by its date in JobAdder (Dated; nil: behind them all): one from
// an archive never passes for their newest over one a recruiter uploaded since.
// Behind is the one added just before it, more surely a résumé (NewestFirst),
// when it is brought in with their others: it stays behind that one ("": none).
type CVIn struct {
	FileName string
	Data     []byte
	Dated    *time.Time
	Behind   string
	Known    Answered // what the paid AI answered about it in the archive, given back
	// Waited: its person was brought in on their own, so someone waits for
	// it: it is read with people's own work, not after the rest of the import.
	Waited bool
	// Over are the CVs the archive made for them that are older than this one
	// in JobAdder, the oldest first, and Under their CVs newer there, and those
	// that came just before it: it comes in front of the first, and behind the
	// others. Replace: it came after they were brought in, and on a full profile
	// the oldest of Over goes to the Bin for it (none: it is left out).
	Over, Under []string
	Replace     bool
}

// Answered is what the AI answered about a résumé's text before ("" and
// none: nothing).
type Answered struct {
	TextSHA256 string
	Answers    []byte // as JSON
}

// CVReader is HyPlug's CV reader for the archive's résumés (the documents
// module), in the caller's transaction: how a résumé's text is read now
// (as document.parse_cv's payload: the rules, the paid AI only when ask,
// salary taken out of what it reads), what a reading
// keeps (values quoted in the text), its AI tokens counted, the values a
// reading gives a candidate (CVValues), and a name it read that a person
// said was wrong, kept as a correction once the résumé is a CV in HyPlug.
type CVReader interface {
	CleanText(text string) string
	ReadingOf(ctx context.Context, tx pgx.Tx, tenantID, text, fileName string, kept []api.AiAnswer, ask bool) (api.DocumentParseCvJob, error)
	Grounded(ctx context.Context, tx pgx.Tx, text, fileName string, profile api.ParsedProfile) (api.ParsedProfile, error)
	ReadingAI(ctx context.Context, tx pgx.Tx, tenantID, sourceID, runKey string, who *string, tokens int64) error
	Values(profile api.ParsedProfile) CVValues
	NameCorrected(ctx context.Context, tx pgx.Tx, documentID, candidateID, reader, actorID string) error
}

// CVCost says what the paid AI reading résumés takes (the aiusage module),
// in the caller's transaction: textLength is the archive's usual résumé's
// (0: not known).
type CVCost interface {
	ReadingCVs(ctx context.Context, tx pgx.Tx, tenantID string, textLength int) (CVReadingCost, error)
}

// CVReadingCost is one résumé's cost, and what is left.
type CVReadingCost struct {
	On        bool    // the company has an AI set up
	PerCV     int64   // about how many tokens one takes
	ByCompany bool    // PerCV is the average of the CVs read for the company
	Left      int64   // tokens left of the month for reading CVs
	Price     *string // about what one costs, in Currency (nil: no prices set)
	Currency  string
}

// CompanyIn is a JobAdder company as the companies module takes it.
type CompanyIn struct {
	Name           string
	Website, Phone *string
	CreatedAt      *time.Time
	// What else is known of it (1.271.0): only FillCompany and CheckCompany read these.
	Category, LinkedinURL, Industry, Size, Address, City, Country, About *string
}

// ContactIn is a JobAdder contact as the contacts module takes them.
type ContactIn struct {
	CompanyID                   string
	FirstName, LastName         string
	Title, Email, Phone, Mobile *string
	CreatedAt                   *time.Time
}

// Clients finds a JobAdder company or contact in HyPlug by the duplicate
// rules' exact keys only (matchedBy says which: website, name or email),
// else makes it, marked as from JobAdder, in the caller's transaction (the
// companies and contacts modules). Nothing is queued. One found in HyPlug's
// Bin is matchedBy InBin (id ""): it is not used, and none is made beside it.
// FindCompanies and FindContacts only look: what Company and Contact would
// find for each, in order, making none (the Waiting list). Named and Search
// are what a waiting record can be put on (never one in the Bin), and Check
// a form's own checks: the values tidied, and what is wrong by the field's
// name on the Waiting list (EditFields). Categories are the agency's company
// categories (Settings). FillCompany puts what else is known of a company in
// what is empty in HyPlug (there: false when it is deleted or in the Bin),
// AddCompanyFile a file with its documents ("": it could not be kept).
type Clients interface {
	Company(ctx context.Context, tx pgx.Tx, in CompanyIn) (id, matchedBy string, err error)
	Contact(ctx context.Context, tx pgx.Tx, in ContactIn) (id, matchedBy string, err error)
	FindCompanies(ctx context.Context, tx pgx.Tx, ins []CompanyIn) ([]InPlace, error)
	FindContacts(ctx context.Context, tx pgx.Tx, ins []ContactIn) ([]InPlace, error)
	CompaniesNamed(ctx context.Context, tx pgx.Tx, ids []string) ([]Named, error)
	ContactsNamed(ctx context.Context, tx pgx.Tx, ids []string) ([]Named, error)
	SearchCompanies(ctx context.Context, tx pgx.Tx, words []string, limit int) ([]Named, error)
	SearchContacts(ctx context.Context, tx pgx.Tx, companyID string, words []string, limit int) ([]Named, error)
	CheckCompany(in CompanyIn) (CompanyIn, apperr.FieldErrors)
	Categories(ctx context.Context, tx pgx.Tx) ([]Category, error)
	FillCompany(ctx context.Context, tx pgx.Tx, companyID string, in CompanyIn) (filled []string, there bool, err error)
	AddCompanyFile(ctx context.Context, tx pgx.Tx, tenantID, companyID, section, fileName string, data []byte) (documentID string, undo func(), err error)
	CheckContact(in ContactIn) (ContactIn, apperr.FieldErrors)
}

// Named is a company or contact in HyPlug a waiting record can be put on.
type Named struct {
	ID, Name  string
	Detail    *string // to tell two apart: a company's website, a contact's position
	CompanyID string  // a contact's
}

// InPlace is what HyPlug has for a JobAdder company or contact: its id and
// what matched (By InBin and no id: in HyPlug's Bin; "" and no id: nothing).
type InPlace struct{ ID, By string }

// InBin is a company or contact found in HyPlug's Bin (Clients' matchedBy),
// and why a record is only in the archive: it, or the company, contact or
// job it hangs off, is in HyPlug's Bin (until restored: a later run brings
// it in then).
const InBin = "in_bin"

// Bin says which of some HyPlug companies, contacts and jobs are in
// HyPlug's Bin (those modules): the import puts nothing on one.
type Bin interface {
	InBin(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error)
}

// JobIn is a JobAdder job as the jobs module takes it.
type JobIn struct {
	CompanyID                           string
	ContactID                           *string
	Title, Status                       string // Status: open, on_hold, filled or closed
	SourceStatus, Location, Description *string
	CreatedAt                           *time.Time
}

// Jobs makes an imported job (id "") or brings it up to date, if no one has
// changed it since (version: as the import left it), in the caller's
// transaction (the jobs module). Nothing is queued, and the AI does not
// check its possible candidates by itself (the matching module). CheckJob is
// the job form's own checks (as Clients'), JobsThere which of some are in
// HyPlug still (also in the Bin).
type Jobs interface {
	JobsThere(ctx context.Context, tx pgx.Tx, ids []string) (map[string]bool, error)
	ImportJob(ctx context.Context, tx pgx.Tx, id string, version int, in JobIn) (newID string, newVersion int, changed bool, err error)
	CheckJob(in JobIn) (JobIn, apperr.FieldErrors)
}

// PlacementIn is a JobAdder placement as the placements module takes it.
type PlacementIn struct {
	JobID                                 string
	PersonID, CandidateName, SourceStatus *string
	Status                                string // active or cancelled
	StartDate                             time.Time
	EndDate                               *time.Time
	GuaranteeDays                         int
	JobTitle, CompanyName                 *string
	JobType                               string // permanent or contract
	CreatedAt                             *time.Time
	Money                                 Money
}

// Placements writes or rewrites an imported placement with its salary and
// fee, in the caller's transaction (the placements module). Nothing is
// queued, sent or reminded.
// ArchivePeopleInUse are the archive people imported placements name (hp
// jobadder-clear keeps them).
type Placements interface {
	ImportPlacement(ctx context.Context, tx pgx.Tx, id string, in PlacementIn) (string, error)
	ArchivePeopleInUse(ctx context.Context, tx pgx.Tx) ([]string, error)
}

// Deps are the other modules the archive uses (wired in internal/app).
type Deps struct {
	Candidates Candidates
	Notes      Notes
	Documents  Documents
	Clients    Clients
	Jobs       Jobs
	Placements Placements
	// Attachments keeps the files of contacts, jobs and placements (record_files.go).
	Attachments Attachments
	Bin         Bin
	// Applications puts people on jobs as JobAdder had them (import_applications.go).
	Applications Applications
	Users        Users
	Reader       CVReader
	Cost         CVCost
	// Emails is the contacts module's email check (1.226.0: a migrated contact's health); nil: emails not checked.
	Emails EmailChecks
	// MaxCVBytes is the largest résumé the CV check reads (HP_MAX_UPLOAD_BYTES, as a CV uploaded).
	MaxCVBytes int64
	// CVsKept is how many CVs of their own a candidate's profile has room for.
	CVsKept int
	// TransferDir is where exports sent from MigratorX are kept
	// (HP_JOBADDER_TRANSFER_DIR, 1.250.0; "": Send to HyPlug is off). Not
	// the file store: it is not backed up.
	TransferDir string
	// FilesDir and BackupDir are where uploads and backups are kept
	// (HP_FILES_DIR; HP_BACKUP_DIR, "" when not known here): the room Bring in all needs.
	FilesDir, BackupDir string
	// BackupsKept is how many nightly backups are kept (HP_BACKUP_KEEP).
	BackupsKept int
	// MaxUploadBytes is HP_MAX_UPLOAD_BYTES: a piece of a file sent is within it.
	MaxUploadBytes int64
	// PublicURL is where people reach HyPlug (HP_PUBLIC_URL): the address MigratorX sends to.
	PublicURL string
	// Zone is the agency's time zone (HP_TIME_ZONE): the day and year a
	// JobAdder job was made there, as JobAdder's own reports count them.
	Zone *time.Location
}

// Module is the jobadder module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, files Files, deps Deps) *Module {
	svc := &Service{pool: pool, files: files, deps: deps, bringAll: bringAllLimits()}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// LimitBringAll changes how Bring in all goes about it (tests).
func (m *Module) LimitBringAll(change func(*BringAllLimits)) { change(&m.service.bringAll) }

// Import runs hp jobadder-import.
func (m *Module) Import(ctx context.Context, opts ImportOptions) (ImportCounts, error) {
	return m.service.Import(ctx, opts)
}

// Release runs hp jobadder-release: what -archive-only held, made live.
func (m *Module) Release(ctx context.Context, opts ReleaseOptions) (Released, error) {
	return m.service.Release(ctx, opts)
}

// ScoreContacts runs hp jobadder-contacts (1.226.0): the archive's contacts
// scored and put in buckets for a release with triage.
func (m *Module) ScoreContacts(ctx context.Context, opts HealthOptions) (HealthReport, error) {
	return m.service.ScoreContacts(ctx, opts)
}

// Clear runs hp jobadder-clear: the archive's records never brought into
// HyPlug removed, with their files.
func (m *Module) Clear(ctx context.Context, opts ClearOptions) (Cleared, error) {
	return m.service.Clear(ctx, opts)
}

// OutsideJobHandlers runs bulk Bring into HyPlug, Bring in all and Send to HyPlug's runs
// on the core queue, with no queue transaction open (each person, and each
// batch of an import, in a transaction of its own).
func (m *Module) OutsideJobHandlers() jobqueue.OutsideHandlers {
	return jobqueue.OutsideHandlers{
		api.JobKindJobadderBringBatch:  m.service.runBatch,
		api.JobKindJobadderBringAll:    m.service.runBringAll,
		api.JobKindJobadderTransferRun: m.service.runTransfer,
	}
}

// AuthenticateTransferCode signs MigratorX in with a Send to HyPlug code
// (IsTransferCode): as the person who made it, able only to send the export.
func (m *Module) AuthenticateTransferCode(ctx context.Context, code string) (authz.Principal, error) {
	return m.service.AuthenticateTransferCode(ctx, code)
}

// RecordSalaryViewsWith counts each opening of an archive person's page
// that shows their pay in the log of who was shown a salary (the auditlog
// module).
func (m *Module) RecordSalaryViewsWith(r salaryview.Recorder) { m.service.salaryViews = r }

// PersonName is an archive person as an imported placement names them.
type PersonName struct {
	Name        string
	CandidateID *string // brought into HyPlug as this candidate
}

// People names some archive people (ids), in the caller's transaction:
// who imported placements are about.
func (m *Module) People(ctx context.Context, tx pgx.Tx, ids []string) (map[string]PersonName, error) {
	return m.service.peopleNamed(ctx, tx, ids)
}

// ReadCVs queues reading the archive's résumés (the CV check, hp
// jobadder-read-cvs), as p (the system for the command).
func (m *Module) ReadCVs(ctx context.Context, p authz.Principal, opts ReadOptions) (ReadCounts, error) {
	return m.service.ReadCVs(ctx, p, opts)
}

// CVCheck is how far the CV check is, and its groups (hp jobadder-read-cvs).
func (m *Module) CVCheck(ctx context.Context, p authz.Principal) (CheckSummary, error) {
	return m.service.CheckSummary(ctx, p)
}

// JobHandlers returns the handlers for this module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{
		api.JobKindJobadderCvExtracted: m.service.saveCVText,
		api.JobKindJobadderCvReadDone:  m.service.saveCVReading,
	}
}

// DeadJobHandlers end a bulk Bring into HyPlug whose job failed for good
// (an error on every try): failed, those done so far staying done, so its
// page stops waiting for it. And they mark a résumé's reading failed when
// its job is given up (the CV check), and a Send to HyPlug run failed. Bring
// in all's is paused, to go on with.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{
		api.JobKindJobadderBringBatch:  m.service.batchDied,
		api.JobKindJobadderBringAll:    m.service.bringAllDied,
		api.JobKindJobadderCvExtract:   m.service.cvJobDied,
		api.JobKindJobadderCvRead:      m.service.cvJobDied,
		api.JobKindJobadderTransferRun: m.service.transferDied,
	}
}
