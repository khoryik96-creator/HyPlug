package app_test

import (
	"context"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The plans PostgreSQL has picked just after an import, before it has counted
// what came: forced here, as which one it picks is close to chance.
const (
	// Every row of one table compared with every row of the other.
	comparingAll = `SELECT set_config(name, 'off', true) FROM pg_settings
		WHERE name IN ('enable_hashjoin', 'enable_mergejoin', 'enable_indexscan', 'enable_indexonlyscan', 'enable_bitmapscan')`
	// Every row of both tables read, and checked for whether p may see it (the checks are counted).
	readingAll = `SELECT set_config('enable_nestloop', 'off', true), set_config('track_functions', 'all', true)`
)

// afterABigImport runs fn as p in a company that has just been given 20,050
// applications of the last days, each placed a minute later, every fourth of a
// candidate of p's own. A query of fn that takes longer than limit fails. All
// of it is rolled back.
func afterABigImport(t *testing.T, p authz.Principal, days int, plan, limit string, fn func(tx pgx.Tx)) {
	t.Helper()
	ctx := t.Context()
	tx, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	run := func(sql string, args ...any) {
		_, err := tx.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	run(`SET LOCAL session_replication_role = replica`) // the jobs and people named need not be there
	run(`WITH c AS (INSERT INTO candidate (tenant_id, first_name, created_by, owner_id)
			SELECT $1, 'Person ' || g, 'usr_x', CASE WHEN g % 4 = 0 THEN $3 END FROM generate_series(1, 20050) g RETURNING id, first_name)
		INSERT INTO application (tenant_id, job_order_id, candidate_id, stage, created_by, created_at)
		SELECT $1, 'jo_' || g % 600, id, 'placed', 'usr_x', now() - g * $2::integer * interval '1 day' / 20050
		FROM (SELECT id, substr(first_name, 8)::integer AS g FROM c) c`, p.TenantID, days, p.UserID)
	run(`INSERT INTO application_stage_change (tenant_id, application_id, to_stage, changed_by, changed_at)
		SELECT tenant_id, id, s, 'usr_x', created_at + (n - 1) * interval '1 minute'
		FROM application, unnest(ARRAY['applied', 'placed']) WITH ORDINALITY m(s, n) WHERE tenant_id = $1`, p.TenantID)
	require.NoError(t, database.InTx(ctx, tx, p, func(tx pgx.Tx) error {
		if err := database.PlanAfresh(ctx, tx); err != nil {
			return err
		}
		run(plan)
		run(`SELECT set_config('statement_timeout', $1, true)`, limit)
		run(`SET LOCAL ROLE ` + app.GroupApp)
		fn(tx)
		return nil
	}))
}

// The reports end whatever plan PostgreSQL picks: it took each company to have
// one application, as most here do, and compared every one of the import's
// with every move (1.286.0).
func TestReportsEndRightAfterABigImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	now := time.Now()
	from, to := now.AddDate(0, 0, -7), now.AddDate(0, 0, 1)
	everyone := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleRecruiter].ID, "", "", api.RoleRecruiter)
	afterABigImport(t, everyone, 5, comparingAll, "20s", func(tx pgx.Tx) {
		p := a.modules.Pipeline
		facts, err := p.Facts(t.Context(), tx, from, to)
		require.NoError(t, err)
		require.Len(t, facts, 20050)
		assert.Equal(t, []string{"applied", "placed"}, facts[0].Stages)
		placed, err := p.FirstPlaced(t.Context(), tx, from, to)
		require.NoError(t, err)
		assert.Len(t, placed, 20050)
		jobs, err := p.FirstPlacedJobs(t.Context(), tx, from, to)
		require.NoError(t, err)
		assert.Len(t, jobs, 600)
		before, err := p.JobsMovedToBefore(t.Context(), tx, pipeline.Placed, []string{"jo_1", "jo_2", "jo_600"}, now)
		require.NoError(t, err)
		assert.Equal(t, map[string]bool{"jo_1": true, "jo_2": true}, before)
		moves, err := p.MovesTo(t.Context(), tx, pipeline.Placed, from, to, nil)
		require.NoError(t, err)
		assert.Len(t, moves, 20050)
		rounds, err := p.MovesToCategory(t.Context(), tx, from, to, nil)
		require.NoError(t, err)
		assert.Len(t, rounds, 40100)
	})
}

// Someone who sees only their own candidates waits for the period they ask for,
// not for every move the import brought: whether they may see one is looked up
// move by move, 20 seconds and more for an agency's years (1.286.0). The moves
// looked at are counted, not timed: how long one takes depends on what the
// tests beside this one have put into the database and on how busy it is.
func TestALimitedReportReadsOnlyItsPeriod(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	id := tenant.Users[api.RoleRecruiter].ID
	now := time.Now()
	own := authz.NewPrincipalWithAccess(tenant.ID, id, "", "", api.RoleRecruiter, nil, authz.Scope{Users: []string{id}, Jobs: true})
	afterABigImport(t, own, 3650, readingAll, "60s", func(tx pgx.Tx) {
		facts, err := a.modules.Pipeline.Facts(t.Context(), tx, now.AddDate(0, 0, -90), now)
		require.NoError(t, err)
		assert.InDelta(t, 20050*90/3650/4, len(facts), 2)
		var looked int
		require.NoError(t, tx.QueryRow(t.Context(),
			`SELECT coalesce(sum(calls), 0) FROM pg_stat_xact_user_functions WHERE funcname = 'app_sees_application'`).Scan(&looked))
		assert.Equal(t, 2*len(facts), looked, "moves looked at, of the 40,100 there are")
	})
}

// A report's queries are planned for the tables as they are, and nothing after
// it on the same connection is: a plan kept from a nearly empty HyPlug would go
// on being used once an import has filled it (1.286.0).
func TestPlanningAfreshLastsForItsTransaction(t *testing.T) {
	t.Parallel()
	conn, err := testutil.Current.App.Acquire(t.Context())
	require.NoError(t, err)
	defer conn.Release()
	mode := func(q interface {
		QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	}) (m string) {
		require.NoError(t, q.QueryRow(t.Context(), `SHOW plan_cache_mode`).Scan(&m))
		return m
	}
	require.NoError(t, pgx.BeginFunc(t.Context(), conn, func(tx pgx.Tx) error {
		require.NoError(t, database.PlanAfresh(t.Context(), tx))
		assert.Equal(t, "force_custom_plan", mode(tx))
		return nil
	}))
	assert.Equal(t, "auto", mode(conn))
}
