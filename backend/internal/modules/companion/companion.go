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
//   - fixes the agency's AI suggests from a sample (1.207.0), applied by an
//     owner or admin over the page locations for the agency, until undone.
//
// The companion holds no sign-in: HyPlug's open tab asks with its own.
//
// Layout (the same in every module):
//
//	companion.go    the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	service.go      use cases: one transaction each, rules + storage + audit
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/companion.sql); private to this module
package companion

import (
	"cmp"
	"context"
	_ "embed"
	"slices"
	"time"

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
// update the server.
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
	if err != nil {
		panic(err)
	}
	svc := &Service{pool: pool, file: file}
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

// UseAI wires the agency's AI (suggested fixes, in the AI allowance).
func (m *Module) UseAI(ai AI) { m.service.ai = ai }

// JobHandlers are the companion's jobs on the core queue: a suggested fix's answer.
func (m *Module) JobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCompanionFixSuggested: m.service.fixSuggested}
}

// DeadJobHandlers mark a fix whose suggestion was given up as failed.
func (m *Module) DeadJobHandlers() jobqueue.Handlers {
	return jobqueue.Handlers{api.JobKindCompanionSuggestFix: m.service.fixDead, api.JobKindCompanionFixSuggested: m.service.fixDead}
}
