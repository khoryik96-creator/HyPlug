// Package reports works out how the business is doing over a period: how far
// candidates get (pipeline conversion), which sources bring candidates who
// get hired, placements and fees per recruiter, and how long jobs take to
// fill; each user's activity (calls, CVs sent, interviews arranged,
// placements) against the targets owners and admins set; and the revenue
// forecast (fees expected from the pipeline, weighted by stage).
//
// It reads other modules' records through their public functions, in one
// transaction, as the user (fees and salary budgets the user may not see are
// left out by the database). Its own tables are the targets, the
// forecast's stage weights and the forecasts typed over the worked-out ones.
//
// Layout:
//
//	reports.go                     the module's public API and what it needs from other modules
//	domain.go                      the period report's calculations (unit tested)
//	activity_domain.go             weeks, months, counting activity, targets (unit tested)
//	forecast_domain.go             expected fees, weighting, totals (unit tested)
//	service.go                     the period report: one read-only transaction
//	activity.go                    activity against targets; the targets and weights
//	activity_items*.go             what is behind each activity number (the domain unit tested)
//	performance*.go                performance over time (the domain unit tested)
//	performance_items*.go          what is behind each performance number (the domain unit tested)
//	forecast.go                    the revenue forecast
//	forecast_board_domain.go       each recruiter's candidates in a month (unit tested)
//	forecast_board.go              the forecast board, and forecasts typed over the worked-out ones
//	http.go, targets_http.go,      HTTP handlers: contract types <-> service calls
//	forecast_http.go
//	export.go, export_targets.go   the reports as Excel or CSV
//	internal/store                 generated SQL (db/queries/reports.sql)
package reports

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Application is an application made in the period (pipeline module).
type Application struct {
	CandidateID string
	Channel     *string
	Stages      []string
	Categories  []string // the category of each of Stages ("": its kind's first)
}

// Placed is an application's first move to placed (pipeline module).
type Placed struct {
	JobID               string
	CreatedAt, PlacedAt time.Time
}

// ErrTooMuchData is what a source returns when a period holds more than one
// read takes: the report asks for a shorter period instead of counting part.
var ErrTooMuchData = errors.New("reports: too much data in the period")

// tooMuch turns ErrTooMuchData into a request for a shorter period.
func tooMuch(err error) error {
	if errors.Is(err, ErrTooMuchData) {
		return apperr.Validation(apperr.FieldErrors{{Field: "from", Message: "this period holds too much to count at once; choose a shorter one"}})
	}
	return err
}

// Job is what reports need to know about a job (jobs module).
type Job struct {
	Title   string
	Opened  time.Time
	OwnerID *string
}

// JobFirst is when something first happened on a job: its first CV sent (its
// first move to submitted), or its first placement.
type JobFirst struct {
	JobID string
	At    time.Time
}

// Deps is what the module reads from other modules, in its transaction.
type Deps struct {
	Applications interface {
		Facts(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Application, error)
		FirstPlaced(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Placed, error)
		// FirstCVs are the jobs whose first CV was sent from one instant to another.
		FirstCVs(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]JobFirst, error)
		// FirstPlacements are the jobs first placed from one instant to another.
		FirstPlacements(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]JobFirst, error)
		// JobsMovedToBefore are those of some jobs with a move to stage before an instant.
		JobsMovedToBefore(ctx context.Context, tx pgx.Tx, stage string, jobIDs []string, before time.Time) (map[string]bool, error)
		// CategoriesReached gives every category each application got to, and when.
		CategoriesReached(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string][]Reach, error)
		// Categories are the company's stage categories, in order.
		Categories(ctx context.Context, tx pgx.Tx) ([]Category, error)
	}
	// Sources returns where each candidate came from (candidates module).
	Sources interface {
		Sources(ctx context.Context, tx pgx.Tx, ids []string) (map[string]*string, error)
	}
	Jobs interface {
		Jobs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Job, error)
	}
	Placements interface {
		Facts(ctx context.Context, tx pgx.Tx, fromDay, toDay time.Time) ([]Placement, error)
	}
	Users interface {
		UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	}
	// Activity reads what each user did (candidates, notes, pipeline,
	// emails, interviews and placements modules).
	Activity ActivitySources
	// CVEmails reads the CVs emailed from a candidate on a job (emails
	// module, by the pipeline's applications): a job's first CV may be one.
	CVEmails interface {
		// OnJobs are the CVs emailed from one instant to another, by job.
		OnJobs(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]JobFirst, error)
		// JobsBefore are those of some jobs with a CV emailed before an instant.
		JobsBefore(ctx context.Context, tx pgx.Tx, jobIDs []string, before time.Time) (map[string]bool, error)
	}
	// Records names what activity was about, only what the user may see
	// (pipeline, candidates, contacts, companies and jobs modules).
	Records interface {
		Applications(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Linked, error)
		Names(ctx context.Context, tx pgx.Tx, refs []Ref) (map[Ref]Record, error)
	}
	// Forecast reads the open pipeline and what each placement would bring
	// (pipeline, placements, jobs and companies modules).
	Forecast ForecastSources
	// Labels gives the words for the company's lists (settings module), so
	// sources read as Settings names them. Optional.
	Labels interface {
		Labels(ctx context.Context, tx pgx.Tx) (map[string]map[string]string, error)
	}
}

// ActivitySources read, in the caller's transaction, what users did in a
// period: [from, to) as instants, or fromDay..toDay as days. by, where taken,
// are the people whose actions to read (everyone's when none): the database
// reads only theirs.
type ActivitySources interface {
	ScreeningCalls(ctx context.Context, tx pgx.Tx, fromDay, toDay time.Time, by []string) ([]ScreeningCall, error)
	CallNotes(ctx context.Context, tx pgx.Tx, from, to time.Time, by []string) ([]CallNote, error)
	// ScreeningCallNotes returns those of some notes written with one of the
	// ScreeningCalls: the note is the call, not another one.
	ScreeningCallNotes(ctx context.Context, tx pgx.Tx, noteIDs []string) ([]string, error)
	Submitted(ctx context.Context, tx pgx.Tx, from, to time.Time, by []string) ([]CVSent, error)
	CVsEmailed(ctx context.Context, tx pgx.Tx, from, to time.Time, by []string) ([]CVSent, error)
	Interviews(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Done, error)
	Placements(ctx context.Context, tx pgx.Tx, from, to time.Time) ([]Done, error)
	// CategoryMoves are users moving applications into a stage of a category.
	CategoryMoves(ctx context.Context, tx pgx.Tx, from, to time.Time, by []string) ([]CategoryMove, error)
	// Categories are the keys of the company's stage categories, in order.
	Categories(ctx context.Context, tx pgx.Tx) ([]string, error)
	// Members are the company's active users.
	Members(ctx context.Context, tx pgx.Tx) ([]Member, error)
}

// ForecastSources read, in the caller's transaction (as the user: fees and
// salary budgets they may not see are left out by the database), what the
// forecast needs.
type ForecastSources interface {
	AtStages(ctx context.Context, tx pgx.Tx, stages []string) ([]OpenApplication, error)
	ToInvoice(ctx context.Context, tx pgx.Tx) ([]Uninvoiced, error)
	// WithPlacement reports which of some applications have a placement,
	// recorded here or in JobAdder.
	WithPlacement(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]bool, error)
	Jobs(ctx context.Context, tx pgx.Tx, ids []string) (map[string]FeeJob, error)
	Terms(ctx context.Context, tx pgx.Tx, companyID string) (Terms, error)
}

// ScreeningCall is a screening or update call with a candidate, made by a
// user on a day, with the note written with it (nil when none).
type ScreeningCall struct {
	ID, CandidateID string
	Kind            string // KindScreening or KindUpdateCall
	By              string
	Day             time.Time
	LoggedAt        time.Time
	NoteID          *string
}

// CallNote is a call logged as a note: kind screening, reference or call.
type CallNote struct {
	ID, Kind, By           string
	With                   []string // who else joined a client meeting or internal interview (1.155.0): credited too
	At                     time.Time
	SubjectType, SubjectID string // who it was with: a candidate, contact, company or job
}

// CVSent is a candidate's CV sent to a client by a user: an application
// moved to submitted, or a CV attached to an email.
type CVSent struct {
	By, CandidateID string
	At              time.Time
	ApplicationID   string // the candidate on a job, when known ("" when not)
	JobID           string
}

// Done is something a user did at a time (an interview arranged, a
// placement recorded).
type Done struct {
	By            string
	At            time.Time
	ApplicationID string    // the candidate on a job it was for
	When          time.Time // an interview's start; a placement's start day
}

// Member is an active user.
type Member struct{ ID, Name string }

// OpenApplication is an application at a forecast stage, with the category
// its stage falls under ("" when none) and its version (every move raises it).
type OpenApplication struct {
	ID, Stage, Category, JobID, JobTitle, CompanyName, CandidateID, CandidateName string
	Version                                                                       int
}

// Uninvoiced is a placement that stands and is not yet invoiced.
type Uninvoiced struct {
	ApplicationID          string
	RecruiterID            *string
	StartDate              time.Time
	FeeAmount, FeeCurrency *string   // nil when not recorded (or hidden)
	FeeSetAt               time.Time // when its fee was last set: the placement recorded, or its money changed since
}

// FeeJob is what the forecast needs of a job: its client, owner and salary
// budget (nil when none, or hidden).
type FeeJob struct {
	CompanyID string
	OwnerID   *string
	Budget    *Budget
}

// Module is the reports module.
type Module struct {
	HTTP *HTTP
}

// New wires the module. Days start and end in timeZone (the company's).
func New(pool *pgxpool.Pool, deps Deps, timeZone *time.Location) *Module {
	return &Module{HTTP: &HTTP{svc: &Service{pool: pool, deps: deps, loc: timeZone}}}
}
