package jobqueue_test

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// queueTx is a transaction with only this test's jobs in the queue, undone
// at the end, for tenant (app.tenant_id).
func queueTx(t *testing.T, tenantID string) pgx.Tx {
	t.Helper()
	ctx := context.Background()
	tx, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	t.Cleanup(func() { _ = tx.Rollback(context.Background()) })
	_, err = tx.Exec(ctx, `DELETE FROM job`)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true)`, tenantID)
	require.NoError(t, err)
	return tx
}

// undone runs do on tx and undoes what it changed.
func undone(t *testing.T, tx pgx.Tx, do func(tx pgx.Tx)) {
	t.Helper()
	inner, err := tx.Begin(context.Background())
	require.NoError(t, err)
	do(inner)
	require.NoError(t, inner.Rollback(context.Background()))
}

// pagesRead is how many pages of the database a query reads, in memory
// already or not: the least of three runs (the first also reads the catalog).
func pagesRead(t *testing.T, tx pgx.Tx, query string) int {
	t.Helper()
	least := -1
	for range 3 {
		undone(t, tx, func(tx pgx.Tx) {
			var raw []byte
			require.NoError(t, tx.QueryRow(context.Background(), `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) `+query).Scan(&raw), query)
			var plan []struct {
				Plan struct {
					Hit  int `json:"Shared Hit Blocks"`
					Read int `json:"Shared Read Blocks"`
				}
			}
			require.NoError(t, json.Unmarshal(raw, &plan))
			if n := plan[0].Plan.Hit + plan[0].Plan.Read; least < 0 || n < least {
				least = n
			}
		})
	}
	return least
}

// jobsRead is how many jobs were read so far in this transaction.
func jobsRead(t *testing.T, tx pgx.Tx) int {
	t.Helper()
	var n int
	require.NoError(t, tx.QueryRow(context.Background(),
		`SELECT seq_tup_read + idx_tup_fetch FROM pg_stat_xact_user_tables WHERE relname = 'job'`).Scan(&n))
	return n
}

// What the queue's functions cost with an import's 100,000 jobs waiting
// (1.261.2): each read the whole line, so a call's words waited seconds for a
// worker and its recording for the link. None may grow with what waits,
// whether PostgreSQL has counted the jobs since they were queued or not (it
// does so now and then: until then it plans as if nothing waited).
func TestWhatTheQueueCostsDoesNotGrowWithWhatWaits(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	tx := queueTx(t, tenant.ID)
	exec := func(query string, args ...any) {
		t.Helper()
		_, err := tx.Exec(ctx, query, args...)
		require.NoError(t, err)
	}
	link := func(file string) string { return fmt.Sprintf("%s/dictations/%s", tenant.ID, file) }
	sig := func(c string) string { return strings.Repeat(c, 64) }
	// Finished work, and the piece of a call being read.
	exec(`INSERT INTO job (tenant_id, queue, kind, payload, status, finished_at)
		SELECT $1, (ARRAY['ai', 'core'])[1 + i % 2], 'document.extract_text', '{}', 'done', now() FROM generate_series(1, 2000) i`, tenant.ID)
	exec(`INSERT INTO job (tenant_id, queue, kind, payload, status, attempts, locked_by, locked_until, priority) VALUES ($1, 'ai', 'dictation.transcribe',
		jsonb_build_object('dictationId', 'dic_1', 'downloadUrl', 'http://api:8080/internal/files/' || $2::text || '?exp=1&sig=' || $3::text),
		'running', 1, 'speech', now() + interval '1 minute', 1)`, tenant.ID, link("piece"), sig("a"))
	exec(`ANALYZE job`)

	costs := map[string]string{
		"a slot of the Go worker":             `SELECT id FROM job_claim('core', 'w', 60)`,
		"a slot of the AI worker":             `SELECT id FROM job_claim('ai', 'w', 60)`,
		"the slot for what someone waits for": `SELECT id FROM job_claim_except_kinds('core', 'w', 60, '{}', 1::smallint)`,
		"a slot of the version before":        `SELECT id FROM job_claim_except_kinds('ai', 'w', 60, ARRAY['dictation.transcribe'])`,
		"a slot no import's job goes to":      `SELECT id FROM job_claim_except_kinds('ai', 'w', 60, ARRAY['dictation.transcribe'], 7::smallint)`,
		"the slot that takes an import's":     `SELECT id FROM job_claim_except_kinds('ai', 'w', 60, ARRAY['dictation.transcribe'], 9::smallint)`,
		"a speech slot":                       `SELECT id FROM job_claim_kinds('ai', 'w', 60, ARRAY['dictation.transcribe', 'dictation.whisper'])`,
		"a speech slot with no reader about":  `SELECT id FROM job_claim_waiting('ai', 'w', 60, ARRAY['dictation.transcribe'], 45)`,
		"what a stopped worker held":          `SELECT job_release_worker('ai', 'gone')`,
		"ending jobs whose worker died":       `SELECT job_end_expired('ai', NULL)`,
		"the link of the piece being read":    fmt.Sprintf(`SELECT job_file_link_live('%s', '%s')`, link("piece"), sig("a")),
		"a spent link":                        fmt.Sprintf(`SELECT job_file_link_live('%s', '%s')`, link("other"), sig("b")),
		"the AI under way":                    `SELECT job_ai_inflight()`,
		"the CV AI under way":                 `SELECT job_ai_inflight(ARRAY['document.parse_cv', 'document.cv_parsed'])`,
	}
	before := map[string]int{}
	for what, query := range costs {
		before[what] = pagesRead(t, tx, query)
	}

	exec(`INSERT INTO job (tenant_id, queue, kind, payload, priority, run_after)
		SELECT $1, (ARRAY['ai', 'core'])[1 + i % 2], (ARRAY['document.parse_cv', 'document.cv_parsed'])[1 + i % 2],
			jsonb_build_object('documentId', 'doc_' || i, 'useAi', false, 'aiTokens', 0, 'text', repeat(md5(i::text), 50)), 9, now() - interval '1 hour'
		FROM generate_series(1, 20000) i`, tenant.ID)
	kinds := []api.JobKind{api.JobKindDocumentParseCv, api.JobKindDocumentCvParsed}
	documents := []string{"doc_77", "doc_78", "doc_0"}
	lookups := map[string]func(tx pgx.Tx){
		"whether a document has a job": func(tx pgx.Tx) {
			active, err := jobqueue.Active(ctx, tx, kinds, "documentId", "doc_77")
			require.NoError(t, err)
			assert.True(t, active)
		},
		"whether a mailbox is being read": func(tx pgx.Tx) {
			active, err := jobqueue.Active(ctx, tx, []api.JobKind{api.JobKindEmailOutlookSync}, "generation", "g1")
			require.NoError(t, err)
			assert.False(t, active)
		},
		"how far a few documents are": func(tx pgx.Tx) {
			far, err := jobqueue.ActiveFor(ctx, tx, kinds, "documentId", documents)
			require.NoError(t, err)
			assert.Equal(t, map[string]string{"doc_77": "waiting", "doc_78": "waiting"}, far)
		},
		"moving a few documents forward": func(tx pgx.Tx) {
			require.NoError(t, jobqueue.Raise(ctx, tx, kinds, "documentId", documents, jobqueue.RankNormal))
			far := 0
			require.NoError(t, tx.QueryRow(ctx, `SELECT count(*) FROM job WHERE priority = 5 AND status IN ('pending', 'running', 'held')
				AND payload->>'documentId' = ANY ($1)`, documents).Scan(&far))
			assert.Equal(t, 2, far)
		},
	}
	for _, figures := range []string{"taken when nothing waited", "taken now"} {
		for what, query := range costs {
			// A claim looks at the first 50 of a line, never at the 10,000 of its queue.
			assert.LessOrEqual(t, pagesRead(t, tx, query), before[what]+200, "%s, PostgreSQL's figures %s", what, figures)
		}
		for what, look := range lookups {
			start := jobsRead(t, tx)
			for range 8 { // past the runs after which PostgreSQL may keep one plan for all
				undone(t, tx, look)
			}
			assert.Less(t, jobsRead(t, tx)-start, 200, "%s, PostgreSQL's figures %s", what, figures)
		}
		exec(`ANALYZE job`)
	}

	live := func(file, sig string) (live bool) {
		t.Helper()
		live, err := jobqueue.FileLinkLive(ctx, tx, link(file), sig)
		require.NoError(t, err)
		return live
	}
	assert.True(t, live("piece", sig("a")), "its job runs")
	assert.False(t, live("piece", sig("b")), "not its signature")
	assert.False(t, live("other", sig("a")), "another file")
	exec(`UPDATE job SET locked_until = now() - interval '1 minute' WHERE status = 'running'`)
	assert.True(t, live("piece", sig("a")), "its worker is late to say it goes on; no other has taken it")
	exec(`UPDATE job SET status = 'pending', locked_by = NULL, locked_until = NULL WHERE status = 'running'`)
	assert.False(t, live("piece", sig("a")), "given back: nobody reads it")
	exec(`UPDATE job SET status = 'done', finished_at = now() WHERE kind = 'dictation.transcribe'`)
	assert.False(t, live("piece", sig("a")), "read")
}
