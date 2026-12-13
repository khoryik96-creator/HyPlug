package interviews

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/interviews/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// OnApplicationsSince returns some applications' interviews from a moment on
// (those to come too), the latest first (at most limit), each with the
// feedback the user may see, in the caller's transaction: what the
// assistant's Catch me up reads (1.189.0).
func (m *Module) OnApplicationsSince(ctx context.Context, tx pgx.Tx, p authz.Principal, applicationIDs []string, since time.Time, limit int32) ([]View, error) {
	if len(applicationIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).InterviewsOnApplicationsSince(ctx, store.InterviewsOnApplicationsSinceParams{
		ApplicationIds: applicationIDs, Since: since, MaxRows: limit,
	})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return m.service.views(ctx, tx, p, rows)
}
