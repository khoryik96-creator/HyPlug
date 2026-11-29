package jobqueue_test

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// deadRun puts a finished run of a mailbox's sync in the queue: failed for
// good (why) or done (why "").
func deadRun(t *testing.T, tenantID, mailbox, why string, ago time.Duration) jobqueue.Job {
	t.Helper()
	status := "dead"
	if why == "" {
		status = "done"
	}
	j := jobqueue.Job{TenantID: tenantID, Queue: jobqueue.QueueCore, Kind: api.JobKindEmailOutlookSync,
		Payload: []byte(`{"mailboxId":"` + mailbox + `","userId":"usr_01jbz6w0m0k8q9x2r3s4t5v6w7","generation":"1"}`), LastError: why}
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `INSERT INTO job (tenant_id, queue, kind, payload, status,
		attempts, finished_at, last_error) VALUES ($1, 'core', $2, $3, $4, 5, now() - $5::interval, NULLIF($6, '')) RETURNING id`,
		tenantID, string(j.Kind), string(j.Payload), status, ago.String(), why).Scan(&j.ID))
	return j
}

func continueChain(t *testing.T, dead jobqueue.Job, at time.Time) bool {
	t.Helper()
	var queued bool
	require.NoError(t, database.InTx(context.Background(), testutil.Current.App, authz.System(dead.TenantID), func(tx pgx.Tx) error {
		var err error
		queued, err = jobqueue.ContinueChain(context.Background(), tx, dead, "mailboxId", "mbx_1", at)
		return err
	}))
	return queued
}

func nextRun(t *testing.T, tenantID string) (time.Time, bool) {
	t.Helper()
	var at time.Time
	err := testutil.Current.Admin.QueryRow(context.Background(), `SELECT run_after FROM job WHERE tenant_id = $1 AND status = 'pending'`, tenantID).Scan(&at)
	if database.IsNoRows(err) {
		return at, false
	}
	require.NoError(t, err)
	return at, true
}

// From the review of 1.62.0: a sync whose every run fails (a sign-in that
// no longer works) was queued again for ever, a minute after each death. It
// waits twice as long after each failure in a row, gives up after
// ChainGivesUpAfter, and the server checks say so until it is started again.
func TestARepeatingJobThatKeepsFailingBacksOffThenStops(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job_chain_stopped WHERE tenant_id = $1`, tenant.ID)
	})
	clearPending := func() {
		_, err := testutil.Current.Admin.Exec(ctx, `DELETE FROM job WHERE tenant_id = $1 AND status = 'pending'`, tenant.ID)
		require.NoError(t, err)
	}
	const why = "ProviderError: the sign-in no longer works"
	deadRun(t, tenant.ID, "mbx_1", "", 10*time.Hour) // it worked once

	// The first failure: a minute on, as before.
	in := time.Minute
	last := deadRun(t, tenant.ID, "mbx_1", why, 5*time.Hour)
	require.True(t, continueChain(t, last, time.Now().Add(in)))
	at, ok := nextRun(t, tenant.ID)
	require.True(t, ok)
	assert.WithinDuration(t, time.Now().Add(in), at, 10*time.Second)

	// Each failure in a row doubles the wait.
	for n := 2; n < jobqueue.ChainGivesUpAfter; n++ {
		clearPending()
		last = deadRun(t, tenant.ID, "mbx_1", why, time.Duration(5-n)*time.Hour)
		require.True(t, continueChain(t, last, time.Now().Add(in)), "failure %d", n)
		at, ok = nextRun(t, tenant.ID)
		require.True(t, ok)
		assert.WithinDuration(t, time.Now().Add(in<<(n-1)), at, 10*time.Second, "failure %d", n)
	}
	stopped, err := jobqueue.StoppedChains(ctx, testutil.Current.App)
	require.NoError(t, err)
	assert.NotContains(t, kindsOf(stopped), string(api.JobKindEmailOutlookSync), "not yet")

	// The fifth in a row: not queued again, and said.
	clearPending()
	last = deadRun(t, tenant.ID, "mbx_1", why, 0)
	assert.False(t, continueChain(t, last, time.Now().Add(in)))
	_, ok = nextRun(t, tenant.ID)
	assert.False(t, ok, "no next run")
	stopped, err = jobqueue.StoppedChains(ctx, testutil.Current.App)
	require.NoError(t, err)
	assert.Contains(t, kindsOf(stopped), string(api.JobKindEmailOutlookSync))

	// Started again (the person reconnected): no longer said.
	_, err = testutil.Current.Admin.Exec(ctx, `INSERT INTO job (tenant_id, queue, kind, payload) VALUES ($1, 'core', $2, $3)`,
		tenant.ID, string(api.JobKindEmailOutlookSync), string(last.Payload))
	require.NoError(t, err)
	stopped, err = jobqueue.StoppedChains(ctx, testutil.Current.App)
	require.NoError(t, err)
	assert.NotContains(t, kindsOf(stopped), string(api.JobKindEmailOutlookSync))
}

// From the review of 1.62.0: a held repeating job stopped after a restore
// is not continued; one skipped is, at once, whatever failed before it.
func TestARepeatingJobStoppedAfterARestoreIsNotContinued(t *testing.T) {
	tenant := testutil.Current.NewTenant(t)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
	})
	deadRun(t, tenant.ID, "mbx_1", "ProviderError: down", 2*time.Hour)
	assert.False(t, continueChain(t, deadRun(t, tenant.ID, "mbx_1", jobqueue.StoppedAfterRestore, time.Hour), time.Now().Add(time.Minute)))
	_, ok := nextRun(t, tenant.ID)
	assert.False(t, ok, "stopped: its chain ends")

	assert.True(t, continueChain(t, deadRun(t, tenant.ID, "mbx_1", jobqueue.CancelledAfterRestore, 0), time.Now().Add(time.Minute)))
	at, ok := nextRun(t, tenant.ID)
	require.True(t, ok, "skipped: the next run is queued")
	assert.WithinDuration(t, time.Now().Add(time.Minute), at, 10*time.Second, "a skip is not a failure")
}

func kindsOf(chains []jobqueue.StoppedChain) []string {
	var out []string
	for _, c := range chains {
		out = append(out, c.Kind)
	}
	return out
}
