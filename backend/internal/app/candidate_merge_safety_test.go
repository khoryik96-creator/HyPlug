package app_test

// Merges that never lose anyone: an undo only by someone who may see the
// duplicate, a duplicate's place on a job in the Bin moved with the rest,
// two merges of one duplicate at once taking turns, the upkeep going on past
// a merge it cannot delete, and an undo putting back who set what it empties.

import (
	"context"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) mergeInto(token string, keep api.Candidate, dupID string) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", token, map[string]any{"duplicateId": dupID, "version": keep.Version})
}

// expireMerge makes a merge's 30 days pass, ago days ago.
func expireMerge(t *testing.T, mergeID string, ago int) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(),
		`UPDATE candidate_merge SET merged_at = now() - interval '31 days', undo_until = now() - make_interval(days => $2) WHERE id = $1`, mergeID, ago)
	require.NoError(t, err)
}

func candidateRows(t *testing.T, id string) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM candidate WHERE id = $1`, id).Scan(&n))
	return n
}

// Someone who may see the candidate kept but not the duplicate (their role
// sees only their own candidates) cannot undo the merge: it is not on their
// list, and undoing it would leave the duplicate hidden for good, with their
// notes moved back to them.
func TestUndoingAMergeNeedsToSeeTheDuplicate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	keep := a.createCandidate(recruiter, map[string]any{"firstName": "Aminah", "lastName": "Yusof"})
	dup := a.createCandidate(owner, map[string]any{"firstName": "Aminah", "lastName": "Yusoff", "email": "aminah.yusoff@example.com"})
	res := a.request(http.MethodPost, "/v1/notes", owner, map[string]any{"subjectType": "candidate", "subjectId": dup.Id, "body": "Met her at the careers fair."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	a.setRole(owner, "recruiter", map[string]any{
		"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false,
	}, http.StatusOK)
	res = a.mergeInto(owner, keep, dup.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	merges := a.merges(owner, keep.Id)
	require.Len(t, merges, 1)
	assert.Empty(t, a.merges(recruiter, ""), "not on the list of someone who may not see the duplicate")

	res = a.undoMerge(recruiter, merges[0].Id)
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	assert.Equal(t, mergeIDs(merges), mergeIDs(a.merges(owner, keep.Id)), "the merge can still be undone")
	_, notes, _ := a.records(owner, keep.Id)
	assert.Equal(t, 1, notes, "nothing moved back")
	assert.False(t, a.candidateNow(owner, keep.Id).Email.IsNull(), "nothing was emptied")

	require.Equal(t, http.StatusOK, a.undoMerge(owner, merges[0].Id).Status, "someone who sees both can")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/candidates/"+dup.Id, owner, nil).Status, "the duplicate is back")
}

// A duplicate on a job in the Bin (with its company): their place there moves
// to the candidate kept with the rest, so the job restored has them on it,
// and the duplicate is deleted for good once the merge can no longer be undone.
func TestMergingADuplicateOnAJobInTheBin(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	keep := a.createCandidate(admin, map[string]any{"firstName": "Hafiz", "lastName": "Rahman"})
	dup := a.createCandidate(admin, map[string]any{"firstName": "Hafiz", "lastName": "Rahman", "email": "hafiz.rahman@example.com"})
	company := a.createCompany(admin, map[string]any{"name": "Seri Murni Sdn Bhd"})
	job := a.createJob(admin, map[string]any{"companyId": company.Id, "title": "Payroll Executive"})
	a.addToJob(admin, job.Id, dup.Id)
	res := a.bin(admin, map[string]any{"kind": "company", "id": company.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var entry api.BinEntry
	res.JSON(&entry)

	res = a.mergeInto(admin, keep, dup.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	merges := a.merges(admin, keep.Id)
	require.Len(t, merges, 1)
	expireMerge(t, merges[0].Id, 1)
	_, err := a.modules.Candidates.PurgeExpiredMerges(ctx, 500)
	if err != nil { // other tests' merges may fail on purpose; this one must not
		assert.NotContains(t, err.Error(), merges[0].Id)
	}
	assert.Zero(t, candidateRows(t, dup.Id), "the duplicate is deleted for good")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", admin, nil).Status)
	_, _, jobs := a.records(admin, keep.Id)
	assert.Equal(t, map[string]api.Stage{"Payroll Executive": api.StageApplied}, jobs, "the job back from the Bin has the candidate kept on it")
}

// One merge the upkeep cannot delete (here, a place on a job left with the
// duplicate) is reported, and the merges after it still go.
func TestMergesPastThirtyDaysGoPastOneThatFails(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	merge := func(first, last, email string) (dupID, mergeID string) {
		keep := a.createCandidate(admin, map[string]any{"firstName": first, "lastName": last})
		dup := a.createCandidate(admin, map[string]any{"firstName": first, "lastName": last, "email": email})
		res := a.mergeInto(admin, keep, dup.Id)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		ms := a.merges(admin, keep.Id)
		require.Len(t, ms, 1)
		return dup.Id, ms[0].Id
	}
	stuckDup, stuck := merge("Lim", "Wei Jie", "lim.weijie@example.com")
	goneDup, gone := merge("Kavitha", "Raman", "kavitha.raman@example.com")
	company := a.createCompany(admin, map[string]any{"name": "Pantai Timur Bhd"})
	job := a.createJob(admin, map[string]any{"companyId": company.Id, "title": "Storekeeper"})
	var app string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO application (tenant_id, job_order_id, candidate_id, stage, created_by)
		VALUES ($1, $2, $3, 'applied', 'system') RETURNING id`, tenant.ID, job.Id, stuckDup).Scan(&app))
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM application WHERE id = $1`, app)
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM candidate WHERE id = $1`, stuckDup)
	})
	expireMerge(t, stuck, 3) // the oldest: first in line
	expireMerge(t, gone, 2)

	_, err := a.modules.Candidates.PurgeExpiredMerges(ctx, 500)
	require.Error(t, err)
	assert.Contains(t, err.Error(), stuck, "the one that failed is reported")
	assert.NotContains(t, err.Error(), gone)
	assert.Equal(t, 1, candidateRows(t, stuckDup))
	assert.Zero(t, candidateRows(t, goneDup), "the merge after it still went")
}

// A field a recruiter emptied on the candidate kept, filled by the merge, is
// theirs again after the undo: a CV read later does not fill it, and what the
// CV said is offered again.
func TestUndoingAMergeKeepsAFieldARecruiterEmptied(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	keep := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahman"})
	doc := uploadCV(t, a, token, keep.Id, "aina-rahman-kept")
	const text = "AINA RAHMAN\nPenang\nAuditor | KPMG | Jan 2022 - Present\n"
	profile := cvProfile("Penang", cvJob("Auditor", "KPMG", "Jan 2022 - Present", "2022-01", true))
	readNewCV(t, a, aiConnFor(t), doc.Id, text, profile)
	got := getCandidate(t, a, token, keep.Id)
	require.Equal(t, "Auditor", got.CurrentTitle.MustGet())
	res := a.request(http.MethodPatch, "/v1/candidates/"+keep.Id, token, map[string]any{"version": got.Version, "currentTitle": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	profile.Parser = "rules@99" // a newer reader
	readAgain(t, a, token, doc.Id, text, profile)
	got = getCandidate(t, a, token, keep.Id)
	require.True(t, got.CurrentTitle.IsNull(), "the recruiter emptied it")
	require.Equal(t, "Auditor", suggestionsOf(got)["currentTitle"].Value)

	dup := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahman", "email": "aina.rahman@example.com", "currentTitle": "Audit Associate"})
	res = a.mergeInto(token, got, dup.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	merges := a.merges(token, keep.Id)
	require.Len(t, merges, 1)
	require.Equal(t, http.StatusOK, a.undoMerge(token, merges[0].Id).Status)

	got = getCandidate(t, a, token, keep.Id)
	assert.True(t, got.CurrentTitle.IsNull(), "emptied again")
	assert.Equal(t, "Auditor", suggestionsOf(got)["currentTitle"].Value, "what the CV said is offered again")
	profile.Parser = "rules@100"
	readAgain(t, a, token, doc.Id, text, profile)
	assert.True(t, getCandidate(t, a, token, keep.Id).CurrentTitle.IsNull(), "a CV read later leaves it empty, as the recruiter did")
}

// blockedBy counts the connections waiting, directly or through another,
// on the one with process id pid.
func blockedBy(t *testing.T, pool *pgxpool.Pool, pid int) int {
	t.Helper()
	var n int
	require.NoError(t, pool.QueryRow(context.Background(), `WITH RECURSIVE w AS (
		  SELECT a.pid FROM pg_stat_activity a WHERE $1::int = ANY (pg_blocking_pids(a.pid))
		  UNION SELECT a.pid FROM pg_stat_activity a JOIN w ON w.pid = ANY (pg_blocking_pids(a.pid)))
		SELECT count(*) FROM w`, pid).Scan(&n))
	return n
}

// One duplicate merged into two candidates at the same moment (two people on
// Possible duplicates): the merges take turns, and the second finds the
// duplicate merged away, instead of failing halfway (a server error).
func TestTwoMergesOfOneDuplicateAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	first := a.createCandidate(admin, map[string]any{"firstName": "Chong", "lastName": "Kar Mun"})
	second := a.createCandidate(admin, map[string]any{"firstName": "Chong", "lastName": "Karmun"})
	dup := a.createCandidate(admin, map[string]any{"firstName": "Chong", "lastName": "Kar Mun", "email": "chong.karmun@example.com"})

	// Both merges are held at the duplicate's CVs (where a merge checks they
	// fit in one profile) until each has started.
	conn, err := testutil.Current.Admin.Acquire(ctx)
	require.NoError(t, err)
	defer conn.Release()
	var pid int
	require.NoError(t, conn.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
	key := tenant.ID + ":candidate-cvs:" + dup.Id
	_, err = conn.Exec(ctx, `SELECT pg_advisory_lock(hashtextextended($1, 0))`, key)
	require.NoError(t, err)
	unlocked := false
	unlock := func() {
		if !unlocked {
			unlocked = true
			_, err := conn.Exec(ctx, `SELECT pg_advisory_unlock(hashtextextended($1, 0))`, key)
			assert.NoError(t, err)
		}
	}
	defer unlock()

	statuses := make([]int, 2)
	var wg sync.WaitGroup
	for i, c := range []struct {
		token string
		keep  api.Candidate
	}{{admin, first}, {recruiter, second}} {
		wg.Go(func() { statuses[i] = a.mergeInto(c.token, c.keep, dup.Id).Status })
	}
	deadline := time.Now().Add(15 * time.Second)
	for blockedBy(t, testutil.Current.Admin, pid) < 2 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	unlock()
	wg.Wait()

	assert.ElementsMatch(t, []int{http.StatusOK, http.StatusBadRequest}, statuses, "one merges them; the other finds them gone")
	var merges int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM candidate_merge WHERE duplicate_id = $1`, dup.Id).Scan(&merges))
	assert.Equal(t, 1, merges)
}
