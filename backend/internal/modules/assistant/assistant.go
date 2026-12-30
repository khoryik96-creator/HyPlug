// Package assistant is the AI sidebar: questions about a candidate, a job or
// a candidate for a job, answered in the background by the AI provider the
// deployment chose (through the Python AI worker).
//
// What the AI sees is gathered here from what the asking user may see, with
// contact details and names taken out, and never salary. Answers are shown
// only to the person who asked. Each company has one monthly AI limit,
// shared by every AI feature (aiusage), where each answer's tokens are recorded.
//
// Layout (the same in every module):
//
//	assistant.go  the module's public API and what it needs from other modules
//	domain.go     what the AI may see, and the rules for a question (unit tested)
//	catchup*.go   Catch me up: a record's recent history, for the AI or as data
//	service.go    use cases: one transaction each
//	http.go       HTTP handlers: contract types <-> service calls
//	internal/store generated SQL (db/queries/assistant.sql); private to this module
package assistant

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Deps is what the module needs from other modules, each in the caller's
// transaction and as the given user may see it. Each returns a NotFound
// error for a record that does not exist.
type Deps struct {
	Candidates interface {
		ForAssistant(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Candidate, error)
	}
	// CVs returns the text of the candidate's newest CV ("" if none).
	CVs interface {
		LatestCVText(ctx context.Context, tx pgx.Tx, candidateID string) (string, error)
	}
	Jobs interface {
		ForAssistant(ctx context.Context, tx pgx.Tx, p authz.Principal, id string) (Job, error)
	}
	Applications interface {
		ForAssistant(ctx context.Context, tx pgx.Tx, id string) (Application, error)
	}
	// Market describes who in the company's database does a job's kind of
	// work (counts only: no names, contact details or pay), for market
	// insights. Nil: not given.
	Market interface {
		PoolText(ctx context.Context, tx pgx.Tx, p authz.Principal, jobID string) (string, error)
	}
	// History is a candidate's or a job's history since a moment that is
	// not sensitive, as the user may see it, in the caller's transaction:
	// what Catch me up reads (notes, pipeline, interviews, shortlists and
	// automations). Bola's contact section uses it too (1.241.0): dates,
	// kinds and outcomes only, for one candidate asked about. Nil: none.
	History interface {
		CatchUp(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID string, since time.Time) (History, error)
	}
	// Desk is the recruiter's own work that Bola reads (1.215.0): their
	// Today list, open jobs, the candidates on them and their clients, as
	// they may see it; Names are the names of candidates and of clients'
	// contacts as they may see them (one they may not see is left out), and
	// Ways how to reach them, for the reader only (1.301.0). Called are those
	// whose whole name is one of names (case, accents and spaces aside), with
	// it, at most a few dozen of each; Written is one of them for each name,
	// however many names there are (1.306.1). Nil: Bola reads nothing.
	Desk interface {
		Desk(ctx context.Context, tx pgx.Tx, p authz.Principal) (Desk, error)
		Names(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
		Ways(ctx context.Context, tx pgx.Tx, ids []string) (map[string]Ways, error)
		Called(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error)
		Written(ctx context.Context, tx pgx.Tx, names []string) (map[string]string, error)
	}
	// Namer finds the names that hold any of the words of a lesson (1.244.0):
	// candidates' and contacts' first, last or whole names and companies'
	// names, among those the giver may see, each with its permission, at most
	// max of each. Nil: a lesson is cleaned with the desk's names only.
	Namer interface {
		NamesWithWords(ctx context.Context, tx pgx.Tx, p authz.Principal, words []string, max int) (people, companies []string, err error)
	}
	// Clients is what the agency did for each client (1.216.0): every job
	// of any status by client with its placements, and how far the
	// candidates got on the jobs of the clients the question names
	// (NamedClients), counts only, as the user may see it. Nil: Bola reads
	// none.
	Clients interface {
		Clients(ctx context.Context, tx pgx.Tx, p authz.Principal, question string) (ClientHistory, error)
	}
	// Reader reads the candidates a chat question is about (1.220.0): those
	// it names by label or whole name and the one open on the recruiter's
	// screen (at most ReadPeople), and those the chat remembers it points at
	// (ReadAsk.Referred, 1.241.0), as the user may see them, with the open
	// job it names. Nil: Bola reads none.
	Reader interface {
		Read(ctx context.Context, tx pgx.Tx, p authz.Principal, ask ReadAsk) (Read, error)
	}
	// JobsFor reads the jobs to match a candidate read against (1.225.0):
	// the jobs they are on, and up to JobsToMatch open or on-hold jobs (the
	// ones the hourly check noted them for, then the recruiter's own), as
	// the user may see them, never their salary. Nil: Bola matches none.
	JobsFor interface {
		JobsFor(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (JobsFor, error)
	}
	// PitchTo reads whom a candidate can be pitched to (1.283.0): the
	// companies with an open ad they fit, clients first, and those they were
	// pitched to lately, as the user may see them; Off says in words why not
	// (they may not pitch, consent withdrawn). Nil: Bola says none.
	PitchTo interface {
		PitchTo(ctx context.Context, tx pgx.Tx, p authz.Principal, candidateID string) (PitchTo, error)
	}
	// Clientele finds the client a chat question asks the terms or benefits
	// of (1.299.0). Nil: such a question goes to the AI like any other.
	Clientele Clientele
	// Screen reads the job, company or contact whose page is open (1.224.0),
	// as the user may see it (nil: none to read, removed, or one they may
	// not see). Nil: Bola reads none.
	Screen interface {
		Screen(ctx context.Context, tx pgx.Tx, p authz.Principal, s Screen) (*OnScreen, error)
	}
	// Finder finds candidates for the open job a question names (1.217.0):
	// its possible candidates as its page shows them, as the user may see
	// them (Found.Asked false: the question asks no such thing). Nil: Bola
	// finds none.
	Finder interface {
		// onScreen is the job open on the recruiter's screen ("": none), for "find candidates for this job" (1.224.0).
		Find(ctx context.Context, tx pgx.Tx, p authz.Principal, question, onScreen string) (Found, error)
	}
	// Door reads HyPlug through its own API as whoever asks Bola (1.301.0),
	// for what a question needs that is not among what goes with every one:
	// nobody is told more than the pages would show them. Askers says who
	// that is, with today's role (ok false: they may no longer sign in).
	// Nil: Bola looks nothing up.
	Door   Door
	Askers interface {
		PrincipalFor(ctx context.Context, tx pgx.Tx, userID string) (p authz.Principal, ok bool, err error)
	}
	// Reminders puts the placeholder of a reminder set from offer on the
	// recruiter's calendar (1.253.13), in the caller's transaction, once:
	// asked again while it is there it makes none (made false). noteID is
	// the note that reminds of it ("": none), which it goes with.
	Reminders interface {
		PutOnCalendar(ctx context.Context, tx pgx.Tx, p authz.Principal, offer, noteID string, event api.CalendarEventInput) (made bool, err error)
	}
	// Zone is the company's time zone, for the days Catch me up gives
	// (nil: UTC).
	Zone *time.Location
	// AI is the AI provider the company uses (aiproviders).
	AI interface {
		Access(ctx context.Context, tx pgx.Tx) (*api.AiAccess, bool, error)
	}
	// Agency names the company the sender works for, for emails the AI
	// writes (identity). Nil: none.
	Agency interface {
		TenantName(ctx context.Context, tx pgx.Tx, tenantID string) (string, error)
	}
	// Usage is the company's AI use and its one monthly limit, shared by
	// every AI feature (aiusage), in the caller's transaction.
	Usage interface {
		// Remaining is this month's allowance left in tokens, work in
		// progress held (0 or less: used up).
		Remaining(ctx context.Context, tx pgx.Tx, tenantID, feature string) (int64, error)
		// ThisMonth is what the company used of this month's limit.
		ThisMonth(ctx context.Context, tx pgx.Tx, tenantID string) (MonthUse, error)
		// RecordAI records one AI run's tokens (feature, the record it was
		// for, which run of it, who asked).
		RecordAI(ctx context.Context, tx pgx.Tx, tenantID, feature, sourceID, runKey string, userID *string, input, output int64) error
	}
}

// MonthUse is what a company used of this month's AI limit.
type MonthUse struct {
	UsedTokens  int64
	LimitTokens int64 // 0 when the limit is an amount of money
	UsedPercent int64
}

// Module is the assistant module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, deps Deps) *Module {
	svc := &Service{pool: pool, deps: deps}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// Forget deletes what the AI said about records deleted for good (subjectType
// candidate, application or job), in the caller's transaction. The tokens
// they took stay counted (aiusage's ledger).
func (m *Module) Forget(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	return store.New(tx).ForgetAnswers(ctx, store.ForgetAnswersParams{SubjectType: subjectType, Ids: ids})
}

// JobHandlers returns the handlers for the module's jobs on the core queue.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindAssistantAnswered: m.service.answered, api.JobKindAssistantAnswerPart: m.service.answerPart, api.JobKindAssistantEmailed: m.service.emailed,
		api.JobKindAssistantChatExpire: m.service.chatExpired}
}

// OutsideJobHandlers returns the handlers that run with no transaction open:
// looking things up asks HyPlug's own API, which opens its own.
func (m *Module) OutsideJobHandlers() jobqueue.OutsideHandlers {
	return jobqueue.OutsideHandlers{api.JobKindAssistantLookUp: m.service.lookUp}
}

// DeadJobHandlers say so under a question whose look-up was given up.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindAssistantLookUp: m.service.lookUpDead}
}

// Insight is an answer for other modules (a job's market map).
type Insight struct {
	ID, Status  string
	Text, Model *string
	AskedAt     time.Time
}

// LatestMarketMap returns the user's newest market insights for a job (ok
// is false when they have asked for none), in the caller's transaction.
func (m *Module) LatestMarketMap(ctx context.Context, tx pgx.Tx, jobID string) (in Insight, ok bool, err error) {
	rows, err := store.New(tx).ListAnswers(ctx, store.ListAnswersParams{SubjectType: "job", SubjectID: jobID})
	if err != nil {
		return Insight{}, false, err
	}
	for _, r := range rows {
		if r.Kind == "market_map" {
			return Insight{ID: r.ID, Status: r.Status, Text: r.Answer, Model: r.Model, AskedAt: r.CreatedAt}, true, nil
		}
	}
	return Insight{}, false, nil
}
