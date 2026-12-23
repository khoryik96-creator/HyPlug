package app

// Bring in all (1.261.0) beyond the jobadder module: the bell tells whoever
// started it that it ended or paused, and the hourly upkeep sees that a run
// under way has its job.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notifications"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
)

func (a notificationSources) JobadderRuns(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]notifications.JobadderRun, error) {
	news, err := a.m.Jobadder.BringAllNewsFor(ctx, tx, userID, since)
	out := make([]notifications.JobadderRun, len(news))
	for i, n := range news {
		out[i] = notifications.JobadderRun{ID: n.ID, Status: n.Status, Made: n.Made, Joined: n.Joined, Refused: n.Refused, Why: n.Why, At: n.At}
	}
	return out, err
}

// keepBringAllGoing queues again each company's Bring in all whose job is
// gone, and says how many.
func keepBringAllGoing(ctx context.Context, d Deps, m *Modules) (int, error) {
	tenants, err := jobqueue.Tenants(ctx, d.Pool)
	if err != nil {
		return 0, err
	}
	n := 0
	for _, id := range tenants {
		queued, err := m.Jobadder.KeepBringAllGoing(ctx, id)
		if err != nil {
			return n, err
		}
		if queued {
			n++
		}
	}
	return n, nil
}
