package rates

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/rates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

// Service holds the rates use cases.
type Service struct {
	pool         *pgxpool.Pool
	ratesURL     string
	allowPrivate bool
}

// List returns the stored rates, by currency.
func (s *Service) List(ctx context.Context, p authz.Principal) ([]Stored, error) {
	var out []Stored
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).ListExchangeRates(ctx)
		if err != nil {
			return err
		}
		out = make([]Stored, len(rows))
		for i, r := range rows {
			out[i] = Stored{Rate: Rate{Currency: r.Currency, Unit: int(r.Unit), Ringgit: trimDecimal(r.Rate), Date: r.RateDate.Time}, FetchedAt: r.FetchedAt}
		}
		return nil
	})
	return out, err
}

// fetchTenant is the company whose queue runs the server's fetch ("" when
// there is none yet). Only its id is read, as no one is signed in.
func (s *Service) fetchTenant(ctx context.Context) (string, error) {
	id, err := store.New(s.pool).FetchTenant(ctx)
	if database.IsNoRows(err) {
		return "", nil
	}
	return id, err
}

// schedule queues a fetch in tenantID's queue when none is waiting.
func (s *Service) schedule(ctx context.Context, tenantID string) (bool, error) {
	queued := false
	err := database.InTx(ctx, s.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		var err error
		queued, err = queueNext(ctx, tx, tenantID, nil)
		return err
	})
	return queued, err
}

// queueNext queues the next fetch when it is due (none waiting other than
// running, the job asking).
func queueNext(ctx context.Context, tx pgx.Tx, tenantID string, running *string) (bool, error) {
	due, err := store.New(tx).FetchDue(ctx, running)
	if database.IsNoRows(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	_, err = jobqueue.EnqueueAt(ctx, tx, tenantID, api.JobKindExchangeRatesFetch, api.ExchangeRatesFetchJob{RunAt: due.UTC().Truncate(time.Second)}, due)
	return err == nil, err
}
