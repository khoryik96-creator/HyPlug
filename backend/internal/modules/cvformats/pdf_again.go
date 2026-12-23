package cvformats

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// remakeAtOnce is how many PDFs of a company are on their way to be made
// again at a time: a company may hold thousands of formatted CVs, and each
// takes the AI worker some seconds.
const remakeAtOnce = 40

// RemakePDFs has the PDFs of a company's formatted CVs made again where they
// may leave part of the CV out (made before PDFs were compared with their
// Word file), some each time: first those CV Studio no longer has as it made
// them (edited in the Word-like editor), then the others, the newest first.
// It returns how many. For the worker's hourly upkeep.
func (m *Module) RemakePDFs(ctx context.Context, tenantID string) (int, error) {
	queued := 0
	err := database.InTx(ctx, m.svc.pool, authz.System(tenantID), func(tx pgx.Tx) error {
		first, err := store.New(tx).CvsEditedInWord(ctx)
		if err != nil {
			return err
		}
		queued, err = m.svc.deps.Documents.RemakePDFs(ctx, tx, tenantID, first, remakeAtOnce)
		return err
	})
	return queued, err
}
