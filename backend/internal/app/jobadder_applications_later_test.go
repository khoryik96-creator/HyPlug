package app_test

// What a JobAdder application goes through here before JobAdder moves it on:
// its job in the Bin, its candidate merged into another, taken off the job;
// and two people brought onto the same new jobs at once.

import (
	"context"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAMoveInJobAdderWhileInTheBinIsNotLost(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana))
	applied(e, "1", "1", "70", jaApplied, "2024-02-01", "2024-02-01", "")
	a.applicationsOf(tenant.ID, e)
	person := archivePerson(t, tenant.ID, "1")
	a.bringIn(owner, person)
	manager := recordTarget(t, tenant.ID, "jobs", "70")
	res := a.bin(owner, map[string]any{"kind": "company", "id": recordTarget(t, tenant.ID, "companies", "5")})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var entry api.BinEntry
	res.JSON(&entry)
	page, _ := a.archivePage(owner, person)
	assert.False(t, page.Applications[0].OnJob, "the job is in the Bin with its client")
	assert.Empty(t, given(page.Applications[0].JobId), "no link to it")

	applied(e, "1", "1", "70", jaOffered, "2024-02-01", "2024-04-01", "")
	assert.Equal(t, jobadder.ApplicationCounts{InBin: 1}, a.applicationsOf(tenant.ID, e))
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", owner, nil).Status)
	assert.Equal(t, jobadder.ApplicationCounts{Updated: 1, Moved: 1}, a.applicationsOf(tenant.ID, e))
	assert.Equal(t, map[string]string{"Dana Lim": "offer: Offered, 2024-02-01 to 2024-04-01"}, a.board(owner, manager))

	// Taken off the job: their page no longer says they are on it.
	page, _ = a.archivePage(owner, person)
	assert.True(t, page.Applications[0].OnJob)
	dana := a.applicationOn(owner, manager, recordTarget(t, tenant.ID, "applications", "1"))
	res = a.request(http.MethodDelete, "/v1/applications/"+dana.Id+"?version="+strconv.Itoa(dana.Version), owner, nil)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	page, _ = a.archivePage(owner, person)
	assert.False(t, page.Applications[0].OnJob)
	assert.Equal(t, manager, given(page.Applications[0].JobId), "the job is still there to open")
}

// Two of the same person, both on the job: merged, the one left moves on as
// either has in JobAdder.
func TestMergedPeoplesApplicationsMoveOnAsOne(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	applied(e, "1", "1", "70", jaApplied, "2024-02-01", "2024-02-01", "")
	applied(e, "2", "2", "70", jaApplied, "2024-02-02", "2024-02-02", "")
	a.applicationsOf(tenant.ID, e)
	keep := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := archivePerson(t, tenant.ID, "2")
	a.mergeAway(owner, keep, a.bringIn(owner, dup).CandidateId)
	page, _ := a.archivePage(owner, dup)
	assert.True(t, page.Applications[0].OnJob, "as the one kept")

	applied(e, "2", "2", "70", jaOffered, "2024-02-02", "2024-04-01", "")
	assert.Equal(t, jobadder.ApplicationCounts{Updated: 1, Unchanged: 1, Moved: 1}, a.applicationsOf(tenant.ID, e))
	assert.Equal(t, map[string]string{"Dana Lim": "offer: Offered, 2024-02-01 to 2024-04-01"}, a.board(owner, recordTarget(t, tenant.ID, "jobs", "70")))
}

// Another bring is giving the same two jobs their stages, the other way
// round: PostgreSQL ends one of the two, and the bring is tried again.
func TestABringInTheWayOfAnotherIsTriedAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana))
	applied(e, "1", "1", "70", jaApplied, "2024-02-01", "2024-02-01", "")
	applied(e, "2", "1", "71", jaApplied, "2024-02-02", "2024-02-02", "")
	a.applicationsOf(tenant.ID, e)
	person := archivePerson(t, tenant.ID, "1")
	first, second := recordTarget(t, tenant.ID, "jobs", "70"), recordTarget(t, tenant.ID, "jobs", "71")

	other, err := testutil.Current.Admin.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = other.Rollback(t.Context()) }()
	plan := func(job string) {
		_, err := other.Exec(t.Context(), `INSERT INTO job_stage_plan (tenant_id, job_order_id, steps, customized, updated_by) VALUES ($1, $2, '[]', false, 'someone')`, tenant.ID, job)
		require.NoError(t, err)
	}
	// The bring looks for a deadlock a second after it starts to wait: the other holds out longer.
	_, err = other.Exec(t.Context(), `SET LOCAL deadlock_timeout = '30s'`)
	require.NoError(t, err)
	plan(second)
	done := make(chan *response, 1)
	go func() { done <- a.request(http.MethodPost, "/v1/jobadder/people/"+person+"/bring", owner, nil) }()
	require.Eventually(t, func() bool {
		var waits bool
		err := testutil.Current.Admin.QueryRow(t.Context(), `SELECT EXISTS (SELECT 1 FROM pg_locks l JOIN pg_locks h ON h.transactionid = l.transactionid AND h.granted
			WHERE NOT l.granted AND l.locktype = 'transactionid' AND h.pid = $1)`, other.Conn().PgConn().PID()).Scan(&waits)
		return err == nil && waits
	}, 20*time.Second, 10*time.Millisecond, "the bring waits on the other")
	plan(first) // goes on once the bring is ended
	require.NoError(t, other.Rollback(t.Context()))

	res := <-done
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Len(t, a.board(owner, first), 1)
	assert.Len(t, a.board(owner, second), 1)
}

// countingTx counts the queries of a transaction that read rows.
type countingTx struct {
	pgx.Tx
	n *int
}

func (c countingTx) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	*c.n++
	return c.Tx.Query(ctx, sql, args...)
}

func (c countingTx) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	*c.n++
	return c.Tx.QueryRow(ctx, sql, args...)
}

// The forecast asks of thousands of applications at once.
func TestWhetherApplicationsHaveAPlacementIsReadAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	applied(e, "1", "1", "70", jaOffered, "2024-02-01", "2024-02-01", "")
	applied(e, "2", "2", "70", jaOffered, "2024-02-02", "2024-02-02", "")
	applied(e, "3", "2", "71", jaOffered, "2024-02-02", "2024-02-02", "")
	a.applicationsOf(tenant.ID, e)
	ids := []string{}
	for _, id := range []string{"1", "2"} {
		a.bringIn(owner, archivePerson(t, tenant.ID, id))
	}
	for _, id := range []string{"1", "2", "3"} {
		ids = append(ids, recordTarget(t, tenant.ID, "applications", id))
	}
	reads := func(ids []string) (n int) {
		require.NoError(t, database.InTx(t.Context(), a.deps.Pool, authz.System(tenant.ID), func(tx pgx.Tx) error {
			_, err := a.modules.Placements.Recorded(t.Context(), countingTx{tx, &n}, ids)
			return err
		}))
		return n
	}
	assert.Equal(t, reads(ids[:1]), reads(ids), "as many queries for three as for one")
}
