// Package problems is the Problems list (Settings › System › Problems,
// 1.185.0): errors people hit in the app reach the helpers by themselves.
// The web app reports a page that crashed, an error or a promise nothing
// handled, and a LinkedIn companion read that failed; the API records its own
// server errors (500s) through RecordServerError. Each is cleaned (clean.go:
// no emails, phones, amounts, long numbers, query strings or tokens), grouped
// by kind, message without numbers, page and version, and counted; problems
// not seen for 30 days are deleted (Prune, the worker's upkeep).
//
// Layout (the same in every module):
//
//	problems.go     the module's public API: what internal/app and other modules may use
//	domain.go     the rules, as pure functions on plain values (unit tested)
//	clean.go      what is taken out of a problem's texts (unit tested)
//	service.go    use cases: one transaction each, rules + storage + audit
//	http.go       HTTP handlers: contract types <-> service calls; no business rules
//	internal/store  generated SQL (db/queries/problems.sql); private to this module
package problems

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ratelimit"
)

// Module is the problems module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module; version is the version the server runs (buildinfo.Version).
func New(pool *pgxpool.Pool, version func() string) *Module {
	svc := &Service{pool: pool, version: version, limiter: ratelimit.New(time.Now,
		ratelimit.Limit{Window: time.Minute, Max: PerMinute}, ratelimit.Limit{Window: 24 * time.Hour, Max: PerDay})}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// recordFor bounds how long a server error's recording may take (the
// database may be what failed).
const recordFor = 2 * time.Second

// RecordServerError records a request that failed on the server's side
// (500) for whoever made it (nobody signed in: not recorded): method and
// route (the contract's, or the path when none matched), the request's ID
// and the error, cleaned. A failure to record is only logged.
func (m *Module) RecordServerError(ctx context.Context, p authz.Principal, method, route, path, requestID string, err error) {
	if p.TenantID == "" || err == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), recordFor)
	defer cancel()
	s := ServerSighting(method, route, path, requestID, err.Error(), m.service.version())
	if _, rerr := m.service.Record(ctx, p, s, nil); rerr != nil {
		logx.From(ctx).Log(ctx, slog.LevelWarn, "server error not recorded in Problems", "error", rerr)
	}
}

// Prune deletes, in every company, the problems not seen for 30 days; it
// returns how many.
func (m *Module) Prune(ctx context.Context) (int, error) { return m.service.Prune(ctx) }
