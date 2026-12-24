package jobqueue_test

import (
	"context"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// stoppedDuring runs a new job on a worker that is told to stop while the
// job's handler runs (build is given stop, for the handler to call). It
// returns the job, its company and whether it may run again now.
func stoppedDuring(t *testing.T, build func(stop func()) *jobqueue.Worker) (id, tenantID string, due bool) {
	t.Helper()
	tenantID = testutil.Current.NewTenant(t).ID
	id, err := enqueue(t, tenantID, validPayload())
	require.NoError(t, err)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	w := build(stop)
	w.Tenant = tenantID
	found, err := w.RunOnce(ctx)
	require.NoError(t, err)
	require.True(t, found)
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT run_after <= now() FROM job WHERE id = $1`, id).Scan(&due))
	return id, tenantID, due
}

// A job cut short because its worker stops (a server update) waits again as
// it was, for the worker that comes next: at once, no try counted, nothing
// kept of what its handler did.
func TestAJobCutShortByTheStopIsNextForTheNextWorker(t *testing.T) {
	id, tenantID, due := stoppedDuring(t, func(stop func()) *jobqueue.Worker {
		return worker(func(ctx context.Context, tx pgx.Tx, job jobqueue.Job) error {
			if _, err := tx.Exec(ctx, `UPDATE job SET last_error = 'written by the handler' WHERE id = $1`, job.ID); err != nil {
				return err
			}
			stop()
			return tx.QueryRow(ctx, `SELECT 1`).Scan(new(int))
		})
	})
	assert.Equal(t, jobState{Status: "pending"}, state(t, id))
	assert.True(t, due, "not ten seconds later")

	next := worker(func(context.Context, pgx.Tx, jobqueue.Job) error { return nil })
	next.Tenant = tenantID
	found, err := next.RunOnce(context.Background())
	require.NoError(t, err)
	assert.True(t, found)
	assert.Equal(t, jobState{Status: "done", Attempts: 1}, state(t, id))
}

// One whose commit got through as its worker stopped is done, and stays so.
func TestAJobDoneAsTheWorkerStopsStaysDone(t *testing.T) {
	id, _, _ := stoppedDuring(t, func(stop func()) *jobqueue.Worker {
		return worker(func(ctx context.Context, _ pgx.Tx, job jobqueue.Job) error {
			_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job SET status = 'done', locked_by = NULL, locked_until = NULL, finished_at = now() WHERE id = $1`, job.ID)
			require.NoError(t, err)
			stop()
			return ctx.Err()
		})
	})
	assert.Equal(t, jobState{Status: "done", Attempts: 1}, state(t, id))
}

// A job that runs outside a transaction may have done its work (an email
// sent) when the stop cuts it short: it fails as ever, its try counted.
func TestAnOutsideJobCutShortByTheStopFails(t *testing.T) {
	id, _, due := stoppedDuring(t, func(stop func()) *jobqueue.Worker {
		w := worker(nil)
		w.Handlers = jobqueue.Handlers{}
		w.Outside = jobqueue.OutsideHandlers{api.JobKindDocumentTextExtracted: func(ctx context.Context, _ jobqueue.Job) error {
			stop()
			return ctx.Err()
		}}
		return w
	})
	s := state(t, id)
	assert.Equal(t, "pending", s.Status)
	assert.Equal(t, 1, s.Attempts)
	require.NotNil(t, s.LastError)
	assert.Contains(t, *s.LastError, "context canceled")
	assert.False(t, due, "it waits, as after any failure")
}
