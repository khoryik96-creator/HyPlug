package cvformats

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// remakeAtOnce is how many PDFs a round of the upkeep has made again: each
// takes the AI worker some seconds, and CVs just sent wait behind them.
const remakeAtOnce = 40

// RemakeEditedPDFs has the PDFs of a company's formatted CVs edited in the
// Word-like editor made again where they may leave part of the CV out (made
// before PDFs were compared with their Word file), the newest first, some
// each time. It returns how many. For the worker's hourly upkeep.
func (m *Module) RemakeEditedPDFs(ctx context.Context, tenantID string) (int, error) {
	queued := 0
	err := database.InTx(ctx, m.svc.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		ids, err := store.New(tx).CvsEditedInWord(ctx)
		if err != nil {
			return err
		}
		queued, err = m.svc.deps.Documents.RemakePDFs(ctx, tx, tenantID, ids, remakeAtOnce)
		return err
	})
	return queued, err
}
