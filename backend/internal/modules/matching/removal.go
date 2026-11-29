package matching

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching/internal/store"
)

// ForgetApplications is told, in the transaction taking them off their job,
// which applications go: their fit scores go with them.
func (m *Module) ForgetApplications(ctx context.Context, tx pgx.Tx, ids []string) error {
	return store.New(tx).DeleteApplicationMatches(ctx, ids)
}
