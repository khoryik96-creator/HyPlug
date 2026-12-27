package jobqueue_test

import (
	"context"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The claims take the jobs that wait and those whose worker died with tries
// left, the most urgent and longest waiting first, then by id, and nothing
// else: what one plain query over the whole line answers.
func TestJobsAreTakenInTheirOrder(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	tx := queueTx(t, tenant.ID)
	_, err := tx.Exec(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, priority, run_after, status, attempts, max_attempts, locked_until, finished_at, held_at)
		SELECT $1, q, (ARRAY['document.parse_cv', 'dictation.transcribe', 'meaning.read_query'])[1 + i % 3], '{}', (ARRAY[1, 5, 8, 9, 9, 7])[1 + i % 6],
			now() + make_interval(mins => i * 7 % 11 - 9), s, CASE WHEN s = 'running' THEN 1 + i % 2 ELSE 0 END, 2,
			CASE WHEN s = 'running' THEN now() + CASE WHEN i % 5 = 0 THEN interval '1 minute' ELSE -interval '1 minute' END END,
			CASE WHEN s = 'done' THEN now() END, CASE WHEN s = 'held' THEN now() END
		FROM unnest(ARRAY['ai', 'core']) q, generate_series(1, 700) i,
			LATERAL (SELECT (ARRAY['pending', 'pending', 'pending', 'pending', 'running', 'done', 'held', 'pending', 'running'])[1 + i % 9]) x(s)`, tenant.ID)
	require.NoError(t, err)
	ids := func(tx pgx.Tx, query string) []string {
		t.Helper()
		rows, err := tx.Query(ctx, query)
		require.NoError(t, err)
		out, err := pgx.CollectRows(rows, pgx.RowTo[string])
		require.NoError(t, err)
		return out
	}
	for _, c := range []struct{ claim, which string }{
		{`job_claim('core', 'w', 60)`, `queue = 'core'`},
		{`job_claim('ai', 'w', 60)`, `queue = 'ai'`},
		{`job_claim_except_kinds('ai', 'w', 60, ARRAY['dictation.transcribe'])`, `queue = 'ai' AND kind <> 'dictation.transcribe'`},
		{`job_claim_except_kinds('ai', 'w', 60, ARRAY['dictation.transcribe', 'meaning.read_query'], 7::smallint)`, `queue = 'ai' AND kind = 'document.parse_cv' AND priority <= 7`},
		{`job_claim_except_kinds('core', 'w', 60, '{}', 1::smallint)`, `queue = 'core' AND priority = 1`},
		{`job_claim_kinds('ai', 'w', 60, ARRAY['dictation.transcribe'])`, `queue = 'ai' AND kind = 'dictation.transcribe'`},
		{`job_claim_kinds('ai', 'w', 60, ARRAY['dictation.transcribe', 'meaning.read_query'])`, `queue = 'ai' AND kind <> 'document.parse_cv'`},
		{`job_claim_waiting('ai', 'w', 60, ARRAY['dictation.transcribe', 'meaning.read_query'], 0)`, `queue = 'ai' AND kind <> 'document.parse_cv'`},
	} {
		undone(t, tx, func(tx pgx.Tx) {
			ids(tx, `SELECT job_end_expired(q, NULL)::text FROM unnest(ARRAY['ai', 'ai', 'ai', 'core', 'core', 'core']) q`) // 100 at a time, and their notices
			want := ids(tx, `SELECT id FROM job WHERE `+c.which+` AND ((status = 'pending' AND run_after <= now())
				OR (status = 'running' AND locked_until < now() AND attempts < max_attempts)) ORDER BY priority, run_after, id`)
			require.Greater(t, len(want), 60, c.claim)
			var got []string
			for {
				one := ids(tx, `SELECT id FROM `+c.claim)
				if len(one) == 0 {
					break
				}
				got = append(got, one...)
			}
			assert.Equal(t, want, got, c.claim)
			assert.Len(t, ids(tx, `SELECT id FROM job WHERE locked_by = 'w' AND status = 'running' AND locked_until > now() AND attempts IN (1, 2)`), len(want), c.claim)
		})
	}
}

// Slots that look at the same moment take different jobs, without waiting
// for each other, and each job is taken once.
func TestSlotsClaimingAtOnceNeverTakeTheSameJob(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
	})
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, priority, run_after)
		SELECT $1, 'ai', 'test.piece', '{}', 1, now() - interval '30 days' FROM generate_series(1, 200)`, tenant.ID)
	require.NoError(t, err)
	claims := []string{
		`SELECT id FROM job_claim_kinds('ai', 'w', 60, ARRAY['test.piece'])`,
		`SELECT id FROM job_claim_except_kinds('ai', 'w', 60, ARRAY['document.parse_cv'], 1::smallint)`,
	}
	seen := map[string]bool{}
	for i := range 6 { // each holds its job, its claim not committed yet
		tx, err := testutil.Current.Admin.Begin(ctx)
		require.NoError(t, err)
		t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
		_, err = tx.Exec(ctx, `SET LOCAL lock_timeout = '5s'`)
		require.NoError(t, err)
		var id string
		require.NoError(t, tx.QueryRow(ctx, claims[i%2]).Scan(&id), "the next one, not a wait for the one being taken")
		assert.False(t, seen[id])
		seen[id] = true
		if i%2 == 0 {
			require.NoError(t, tx.Commit(ctx))
		}
	}
	var wg sync.WaitGroup
	for i := range 4 {
		wg.Go(func() {
			for range 200 {
				tag, err := testutil.Current.App.Exec(ctx, claims[i%2])
				if !assert.NoError(t, err) || tag.RowsAffected() == 0 {
					return
				}
			}
		})
	}
	wg.Wait()
	var twice, taken int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FILTER (WHERE attempts > 1), count(*) FILTER (WHERE status = 'running')
		FROM job WHERE tenant_id = $1`, tenant.ID).Scan(&twice, &taken))
	assert.Zero(t, twice, "no job was taken twice")
	assert.GreaterOrEqual(t, taken, 197, "all but those the open transactions hold")
}

// With every other slot of the Go worker busy for minutes (people being
// brought in from an archive), what someone waits for on screen is done
// still, and that slot takes nothing else.
func TestWhatSomeoneWaitsForRunsWhileEveryOtherSlotIsBusy(t *testing.T) {
	tenant := testutil.Current.NewTenant(t)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
	})
	queued := func(rank int) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO job (tenant_id, queue, kind, payload, priority) VALUES ($1, 'core', $2, '{}', $3)`,
			tenant.ID, api.JobKindDocumentTextExtracted, rank)
		require.NoError(t, err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	ran, free := make(chan int, 10), make(chan struct{})
	w := worker(nil)
	w.Handlers = jobqueue.Handlers{}
	for _, kind := range jobqueue.KindsForQueue(jobqueue.QueueCore) { // Run checks every kind has one
		w.Handlers[kind] = func(_ context.Context, _ pgx.Tx, job jobqueue.Job) error {
			if job.TenantID != tenant.ID {
				return nil // left by another test
			}
			ran <- job.Rank
			if job.Rank > jobqueue.RankHigh {
				select {
				case <-free:
				case <-ctx.Done(): // the test failed
				}
			}
			return nil
		}
	}
	w.Concurrency, w.Urgent = 2, 1
	next := func(why string) int {
		t.Helper()
		select {
		case rank := <-ran:
			return rank
		case <-ctx.Done():
			t.Fatal(why)
			return 0
		}
	}
	queued(jobqueue.RankImport)
	queued(jobqueue.RankImport)
	done := make(chan error, 1)
	go func() { done <- w.Run(ctx) }()
	for range 2 {
		assert.Equal(t, jobqueue.RankImport, next("the general slots took nothing"))
	}
	queued(jobqueue.RankNormal)
	queued(jobqueue.RankLow)
	queued(jobqueue.RankImport)
	for range 3 {
		queued(jobqueue.RankHigh)
		assert.Equal(t, jobqueue.RankHigh, next("what someone waits for waited for a slot"), "not the others that wait")
	}
	close(free)
	why := "the general slots did not go on"
	assert.ElementsMatch(t, []int{jobqueue.RankNormal, jobqueue.RankLow, jobqueue.RankImport}, []int{next(why), next(why), next(why)})
	cancel()
	require.NoError(t, <-done)
}
