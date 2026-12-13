package today

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/today/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Service holds the today use cases.
type Service struct {
	pool *pgxpool.Pool
}

// Create adds a record.
func (s *Service) Create(ctx context.Context, p authz.Principal, name string) (TodayMark, error) {
	name, errs := NormalizeName(name)
	if err := errs.Err(); err != nil {
		return TodayMark{}, err
	}
	var out TodayMark
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).InsertTodayMark(ctx, name)
		if err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "today_mark.created", EntityType: "today_mark", EntityID: row.ID}); err != nil {
			return err
		}
		out = fromRow(row)
		return nil
	})
	return out, err
}

// List returns the newest records.
func (s *Service) List(ctx context.Context, p authz.Principal) ([]TodayMark, error) {
	var out []TodayMark
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).ListToday(ctx)
		if err != nil {
			return err
		}
		out = make([]TodayMark, len(rows))
		for i, r := range rows {
			out[i] = fromRow(r)
		}
		return nil
	})
	return out, err
}

func fromRow(r store.TodayMark) TodayMark {
	return TodayMark{ID: r.ID, Name: r.Name, CreatedAt: r.CreatedAt}
}
