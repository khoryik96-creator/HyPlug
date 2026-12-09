// Package rates keeps the day's exchange rates to the ringgit, from Bank
// Negara Malaysia's open API, so a salary in another currency can be shown
// as about how much it is in RM. The rates are the same for every company:
// one table for the whole server (exchange_rate, no tenant_id), which
// companies only read. The browser converts a salary with them; no salary
// is sent to the server for converting, and none is logged.
//
// The Go worker fetches them once a day (exchange_rates.fetch, one for the
// whole server, run in the first company's queue): each fetch queues the
// next a day later, and the worker's hourly upkeep queues one when none is
// waiting (at start, when none is stored, or after one failed for good).
// Fetches go through platform/safehttp. A failed fetch keeps the rates
// already stored.
//
// Layout (the same in every module):
//
//	rates.go    the module's public API: what internal/app may use
//	domain.go   reading Bank Negara's answer (unit tested)
//	service.go  use cases: one transaction each
//	jobs.go     exchange_rates.fetch: fetching and storing the rates
//	http.go     HTTP handlers: contract types <-> service calls
//	internal/store generated SQL (db/queries/rates.sql); private to this module
package rates

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Module is the rates module.
type Module struct {
	service *Service
	HTTP    *HTTP
}

// New wires the module. ratesURL is Bank Negara Malaysia's exchange rates
// (HP_FX_RATES_URL); allowPrivate lets it be on a private network (tests).
func New(pool *pgxpool.Pool, ratesURL string, allowPrivate bool) *Module {
	svc := &Service{pool: pool, ratesURL: ratesURL, allowPrivate: allowPrivate}
	return &Module{service: svc, HTTP: &HTTP{svc: svc}}
}

// OutsideJobHandlers fetch the rates with no transaction open (the fetch
// waits on another server).
func (m *Module) OutsideJobHandlers() jobqueue.OutsideHandlers {
	return jobqueue.OutsideHandlers{api.JobKindExchangeRatesFetch: m.service.fetch}
}

// Schedule queues the server's next fetch, in the first company's queue,
// unless one is already waiting: now when no rates are stored or they are
// a day old, else a day after the last. Called by the worker's upkeep.
func (m *Module) Schedule(ctx context.Context) (bool, error) {
	tenantID, err := m.service.fetchTenant(ctx)
	if err != nil || tenantID == "" {
		return false, err
	}
	return m.service.schedule(ctx, tenantID)
}

// ScheduleIn is Schedule in a given company's queue (tests, whose workers
// run only their own companies' jobs).
func (m *Module) ScheduleIn(ctx context.Context, tenantID string) (bool, error) {
	return m.service.schedule(ctx, tenantID)
}
