// Package companion is what HyPlug keeps for its LinkedIn companion, the
// browser extension in extension/linkedin-companion (1.187.0):
//
//   - its page locations: where things are on LinkedIn's pages
//     (pagelocations.json, shipped with the server), so a LinkedIn change is
//     fixed by updating the server, with no new companion;
//   - the actions an owner or admin turned off for the agency;
//   - how its reads went (counts only, and on a failure the page's outline:
//     no text), and the server's alert when a read keeps failing.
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
	"context"
	_ "embed"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/companion/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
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
// more often than it worked.
const (
	alertSince   = 24 * time.Hour
	alertAtLeast = 5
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
