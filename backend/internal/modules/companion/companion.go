// Package companion is what HyPlug keeps for its LinkedIn companion, the
// browser extension in extension/linkedin-companion (1.187.0):
//
//   - its page locations: where things are on LinkedIn's pages
//     (pagelocations.json, shipped with the server), so a LinkedIn change is
//     fixed by updating the server, with no new companion;
//   - the actions an owner or admin turned off for the agency;
//   - how its reads went (counts only, and on a failure the page's private
//     sample: LinkedIn's own words, never a person's), and the server's alert
//     when a read keeps failing;
//   - fixes made from those samples (1.207.0), by the pages alone or the
//     agency's AI, applied by an owner or admin over the page locations for the
//     agency, until undone;
//   - healing (1.264.0): when a read keeps failing HyPlug has a fix made by
//     itself, tries a sure one with the agency's companions and keeps it only
//     when the read works again. A fix is data that can only find elements:
//     never one that chooses what the companion clicks, types in or scrolls.
//
// The companion holds no sign-in: HyPlug's open tab asks with its own.
//
// Layout (the same in every module):
//
//	companion.go    the module's public API: what internal/app and other modules may use
//	domain*.go      the rules, as pure functions on plain values (unit tested):
//	                _places (what each place is), _recipe (find recipes),
//	                _fix (what a fix may change), _heal (when one is asked for,
//	                tried, kept or taken back), _companions (what only an older
//	                one trips over), _sample (what a sample may hold)
//	service.go      use cases: one transaction each, rules + storage + audit;
//	                sample*.go the page samples, fix*.go the fixes, heal*.go and
//	                trial.go healing by itself
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/companion.sql, companion_heal.sql); private to this module
package companion

import (
	"cmp"
	"context"
	_ "embed"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// pageLocationsFile is the page locations the server serves. When LinkedIn
// changes a page: fix the selectors here (the same keys as the companion's
// linkedinfind.js), raise "version" above the companion's own table, and
// update the server. Its places, recipes and reads are the companion's
// linkedinplaces.js: change both together (the companion's
// healshared.test.mjs keeps them equal), and the AI worker's copy
// (ai/src/hiringplug_ai/jobs/companion_pagelocations.json).
//
//go:embed pagelocations.json
var pageLocationsFile []byte

// Module is the companion module.
type Module struct {
	service *Service
	HTTP    *HTTP
	pool    *pgxpool.Pool
}

// New wires the module. It panics when the shipped page locations break a
// rule: a test checks the file, so that never reaches a server.
func New(pool *pgxpool.Pool) *Module {
	file, err := ParsePageLocations(pageLocationsFile)
	if err == nil {
		err = file.Complete()
	}
	if err != nil {
		panic(err)
	}
	svc := &Service{pool: pool, file: file, now: time.Now}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}, pool: pool}
}

// Alert limits: a read is reported once it failed this often in the last day,
// more often than it worked; the email names alertMost of them at most, those
// failing at the most companies first (any signed-in user's companion tells
// HyPlug its counts, so made-up ones never make the email longer).
const (
	alertSince   = 24 * time.Hour
	alertAtLeast = 5
	alertMost    = 10
)

// AlertProblems are the reads that keep failing across every company on the
// server, for the alert email (counts only: no company's data).
func (m *Module) AlertProblems(ctx context.Context) ([]alerts.Problem, error) {
	rows, err := store.New(m.pool).CompanionReadFailures(ctx, store.CompanionReadFailuresParams{
		Since:   pgtype.Interval{Microseconds: alertSince.Microseconds(), Valid: true},
		AtLeast: alertAtLeast,
	})
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(rows, func(a, b store.CompanionReadFailuresRow) int {
		return cmp.Or(cmp.Compare(b.Agencies, a.Agencies), cmp.Compare(b.Failed, a.Failed))
	})
	rows = rows[:min(len(rows), alertMost)]
	out := make([]alerts.Problem, len(rows))
	for i, r := range rows {
		out[i] = alerts.Problem{
			Key: "companion-" + r.Read + "-" + r.CompanionVersion,
			Text: FailingText(Failing{Read: r.Read, CompanionVersion: r.CompanionVersion,
				Worked: int(r.Worked), Failed: int(r.Failed), Agencies: int(r.Agencies)}),
		}
	}
	return out, nil
}

// ForgetOldReads forgets the read counts over 30 days old at every company
// (the worker's upkeep: also a company whose companions no longer report). It
// returns how many rows went.
func (m *Module) ForgetOldReads(ctx context.Context) (int, error) {
	n, err := store.New(m.pool).ForgetOldReadsEverywhere(ctx)
	return int(n), err
}

// HealProblems are the fixes HyPlug made by itself that need someone, across
// every company on the server, for the alert email: one taken back, or a page
// only a developer can follow, in the last day and as long as the read keeps
// going wrong (a problem gone from here is told as solved).
func (m *Module) HealProblems(ctx context.Context) ([]alerts.Problem, error) {
	rows, err := store.New(m.pool).HealOutcomes(ctx, store.HealOutcomesParams{
		Since: pgtype.Interval{Microseconds: alertSince.Microseconds(), Valid: true}, Stopped: ReasonStopped, Companion: ReasonCompanion})
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(rows, func(a, b store.HealOutcomesRow) int { return cmp.Compare(b.Agencies, a.Agencies) })
	rows = rows[:min(len(rows), alertMost)]
	out := make([]alerts.Problem, len(rows))
	for i, r := range rows {
		out[i] = alerts.Problem{Key: "companion-fix-" + r.Outcome + "-" + r.Read, Text: HealedText(r.Read, r.Outcome, int(r.Agencies))}
	}
	return out, nil
}

// HealSweep looks after the fixes of every company with something to heal
// (the worker's hourly upkeep), and returns how many it looked at.
func (m *Module) HealSweep(ctx context.Context) (int, error) { return m.service.HealSweep(ctx) }

// Heal looks after one company's fixes now.
func (m *Module) Heal(ctx context.Context, tenantID string) error {
	return m.service.Heal(ctx, tenantID)
}

// FixEvent is what became of a fix HyPlug made by itself, for the bell.
type FixEvent struct {
	ID, Read, Outcome string // Outcome: FixKept, FixStopped, FixWaits or FixDeveloper
	Note              string // why it waits or stopped, in plain words
	At                time.Time
}

// FixEvents are the newest since then, newest first, in the caller's transaction.
func (m *Module) FixEvents(ctx context.Context, tx pgx.Tx, since time.Time) ([]FixEvent, error) {
	rows, err := store.New(tx).FixEvents(ctx, store.FixEventsParams{Since: since, Stopped: []string{ReasonStopped, ReasonPinned}, Companion: ReasonCompanion})
	if err != nil {
		return nil, err
	}
	out := make([]FixEvent, len(rows))
	for i, r := range rows {
		out[i] = FixEvent{ID: r.ID, Read: ReadText(r.Read), At: r.At}
		switch r.Status {
		case FixApplied:
			out[i].Outcome = FixKept
		case FixRolledBack, FixUndone:
			out[i].Outcome, out[i].Note = FixStopped, orZero(r.Reason)
		case FixReady:
			out[i].Outcome, out[i].Note = FixWaits, orZero(r.Note)
		default:
			out[i].Outcome, out[i].Note = FixDeveloper, orZero(r.Reason)
		}
	}
	return out, nil
}

// UseAI wires the agency's AI (suggested fixes, in the AI allowance).
func (m *Module) UseAI(ai AI) { m.service.ai = ai }

// UseClock replaces the clock (tests: a trial an hour later).
func (m *Module) UseClock(now func() time.Time) { m.service.now = now }

// JobHandlers are the companion's jobs on the core queue: a suggested fix's answer.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCompanionFixSuggested: m.service.fixSuggested}
}

// DeadJobHandlers mark a fix whose suggestion was given up as failed.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCompanionSuggestFix: m.service.fixDead, api.JobKindCompanionFixSuggested: m.service.fixDead}
}
