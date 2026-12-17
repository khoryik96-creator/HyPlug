package pipeline

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
)

// JobReach is how far a job's candidates got, ever: the candidates added,
// how many reached CV sent, interview, offer and placed (one added straight
// at a later stage passed the earlier ones), and the job's first placement.
type JobReach struct {
	JobID                                          string
	Added, Submitted, Interviewed, Offered, Placed int
	FirstPlaced                                    *time.Time // nil: never placed
}

// ReachOf returns how far the candidates of some jobs got (a job without
// candidates is left out), in the caller's transaction (Bola's client
// history).
func (m *Module) ReachOf(ctx context.Context, tx pgx.Tx, jobIDs []string) ([]JobReach, error) {
	if len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).JobReach(ctx, jobIDs)
	if err != nil {
		return nil, err
	}
	out := make([]JobReach, len(rows))
	for i, r := range rows {
		out[i] = JobReach{JobID: r.JobOrderID, Added: int(r.Added), Submitted: int(r.Submitted), Interviewed: int(r.Interviewed),
			Offered: int(r.Offered), Placed: int(r.Placed)}
		if r.Placed > 0 {
			at := r.FirstPlacedAt
			out[i].FirstPlaced = &at
		}
	}
	return out, nil
}

// PlacedOf returns the placements of some jobs and the first of each (a job
// never placed is left out), in the caller's transaction: only the moves to
// placed are read, for every client's line of Bola's client history.
func (m *Module) PlacedOf(ctx context.Context, tx pgx.Tx, jobIDs []string) ([]JobReach, error) {
	if len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).JobPlacements(ctx, jobIDs)
	if err != nil {
		return nil, err
	}
	out := make([]JobReach, len(rows))
	for i, r := range rows {
		at := r.FirstPlacedAt
		out[i] = JobReach{JobID: r.JobOrderID, Placed: int(r.Placed), FirstPlaced: &at}
	}
	return out, nil
}
