package automations

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
)

// ForgetApplications is told, in the transaction taking them off their job,
// which applications go: their runs still to come are skipped, and their
// tasks stay without the link.
func (m *Module) ForgetApplications(ctx context.Context, tx pgx.Tx, ids []string) error {
	q := store.New(tx)
	if err := q.SkipApplicationRuns(ctx, ids); err != nil {
		return err
	}
	return q.ForgetTaskApplications(ctx, ids)
}
