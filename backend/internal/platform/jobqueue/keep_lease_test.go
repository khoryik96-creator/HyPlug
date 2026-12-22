package jobqueue_test

import (
	"context"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A job that runs longer than its lease (a whole JobAdder import) keeps its
// claim while it works, and stops when another worker takes it.
func TestALongJobKeepsItsLeaseAndStopsWhenItLosesIt(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
	})
	queue := func() string {
		var id string
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, max_attempts)
			VALUES ($1, 'core', 'jobadder.transfer_run', '{"runId":"jxr_1"}', 1) RETURNING id`, tenant.ID).Scan(&id))
		return id
	}
	lease := 1500 * time.Millisecond
	var kept, lost bool
	w := &jobqueue.Worker{Pool: testutil.Current.App, Queue: jobqueue.QueueCore, ID: "long-worker", Tenant: tenant.ID,
		Outside: jobqueue.OutsideHandlers{api.JobKindJobadderTransferRun: func(ctx context.Context, job jobqueue.Job) error {
			ctx, stop := jobqueue.KeepLease(ctx, testutil.Current.App, job)
			defer stop()
			if job.Attempts == 1 && !lost {
				select {
				case <-ctx.Done():
					return ctx.Err()
				case <-time.After(2 * lease): // twice its lease: still ours
				}
				var until time.Time
				require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT locked_until FROM job WHERE id = $1`, job.ID).Scan(&until))
				kept = time.Until(until) > 0
				lost = true
				// Another worker takes it (as after a stall).
				_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE job SET locked_by = 'other-worker' WHERE id = $1`, job.ID)
				require.NoError(t, err)
				select {
				case <-ctx.Done():
					return context.Cause(ctx)
				case <-time.After(2 * lease):
					t.Error("went on after losing its lease")
				}
			}
			return nil
		}},
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)), Lease: lease, Idle: 10 * time.Millisecond}
	id := queue()
	found, err := w.RunOnce(ctx)
	require.NoError(t, err)
	require.True(t, found)
	assert.True(t, kept, "its lease was extended while it worked")
	assert.True(t, lost)
	var lockedBy string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT locked_by FROM job WHERE id = $1`, id).Scan(&lockedBy))
	assert.Equal(t, "other-worker", lockedBy, "left to the worker that took it")
}
