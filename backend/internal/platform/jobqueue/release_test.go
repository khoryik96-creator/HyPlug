package jobqueue_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// 1.290.0: what a stopped worker held goes back to the line at once, in the
// place it had: a piece of a call whose reader died is the next one read, not
// one read when its lease ran out, or after all that was sent meanwhile. Its
// try stays counted (the piece may be what ended the reader); after the last
// one it ends, and the app is told.
func TestWhatAStoppedWorkerHeldIsTakenAgainAtOnceInItsPlace(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	tx := queueTx(t, tenant.ID)
	piece := func(status, holder string, attempts, secondsAgo int) (id string) {
		t.Helper()
		require.NoError(t, tx.QueryRow(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, priority, status, locked_by, locked_until, attempts, max_attempts, run_after, created_at)
			VALUES ($1, 'ai', 'dictation.transcribe', '{"dictationId":"dic_1"}', 1, $2::text, nullif($3, ''), CASE WHEN $2::text = 'running' THEN now() + interval '1 minute' END,
				$4, 5, now() - make_interval(secs => $5), now() - make_interval(secs => $5)) RETURNING id`, tenant.ID, status, holder, attempts, secondsAgo).Scan(&id))
		return id
	}
	held := piece("running", "py:host:speech-1", 1, 30)
	next := piece("pending", "", 0, 20)
	other := piece("running", "py:host:speech-2", 1, 25)
	last := piece("running", "py:host:speech-1", 5, 40)

	var released int
	require.NoError(t, tx.QueryRow(ctx, `SELECT job_release_worker('ai', 'py:host:speech-1')`).Scan(&released))
	assert.Equal(t, 1, released)
	claim := func() (id string, attempts int) {
		t.Helper()
		err := tx.QueryRow(ctx, `SELECT id, attempts FROM job_claim_kinds('ai', 'py:host:speech-1', 20, ARRAY['dictation.transcribe'])`).Scan(&id, &attempts)
		if !errors.Is(err, pgx.ErrNoRows) {
			require.NoError(t, err)
		}
		return id, attempts
	}
	id, attempts := claim()
	assert.Equal(t, held, id, "read again before what was sent after it")
	assert.Equal(t, 2, attempts, "the try that ended its reader counts")
	id, _ = claim()
	assert.Equal(t, next, id)
	id, _ = claim()
	assert.Empty(t, id, "what another reader holds stays its own")

	var status, holder, reason string
	require.NoError(t, tx.QueryRow(ctx, `SELECT status, coalesce(last_error, '') FROM job WHERE id = $1`, last).Scan(&status, &reason))
	assert.Equal(t, "dead", status, "its last try: over now, not when its lease runs out")
	assert.Contains(t, reason, "during its last attempt")
	require.NoError(t, tx.QueryRow(ctx, `SELECT status, locked_by FROM job WHERE id = $1`, other).Scan(&status, &holder))
	assert.Equal(t, []string{"running", "py:host:speech-2"}, []string{status, holder})
	var told int
	require.NoError(t, tx.QueryRow(ctx, `SELECT count(*) FROM job WHERE queue = 'core' AND kind = 'background_job.ended' AND payload->>'jobId' = $1`, last).Scan(&told))
	assert.Equal(t, 1, told, "the page hears that this piece was not read")
}

// The AI worker reads a piece only when no reader of recorded calls has taken
// it for a while (45 seconds): one just sent is left alone, and so is one
// being read, and one given back after its reader ended (1.290.1): that may
// be what ended it, and would end the AI worker with all it has in hand.
func TestOnlyWhatHasWaitedIsTakenForAMissingReader(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	tx := queueTx(t, tenant.ID)
	piece := func(status, kind string, secondsAgo int, lease string) (id string) {
		t.Helper()
		require.NoError(t, tx.QueryRow(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, priority, status, locked_by, locked_until, attempts, max_attempts, run_after, created_at)
			VALUES ($1, 'ai', $2, '{}', 1, $3::text, CASE WHEN $3::text = 'running' THEN 'gone' END, CASE WHEN $3::text = 'running' THEN now() + $4::interval END,
				CASE WHEN $3::text = 'running' THEN 1 ELSE 0 END, 5, now() - make_interval(secs => $5), now() - make_interval(secs => $5)) RETURNING id`,
			tenant.ID, kind, status, lease, secondsAgo).Scan(&id))
		return id
	}
	piece("pending", "dictation.transcribe", 44, "0")
	piece("running", "dictation.transcribe", 100, "10 seconds")
	piece("pending", "document.parse_cv", 100, "0")
	late := piece("pending", "dictation.transcribe", 46, "0")
	left := piece("running", "dictation.transcribe", 50, "-1 seconds")
	ended := piece("running", "dictation.transcribe", 200, "10 seconds")
	_, err := tx.Exec(ctx, `UPDATE job SET locked_by = 'py:host:speech-1' WHERE id = $1`, ended)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `SELECT job_release_worker('ai', 'py:host:speech-1')`)
	require.NoError(t, err)
	claim := func() (id string) {
		t.Helper()
		err := tx.QueryRow(ctx, `SELECT id FROM job_claim_waiting('ai', 'w', 120, ARRAY['dictation.transcribe'], 45)`).Scan(&id)
		if !errors.Is(err, pgx.ErrNoRows) {
			require.NoError(t, err)
		}
		return id
	}
	assert.Equal(t, left, claim(), "its reader died, and it waited longest")
	assert.Equal(t, late, claim())
	assert.Empty(t, claim(), "44 seconds old, or being read, or may have ended its reader, or another kind")
}

// A worker started again under the name it had (its container killed and
// started again: the same host and process id) gives back what it held
// before its first claim, so a call's words it was passing on do not wait
// for the rest of a five-minute lease.
func TestAWorkerStartedAgainTakesBackWhatItHeld(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	tenant := testutil.Current.NewTenant(t)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
	})
	var id string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, priority, status, locked_by, locked_until, attempts)
		VALUES ($1, 'core', $2, '{}', 1, 'running', 'go:host:1/2', now() + interval '5 minutes', 1) RETURNING id`,
		tenant.ID, api.JobKindDocumentTextExtracted).Scan(&id))
	got := make(chan int, 1)
	w := worker(nil)
	w.ID, w.Concurrency, w.Handlers = "go:host:1", 2, jobqueue.Handlers{}
	for _, kind := range jobqueue.KindsForQueue(jobqueue.QueueCore) { // Run checks every kind has one
		w.Handlers[kind] = func(_ context.Context, _ pgx.Tx, job jobqueue.Job) error {
			if job.ID == id {
				got <- job.Attempts
			}
			return nil
		}
	}
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()
	select {
	case attempts := <-got:
		assert.Equal(t, 2, attempts)
	case <-time.After(10 * time.Second):
		t.Error("still held by the process that was killed")
	}
	cancel()
	assert.NoError(t, <-done)
}
