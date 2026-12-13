package app

import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

// LearnCallOutcomes queues a gather of the calls saved with an outcome now,
// at every company (hp call-outcomes learn): the AI worker then learns the
// outcome model from them, once there are enough. It returns the job's id.
func LearnCallOutcomes(ctx context.Context, admin *pgxpool.Pool) (string, error) {
	return notes.New(admin, nil, nil).LearnOutcomesNow(ctx, "")
}

// CallOutcomeStatus is how the server's outcome model stands (counts only).
func CallOutcomeStatus(ctx context.Context, admin *pgxpool.Pool) (notes.OutcomeStatus, error) {
	return notes.New(admin, nil, nil).OutcomeModelStatus(ctx)
}
