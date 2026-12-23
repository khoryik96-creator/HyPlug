package app_test

// An import writes everyone first, then their notes, then their files:
// nobody is brought in between (1.261.0), or they would be a candidate
// without their notes and résumé for good. Made-up people only.

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// importNoted imports n made-up people, each with a résumé and a note, as
// hp jobadder-import does; at runs when it is about to write the files.
func (a *testApp) importNoted(ctx context.Context, tenantID string, n int, at func()) error {
	a.t.Helper()
	e := manyInJobAdder(n)
	for i := range n {
		id := fmt.Sprint(1000 + i)
		e.Note("n"+id, `{"noteId":"n`+id+`","type":"Call","text":"Made-up call.","createdAt":"2025-01-02T00:00:00Z"}`, id)
	}
	manifest, parts := e.Write(a.t, a.t.TempDir(), 3)
	_, err := a.modules.Jobadder.Import(ctx, jobadder.ImportOptions{Tenant: tenantID, Manifest: manifest, Parts: parts,
		Progress: &progressProbe{line: "Importing files", check: at}})
	return err
}

// withoutTheirs is how many candidates came in without their résumé or note.
func withoutTheirs(t *testing.T, tenantID string) string {
	t.Helper()
	return adminText(t, `SELECT count(*)::text FROM candidate c WHERE c.tenant_id = $1 AND NOT (EXISTS (SELECT 1 FROM document d WHERE d.candidate_id = c.id)
		AND EXISTS (SELECT 1 FROM note n WHERE n.tenant_id = c.tenant_id AND n.subject_id = c.id))`, tenantID)
}

func (a *testApp) bringAllPlan(token string) api.JobadderBringAllPlan {
	a.t.Helper()
	res := a.request(http.MethodGet, bringAllPath+"/plan", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var plan api.JobadderBringAllPlan
	res.JSON(&plan)
	return plan
}

// bringAllDue makes the run's job due now.
func bringAllDue(t *testing.T, tenantID string) {
	t.Helper()
	seedAdmin(t, `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'jobadder.bring_all' AND status = 'pending'`, tenantID)
}

func TestNobodyIsBroughtInWhileAnImportIsStillWritingTheirNotesAndFiles(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(other.ID, manyInJobAdder(1), false)
	require.NoError(t, err)

	busy := func(path, token string, body any) {
		t.Helper()
		res := a.request(http.MethodPost, path, token, body)
		if assert.Equal(t, http.StatusConflict, res.Status, "%s: %s", path, res.Body) {
			assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBUSY, res.Error().Error.Code, path)
		}
	}
	looked := false
	require.NoError(t, a.importNoted(t.Context(), tenant.ID, 6, func() { // everyone is in the archive, no file is
		looked = true
		assert.True(t, a.bringAllPlan(owner).ImportRunning, "hp jobadder-import on the server too")
		busy(bringAllPath, owner, nil)
		one := archivePerson(t, tenant.ID, "1000")
		busy("/v1/jobadder/people/"+one+"/bring", recruiter, nil)
		busy("/v1/jobadder/bring-batches", recruiter, map[string]any{"personIds": []string{one}})
		assert.Equal(t, http.StatusOK, a.request(http.MethodPost, "/v1/jobadder/people/"+archivePerson(t, other.ID, "1000")+"/bring",
			other.Users[api.RoleOwner].Token, nil).Status, "another company's import is its own")
	}))
	require.True(t, looked)
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))

	assert.False(t, a.bringAllPlan(owner).ImportRunning)
	a.startBringAll(owner)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run := a.bringAllNow(owner)
	assert.Equal(t, [2]int{6, 6}, [2]int{run.Made, run.FilesAdded})
	assert.Equal(t, "0", withoutTheirs(t, tenant.ID), "everyone with their résumé and note")
}

func TestBringInAllWaitsForAnImportThatStartsMeanwhile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	require.NoError(t, a.importNoted(t.Context(), tenant.ID, 5, func() {}))
	a.startBringAll(owner)
	require.True(t, a.oneCoreJob(tenant.ID))

	require.NoError(t, a.importNoted(t.Context(), tenant.ID, 9, func() { // a newer export: four more
		bringAllDue(t, tenant.ID)
		require.True(t, a.oneCoreJob(tenant.ID), "its turn comes in the middle")
		run := a.bringAllNow(owner)
		assert.Equal(t, api.JobadderBringRunStatus("running"), run.Status)
		assert.Equal(t, api.JobadderBringRunWaitingFor("import"), run.WaitingFor.MustGet())
		assert.Equal(t, 2, run.Made, "no one while the import writes")
	}))
	bringAllDue(t, tenant.ID)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run := a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status, "it goes on by itself")
	assert.Equal(t, [2]int{9, 9}, [2]int{run.Made, run.FilesAdded})
	assert.Equal(t, "0", withoutTheirs(t, tenant.ID))
	a.bringAllAgrees(tenant.ID, run)
}

func TestBringInAllPausesWhenAnImportStoppedHalfWay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	require.NoError(t, a.importNoted(t.Context(), tenant.ID, 4, func() {}))
	a.startBringAll(owner)
	require.True(t, a.oneCoreJob(tenant.ID))

	stopHalfWay := func() {
		ctx, stop := context.WithCancel(t.Context())
		require.Error(t, a.importNoted(ctx, tenant.ID, 8, stop), "stopped before the files")
	}
	stopHalfWay()
	bringAllDue(t, tenant.ID)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run := a.bringAllNow(owner)
	require.Equal(t, api.JobadderBringRunStatus("paused"), run.Status, "four have no résumé in the archive yet")
	assert.Equal(t, api.JobadderBringPausedWhy("import"), run.PausedWhy.MustGet())
	assert.Contains(t, run.PausedMessage.MustGet(), "Run the import again")
	assert.Equal(t, 2, run.Made)
	assert.True(t, a.bringAllPlan(owner).ImportUnfinished, "a new one's question says so too")

	// The import run again to its end, then Go on: everyone with theirs.
	require.NoError(t, a.importNoted(t.Context(), tenant.ID, 8, func() {}))
	assert.False(t, a.bringAllPlan(owner).ImportUnfinished)
	a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [2]int{8, 8}, [2]int{run.Made, run.FilesAdded})
	assert.Equal(t, "0", withoutTheirs(t, tenant.ID))

	// Whoever goes on without it was told: it does not pause for the same one again.
	require.Error(t, func() error {
		ctx, stop := context.WithCancel(t.Context())
		return a.importNoted(ctx, tenant.ID, 11, stop)
	}())
	a.startBringAll(owner)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [2]int{3, 0}, [2]int{run.Made, run.FilesAdded})
}

// Make live writes no people: a run goes on beside it, and it does not make
// anyone forget an import that stopped half way.
func TestBringInAllGoesOnBesideMakeLive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	require.NoError(t, a.importNoted(t.Context(), tenant.ID, 5, func() {}))
	a.startBringAll(owner)
	require.True(t, a.oneCoreJob(tenant.ID))
	beside := false
	_, err := a.modules.Jobadder.Release(t.Context(), jobadder.ReleaseOptions{Tenant: tenant.ID, Progress: &progressProbe{line: "Releasing companies", check: func() {
		beside = true
		bringAllDue(t, tenant.ID)
		runCoreJobsUntilIdle(t, a, tenant.ID)
		run := a.bringAllNow(owner)
		assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
		assert.Equal(t, 5, run.Made)
	}}})
	require.NoError(t, err)
	require.True(t, beside)

	ctx, stop := context.WithCancel(t.Context())
	require.Error(t, a.importNoted(ctx, tenant.ID, 8, stop), "stopped before the files")
	a.releaseJobAdder(tenant.ID, false)
	assert.True(t, a.bringAllPlan(owner).ImportUnfinished, "Make live put no one's files in")
}

// An import MigratorX or the page asked for counts from the moment it is
// queued: a run started now would only wait for it.
func TestBringInAllDoesNotStartOrGoOnBesideAQueuedImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(4), false)
	require.NoError(t, err)
	run := a.startBringAll(admin)
	require.True(t, a.oneCoreJob(tenant.ID))
	a.bringAllDo(admin, http.MethodPost, "/"+run.Id+"/pause", http.StatusOK)

	code := a.transferCode(admin)
	files := exportFiles(t, manyInJobAdder(6))
	a.sendExport(code, files)
	a.startImport(code, files[len(files)-1].digest, http.StatusAccepted)
	assert.True(t, a.bringAllPlan(admin).ImportRunning)
	refused := a.request(http.MethodPost, bringAllPath+"/"+run.Id+"/resume", admin, nil)
	require.Equal(t, http.StatusConflict, refused.Status, "%s", refused.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBUSY, refused.Error().Error.Code)
	a.bringAllDo(admin, http.MethodPost, "/"+run.Id+"/stop", http.StatusOK) // Stop always works
	refused = a.request(http.MethodPost, bringAllPath, admin, nil)
	require.Equal(t, http.StatusConflict, refused.Status, "%s", refused.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBUSY, refused.Error().Error.Code)

	runCoreJobsUntilIdle(t, a, tenant.ID) // the import
	a.startBringAll(admin)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, "6", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))
	assert.Equal(t, "6", adminText(t, `SELECT count(*)::text FROM document WHERE tenant_id = $1 AND imported`, tenant.ID))
}
