package jobqueue

import (
	"context"
	"fmt"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// OthersWait reports whether a job of queue ranked before rank has been
// ready to run for at least waited with no slot free to take it, whatever
// company's it is: a long job of the lowest rank ends its turn then (Later).
// It asks several times a second, so an index has to answer: attempts >= 0,
// always so, is what the index of waiting jobs (1.260.3) is made to ask for.
func OthersWait(ctx context.Context, db Querier, queue string, rank int, waited time.Duration) (bool, error) {
	var wait bool
	err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM job WHERE queue = $1 AND status = 'pending' AND attempts >= 0 AND priority < $2
		AND run_after < now() - make_interval(secs => $3))`, queue, rank, waited.Seconds()).Scan(&wait)
	if err != nil {
		return false, fmt.Errorf("jobqueue: who waits: %w", err)
	}
	return wait, nil
}

// UnderWay reports whether a company has a job of kind waiting or running.
func UnderWay(ctx context.Context, db Querier, tenantID string, kind api.JobKind) (bool, error) {
	var on bool
	err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM job WHERE tenant_id = $1 AND kind = $2 AND status IN ('pending', 'running'))`,
		tenantID, string(kind)).Scan(&on)
	if err != nil {
		return false, fmt.Errorf("jobqueue: %s under way: %w", kind, err)
	}
	return on, nil
}
