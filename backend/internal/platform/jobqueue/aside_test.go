package jobqueue_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// planned answers what it is asked, and keeps how PostgreSQL finds the answer.
type planned struct {
	pgx.Tx
	t    *testing.T
	plan string
}

func (p *planned) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	rows, err := p.Query(ctx, "EXPLAIN "+sql, args...)
	require.NoError(p.t, err)
	lines, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(p.t, err)
	p.plan = strings.Join(lines, "\n")
	return p.Tx.QueryRow(ctx, sql, args...)
}

// Bringing everyone in asks several times a second, for hours, whether more
// urgent work waits, with an import's 100,000 jobs waiting beside it: an index
// has to lead to the answer. Reading every job took 60 ms each time.
func TestALongJobAsksWhoWaitsThroughAnIndex(t *testing.T) {
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t)
	tx, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, `INSERT INTO job (tenant_id, queue, kind, payload, priority)
		SELECT $1, 'ai', 'document.extract', '{}', $2 FROM generate_series(1, 5000)`, tenant.ID, jobqueue.RankImport)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `ANALYZE job`)
	require.NoError(t, err)
	asked := &planned{Tx: tx, t: t}
	_, err = jobqueue.OthersWait(ctx, asked, jobqueue.QueueCore, jobqueue.RankImport, time.Second)
	require.NoError(t, err)
	assert.Regexp(t, `Index Cond: .*queue = .*priority < `, asked.plan)
}
