package rates

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/rates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/logx"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/robots"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/safehttp"
)

const maxBody = 1 << 20

// fetch handles exchange_rates.fetch, with no transaction open while Bank
// Negara answers: it stores each currency's rate and queues the next fetch a
// day later. A failed fetch stores nothing (the rates already stored stay)
// and is tried again by the queue; its error names no figure. Running it
// twice (a lease that ran out) stores the same rates and queues one next.
func (s *Service) fetch(ctx context.Context, job jobqueue.Job) error {
	address, err := RatesURL(s.ratesURL)
	if err != nil {
		return err
	}
	client := safehttp.Client(safehttp.Options{AllowPrivate: s.allowPrivate, Timeout: 30 * time.Second, FollowRedirect: true})
	body, err := safehttp.Get(ctx, client, address, robots.UserAgent, "application/vnd.BNM.API.v1+json", maxBody)
	if err != nil {
		var status safehttp.StatusError
		if errors.As(err, &status) {
			return fmt.Errorf("exchange rates from %s: %w", Source, status)
		}
		return fmt.Errorf("exchange rates from %s could not be fetched: %w", Source, err)
	}
	rates, err := ParseBNM(body)
	if err != nil {
		return fmt.Errorf("exchange rates from %s: %w", Source, err)
	}
	return database.InTx(ctx, s.pool, authz.System(job.TenantID), func(tx pgx.Tx) error {
		q := store.New(tx)
		for _, r := range rates {
			if err := q.SaveExchangeRate(ctx, store.SaveExchangeRateParams{
				Currency: r.Currency, Unit: int32(r.Unit), Rate: r.Ringgit, //nolint:gosec // at most 1,000,000 (ParseBNM)
				RateDate: pgtype.Date{Time: r.Date, Valid: true},
			}); err != nil {
				return err
			}
		}
		if _, err := queueNext(ctx, tx, job.TenantID, &job.ID); err != nil {
			return err
		}
		logx.From(ctx).Info("exchange rates stored", "currencies", len(rates), "source", Source)
		return nil
	})
}
