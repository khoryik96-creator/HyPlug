// Package notes keeps notes on candidates, jobs, companies and contacts
// (screening, interview, call or general), and serves each record's activity:
// what changed, who changed it and when, read from the audit log. Notes marked
// sensitive (e.g. salary talks) are invisible without notes.sensitive:read,
// enforced by the database too.
//
// Layout (the same in every module):
//
//	notes.go        the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	service.go      use cases: one transaction each, rules + storage + audit
//	summary.go      a full call's summary by the AI (domain_summary.go: what it reads and what is kept)
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/notes.sql); private to this module
package notes

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Exists reports whether a record exists in tx's tenant.
type Exists func(ctx context.Context, tx pgx.Tx, id string) (bool, error)

// Subjects maps a subject type (candidate, job, company, contact) to the
// owning module's check, passed in by internal/app.
type Subjects map[string]Exists

// Touch notes that someone did something with a record (contacts and
// companies keep when they were last touched: 00206).
type Touch func(ctx context.Context, tx pgx.Tx, id string) error

// TouchWith tells the module which subject types to mark as touched when a
// note is written on them (by subject type: company, contact).
func (m *Module) TouchWith(t map[string]Touch) { m.service.touch = t }

// Deleted is told of a note deleted, in its transaction (a screening call
// whose note it was goes too: the candidates module, 1.127.0).
type Deleted func(ctx context.Context, tx pgx.Tx, noteID string) error

// WhenDeleted adds what is told of each note deleted.
func (m *Module) WhenDeleted(f Deleted) { m.service.deleted = append(m.service.deleted, f) }

// Reminder is a note's reminder for its author on a day (/date in it).
type Reminder struct {
	UserID, Title          string
	DueOn                  time.Time
	NoteID                 string
	SubjectType, SubjectID string
}

// Remind keeps a note's reminder (as a task: the automations module), in
// the note's transaction.
type Remind func(ctx context.Context, tx pgx.Tx, r Reminder) error

// RemindWith tells the module how a note's reminders are kept.
func (m *Module) RemindWith(f Remind) { m.service.remind = f }

// Reminded is the days a note reminds of already (anyone's, done or not),
// in the caller's transaction.
type Reminded func(ctx context.Context, tx pgx.Tx, noteID string) ([]time.Time, error)

// RemindedWith tells the module where a note's reminders are read back: an
// edit with /date adds only the days it does not remind of yet (1.184.1).
func (m *Module) RemindedWith(f Reminded) { m.service.reminded = f }

// Retitle gives a note's reminders not done yet a new title (its words were
// edited), in the edit's transaction.
type Retitle func(ctx context.Context, tx pgx.Tx, noteID, title string) error

// RetitleWith tells the module how an edited note's reminders are retitled.
func (m *Module) RetitleWith(f Retitle) { m.service.retitle = f }

// Users is what this module needs from the identity module: names, and for
// tagging teammates with @, the company's active users and each as the app
// acts for them (false when they are not an active user).
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
	Teammates(ctx context.Context, tx pgx.Tx) ([]Teammate, error)
	PrincipalFor(ctx context.Context, tx pgx.Tx, userID string) (authz.Principal, bool, error)
}

// Module is the notes module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module.
func New(pool *pgxpool.Pool, subjects Subjects, users Users) *Module {
	svc := &Service{pool: pool, subjects: subjects, users: users, suggestions: suggestionLimiter(time.Now)}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// AddNote writes a note for p in the caller's transaction (e.g. a screening
// call's), with the same rules as one written on its own, how the call ended
// (outcome, "" for none) and the days its writer is reminded of it among
// them; it returns its id.
func (m *Module) AddNote(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, kind, body string, sensitive bool,
	outcome string, reminders []time.Time) (string, error) {
	n, err := m.service.createIn(ctx, tx, p, Draft{SubjectType: subjectType, SubjectID: subjectID, Kind: kind, Body: body, Sensitive: sensitive,
		Outcome: outcome, Reminders: reminders})
	return n.ID, err
}

// CallForSummary is a whole call's text for its summary, for AddCall: to be
// made before the caller's transaction (callForSummary says why).
func (m *Module) CallForSummary(transcript string) string {
	return m.service.callForSummary(transcript)
}

// AddCall keeps a whole call as recorded (body: its transcript, under the
// line saying who made it) as its own sensitive note for p in the caller's
// transaction, and asks for its summary from forSummary (CallForSummary of
// the transcript; "" is made here). It returns the note's id.
func (m *Module) AddCall(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, body, forSummary string) (string, error) {
	n, err := m.service.createIn(ctx, tx, p, Draft{SubjectType: subjectType, SubjectID: subjectID, Kind: KindTranscript, Body: body, forSummary: forSummary})
	return n.ID, err
}

// SavedUnder reports whether the caller has a call kept as a note under a
// save key (save_once.go), in the caller's transaction.
func (m *Module) SavedUnder(ctx context.Context, tx pgx.Tx, saveKey string) (bool, error) {
	_, err := store.New(tx).NoteSavedUnder(ctx, saveKey)
	if database.IsNoRows(err) {
		return false, nil
	}
	return err == nil, err
}

// ImportNote writes a note copied from elsewhere (from: "jobadder", Bring
// into HyPlug) as a plain note by p (whoever brought it in, also when an
// import working as the system writes it) in the caller's transaction: history,
// not new work, so it keeps the date it was written there (writtenAt; now
// when nil, never later), is marked as imported, and is never counted as
// p's activity (reports, Catch me up) nor touches its record. No one is
// tagged or reminded. It returns its id.
func (m *Module) ImportNote(ctx context.Context, tx pgx.Tx, p authz.Principal, subjectType, subjectID, body, from string,
	writtenAt *time.Time) (string, error) {
	n, err := m.service.createIn(ctx, tx, p, Draft{SubjectType: subjectType, SubjectID: subjectID, Kind: "general", Body: body,
		ImportedFrom: from, WrittenAt: writtenAt})
	return n.ID, err
}

// LearnFrom tells the module which records' calls the outcome model may
// learn from (1.195.0): not in the Bin, no candidate who withdrew consent.
func (m *Module) LearnFrom(f Learnable) { m.service.learnable = f }

// SummarizeWith tells the module the company's AI, which summarises full
// calls (1.203.0); without it, none is summarised.
func (m *Module) SummarizeWith(ai AI) { m.service.ai = ai }

// JobHandlers are the module's jobs on the core queue: an outcome
// suggested, the outcome model learned (1.195.0), and a full call's
// summary written (1.203.0).
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCallOutcomeSuggested: m.service.saveSuggested, api.JobKindCallOutcomeTrained: m.service.saveTrained,
		api.JobKindCallSummaryWritten: m.service.saveSummary}
}

// OutsideJobHandlers gather the calls with an outcome from every company,
// each in its own transaction (none is held open across them).
func (m *Module) OutsideJobHandlers() jobqueue.OutsideHandlers {
	return jobqueue.OutsideHandlers{api.JobKindCallOutcomeGather: m.service.gather}
}

// DeadJobHandlers say there is nothing to suggest when the meaning model
// gave up on a suggestion, and that a full call's summary failed when the AI
// worker gave up on it, or its answer could not be kept.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCallOutcomeSuggest: m.service.suggestDead, api.JobKindCallSummaryWrite: m.service.summaryDead,
		api.JobKindCallSummaryWritten: m.service.summaryDead}
}

// ScheduleOutcomeGather queues the server's next weekly gather of calls with
// an outcome, in the first company's queue, unless one is already waiting
// (called by the worker's upkeep).
func (m *Module) ScheduleOutcomeGather(ctx context.Context) (bool, error) {
	tenant, err := m.service.firstTenant(ctx)
	if err != nil || tenant == "" {
		return false, err
	}
	queued := false
	err = database.InTx(ctx, m.service.pool, authz.System(tenant), func(tx pgx.Tx) error {
		queued, err = queueGather(ctx, tx, tenant, nil)
		return err
	})
	return queued, err
}

// ForgetOldSuggestions deletes the outcome suggestions over an hour old at
// every company (called by the worker's upkeep): asking for one deletes the
// company's old ones, and this does it where no one asked again.
func (m *Module) ForgetOldSuggestions(ctx context.Context) error {
	tenants, err := store.New(m.service.pool).OutcomeTenants(ctx)
	for _, tenant := range tenants {
		if err != nil {
			break
		}
		err = database.InTx(ctx, m.service.pool, authz.System(tenant), func(tx pgx.Tx) error {
			return store.New(tx).DeleteOldOutcomeSuggestions(ctx)
		})
	}
	return err
}

// LearnOutcomesNow queues a gather of calls with an outcome now (hp
// call-outcomes learn), in tenantID's queue ("" for the first company's),
// whether or not the weekly one is waiting; it returns its job's id.
func (m *Module) LearnOutcomesNow(ctx context.Context, tenantID string) (string, error) {
	if tenantID == "" {
		var err error
		if tenantID, err = m.service.firstTenant(ctx); err != nil || tenantID == "" {
			return "", err
		}
	}
	var id string
	err := database.InTx(ctx, m.service.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		var err error
		id, err = jobqueue.Enqueue(ctx, tx, tenantID, api.JobKindCallOutcomeGather, api.CallOutcomeGatherJob{RunAt: time.Now().UTC().Truncate(time.Second)})
		return err
	})
	return id, err
}

// OutcomeStatus is the outcome model as hp call-outcomes shows it: counts
// and numbers only.
type OutcomeStatus struct {
	Examples, Learned, HeldOut int
	Accuracy, Baseline         *float32
	Labels                     []string
	Active                     bool
	GatheredAt, TrainedAt      *time.Time
}

// OutcomeModelStatus reads the server's outcome model (zero before the
// first gather).
func (m *Module) OutcomeModelStatus(ctx context.Context) (OutcomeStatus, error) {
	row, err := store.New(m.service.pool).OutcomeModel(ctx)
	if database.IsNoRows(err) {
		return OutcomeStatus{}, nil
	}
	if err != nil {
		return OutcomeStatus{}, err
	}
	return OutcomeStatus{Examples: int(row.Examples), Learned: int(row.Learned), HeldOut: int(row.HeldOut), Accuracy: row.Accuracy,
		Baseline: row.Baseline, Labels: row.Labels, Active: row.Active, GatheredAt: &row.GatheredAt, TrainedAt: row.TrainedAt}, nil
}
