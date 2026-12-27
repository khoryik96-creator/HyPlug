// Package savedviews keeps each person's own views of the lists of
// candidates, contacts and companies (1.288.0): a name, and what the list is
// narrowed to (its words, filters and order) as the app writes it. The lists
// themselves never read them: the app opens a view by asking the list for
// what it says.
//
// Layout (the same in every module):
//
//	savedviews.go   the module's public API: what internal/app and other modules may use
//	domain.go       the rules, as pure functions on plain values (unit tested)
//	service.go      use cases: one transaction each, rules + storage + audit
//	http.go         HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/saved_views.sql); private to this module
package savedviews

import "github.com/jackc/pgx/v5/pgxpool"

// Module is the saved_views module.
type Module struct{ HTTP *HTTP }

// New wires the module.
func New(pool *pgxpool.Pool) *Module {
	return &Module{HTTP: &HTTP{svc: &Service{pool: pool}}}
}
