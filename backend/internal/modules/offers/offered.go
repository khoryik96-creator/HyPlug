package offers

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/offers/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// OfferedSalary is the salary offered on an application: an accepted offer's
// first, else the latest offer still open. Nil when there is none, or the
// user may not see offered salaries (the database's rule).
func (m *Module) OfferedSalary(ctx context.Context, tx pgx.Tx, applicationID string) (*Salary, error) {
	row, err := store.New(tx).OfferedSalary(ctx, applicationID)
	if database.IsNoRows(err) {
		return nil, nil //nolint:nilnil // none offered (or not visible)
	}
	if err != nil {
		return nil, err
	}
	return &Salary{Amount: row.Amount, Currency: row.Currency, Period: row.Period}, nil
}
