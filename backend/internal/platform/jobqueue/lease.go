package jobqueue

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// KeepLease keeps a long job's claim (an outside handler that runs for
// hours, such as a whole JobAdder import): its lease is extended every
// third of the lease (job_extend) until stop is called. The context it
// returns ends when the claim is lost (another worker took the job after
// this one stalled), so the work stops instead of running twice. A failed
// extension is tried again at the next tick.
func KeepLease(ctx context.Context, pool *pgxpool.Pool, job Job) (context.Context, func()) {
	ctx, cancel := context.WithCancelCause(ctx)
	if job.Worker == "" || job.Lease <= 0 {
		return ctx, func() { cancel(nil) }
	}
	done := make(chan struct{})
	go func() {
		tick := time.NewTicker(job.Lease / 3)
		defer tick.Stop()
		for {
			select {
			case <-done:
				return
			case <-ctx.Done():
				return
			case <-tick.C:
				var kept bool
				err := pool.QueryRow(ctx, `SELECT job_extend($1, $2, $3)`, job.ID, job.Worker, int(job.Lease.Seconds())).Scan(&kept)
				if err == nil && !kept {
					cancel(errLeaseLost)
					return
				}
			}
		}
	}()
	return ctx, func() {
		close(done)
		cancel(nil)
	}
}

// release gives back at once what an earlier process of this slot's name
// still holds (killed, and its container started again: the same host and
// process id), so the words of a call it was passing on wait seconds, not
// the rest of a lease. Only for a slot that holds nothing; false when the
// database did not answer.
func (w *Worker) release(ctx context.Context) bool {
	var n int
	if err := w.Pool.QueryRow(ctx, `SELECT job_release_worker($1, $2)`, w.Queue, w.ID).Scan(&n); err != nil {
		if ctx.Err() == nil {
			w.Logger.Warn("could not give back what a stopped worker held: it is taken again after its lease", "worker_id", w.ID, "error", err)
		}
		return false
	}
	if n > 0 {
		w.Logger.Info("jobs a stopped worker held are taken again now", "worker_id", w.ID, "jobs", n)
	}
	return true
}
