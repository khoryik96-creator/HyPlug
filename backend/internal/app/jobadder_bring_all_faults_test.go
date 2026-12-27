package app_test

// What goes wrong while Bring in all runs (1.262.0): people refused, files
// missing, a server killed, another batch, a full disk. Made-up people only.

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// loseFile takes an archive person's résumé off the server's disk, and gives it back.
func loseFile(t *testing.T, tenantID, jobadderID string) (back func()) {
	t.Helper()
	found := archivedAt(t, adminText(t, `SELECT f.storage_key FROM jobadder_file f JOIN jobadder_person p ON p.id = f.person_id
		WHERE p.tenant_id = $1 AND p.jobadder_id = $2`, tenantID, jobadderID))
	require.NoError(t, os.Rename(found, found+".lost"))
	return func() { require.NoError(t, os.Rename(found+".lost", found)) }
}

// archivedAt is where the server's disk keeps a stored file.
func archivedAt(t *testing.T, key string) (found string) {
	t.Helper()
	require.NoError(t, filepath.WalkDir(filesDir, func(p string, d fs.DirEntry, _ error) error {
		if d != nil && !d.IsDir() && strings.HasPrefix(d.Name(), filepath.Base(key)) {
			found = p
		}
		return nil // another test's file may be gone already
	}))
	require.NotEmpty(t, found, key)
	return found
}

func TestBringInAllKeepsThoseRefusedAndGoesOn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(3)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	// Admins here may add candidates but not change them: someone who is here already is refused.
	a.setRole(owner, "admin", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleAdmin), api.PermissionCandidatesUpdate),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	here := a.createCandidate(owner, map[string]any{"firstName": "Person", "lastName": "Number2", "email": "person2@example.test"})
	a.createCandidate(owner, map[string]any{"firstName": "Person", "lastName": "Number5", "email": "person5@example.test"})
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(9), false)
	require.NoError(t, err)
	loseFile(t, tenant.ID, "1004")         // for good
	back := loseFile(t, tenant.ID, "1007") // back before the end
	lost := archivePerson(t, tenant.ID, "1007")

	run := a.startBringAll(admin)
	for a.bringAllNow(owner).Made < 5 { // all but the last tries
		require.True(t, a.oneCoreJob(tenant.ID))
	}
	require.Equal(t, api.JobadderBringRunStatus("running"), a.bringAllNow(owner).Status)
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM jobadder_bring_refused WHERE run_id = $1 AND person_id = $2 AND failed`, run.Id, lost))
	back()
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [3]int{6, 0, 3}, [3]int{run.Made, run.Joined, run.Refused}, "one failed only the first time")
	assert.Equal(t, 9, run.Total)
	a.bringAllAgrees(tenant.ID, run)

	refused := a.refusedBy(owner, run.Id)
	require.Len(t, refused, 3, "page by page, each once")
	byName := map[string]api.JobadderBringRefused{}
	for _, r := range refused {
		byName[r.FullName] = r
	}
	r := byName["Person Number2"]
	assert.Equal(t, "Another candidate already has this email.", r.Message, "why, as Bring into HyPlug says it")
	assert.Equal(t, "CANDIDATE_DUPLICATE_EMAIL", r.Code)
	assert.Equal(t, here.Id, r.CandidateId.MustGet())
	assert.False(t, r.Failed)
	r = byName["Person Number4"]
	assert.True(t, r.Failed)
	assert.Equal(t, "One of their files is missing on the server, so they stay in the archive.", r.Message)

	// A new run tries those left again: the owner may join them.
	a.startBringAll(owner)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run2 := a.bringAllNow(owner)
	assert.Equal(t, [3]int{0, 2, 1}, [3]int{run2.Made, run2.Joined, run2.Refused})
	assert.Len(t, a.refusedBy(owner, run.Id), 3, "the first run's list stays")
}

func TestBringInAllPausesWhenManyFailOneAfterAnother(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(14), false)
	require.NoError(t, err)
	var back []func()
	for i := range 14 {
		back = append(back, loseFile(t, tenant.ID, fmt.Sprint(1000+i)))
	}
	a.startBringAll(owner)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run := a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringPausedWhy("failures"), run.PausedWhy.MustGet())
	assert.Equal(t, 10, run.Refused, "ten one after another: it is not about them")
	assert.Equal(t, 4, run.Left)
	for _, b := range back {
		b()
	}
	a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [3]int{14, 0, 0}, [3]int{run.Made, run.Joined, run.Refused}, "those who failed were tried once more")
	a.bringAllAgrees(tenant.ID, run)
}

// The server is killed (or stalls) in the middle: its job is taken over when
// its lease is over, no one is lost or brought in twice, and what is left of
// the old one does nothing more.
func TestBringInAllGoesOnAfterTheServerIsKilled(t *testing.T) {
	t.Parallel()
	a, killed := newTestApp(t), newTestApp(t)
	a.sliceOf(3)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(10), false)
	require.NoError(t, err)
	a.startBringAll(owner)

	stuck, goOn := make(chan struct{}), make(chan struct{})
	var once sync.Once
	looks := 0
	killed.modules.Jobadder.LimitBringAll(func(l *jobadder.BringAllLimits) {
		l.People, l.OthersFor = 100, aloneFor
		l.Free = func(string) int64 { // asked before each person
			if looks++; looks == 4 {
				once.Do(func() { close(stuck) })
				<-goOn
			}
			return 500 << 30
		}
	})
	worker, err := app.NewWorker(killed.deps, killed.modules)
	require.NoError(t, err)
	worker.Tenant, worker.ID = tenant.ID, "killed"
	ended := make(chan struct{})
	go func() { defer close(ended); _, _ = worker.RunOnce(context.Background()) }()
	<-stuck
	run := a.bringAllNow(owner)
	assert.Equal(t, 3, run.Made)
	a.bringAllAgrees(tenant.ID, run)
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE job SET locked_until = now() - interval '1 second'
		WHERE tenant_id = $1 AND kind = 'jobadder.bring_all' AND status = 'running'`, tenant.ID)
	require.NoError(t, err)
	require.True(t, a.oneCoreJob(tenant.ID), "taken over")
	assert.Equal(t, 6, a.bringAllNow(owner).Made)
	close(goOn)
	<-ended
	assert.Equal(t, 6, a.bringAllNow(owner).Made, "the old one writes nothing more")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [2]int{10, 10}, [2]int{run.Made, run.FilesAdded})
	a.bringAllAgrees(tenant.ID, run)
	assert.Equal(t, "10", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))
}

func TestBringInAllNeverStaysRunningWithNothingDoingIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(6), false)
	require.NoError(t, err)
	run := a.startBringAll(owner)
	require.True(t, a.oneCoreJob(tenant.ID))
	lose := func() {
		_, err := testutil.Current.Admin.Exec(t.Context(), `DELETE FROM job WHERE tenant_id = $1 AND kind = 'jobadder.bring_all'`, tenant.ID)
		require.NoError(t, err)
	}
	jobs := func() string {
		return adminText(t, `SELECT count(*)::text FROM job WHERE tenant_id = $1 AND kind = 'jobadder.bring_all' AND status = 'pending'`, tenant.ID)
	}
	lose()
	queued, err := a.modules.Jobadder.KeepBringAllGoing(t.Context(), tenant.ID) // the hourly upkeep
	require.NoError(t, err)
	assert.True(t, queued)
	queued, err = a.modules.Jobadder.KeepBringAllGoing(t.Context(), tenant.ID)
	require.NoError(t, err)
	assert.False(t, queued, "it has its job")
	assert.Equal(t, "1", jobs())
	lose()
	a.bringAllNow(owner) // or its page
	assert.Equal(t, "1", jobs())

	// A job that stops on every try pauses it, saying so; it goes on from there.
	worker, err := app.NewWorker(a.deps, a.modules)
	require.NoError(t, err)
	dead := worker.OnDead[api.JobKindJobadderBringAll]
	require.NotNil(t, dead)
	payload, err := json.Marshal(api.JobadderBringAllJob{RunId: run.Id})
	require.NoError(t, err)
	die := func() {
		require.NoError(t, database.InTx(t.Context(), a.deps.Pool, authz.System(tenant.ID), func(tx pgx.Tx) error {
			return dead(t.Context(), tx, jobqueue.Job{ID: "job_gone", TenantID: tenant.ID, Kind: api.JobKindJobadderBringAll, Payload: payload})
		}))
	}
	die()
	assert.Equal(t, api.JobadderBringRunStatus("running"), a.bringAllNow(owner).Status, "another job has it")
	lose()
	die()
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringPausedWhy("died"), run.PausedWhy.MustGet())
	a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, [2]any{api.JobadderBringRunStatus("done"), 6}, [2]any{a.bringAllNow(owner).Status, a.bringAllNow(owner).Made})
}

// A batch of 200 a colleague starts meanwhile goes first, and whoever it
// brought in is simply not there any more.
func TestBringInAllLetsABatchGoFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(9), false)
	require.NoError(t, err)
	a.startBringAll(owner)
	require.True(t, a.oneCoreJob(tenant.ID))
	left := []string{}
	for _, id := range []string{"1004", "1009", "1000", "1001", "1002", "1003", "1005", "1006", "1007", "1008"} {
		if len(left) < 3 && id != "1009" && adminText(t, `SELECT (candidate_id IS NULL)::text FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = $2`, tenant.ID, id) == "true" {
			left = append(left, archivePerson(t, tenant.ID, id))
		}
	}
	batch := a.bringBatch(recruiter, map[string]any{"personIds": left}, http.StatusAccepted)

	// The batch waits (another worker has yet to take it): the run stands aside.
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE job SET run_after = now() + interval '1 hour' WHERE tenant_id = $1 AND kind = 'jobadder.bring_batch'`, tenant.ID)
	require.NoError(t, err)
	require.True(t, a.oneCoreJob(tenant.ID))
	run := a.bringAllNow(owner)
	assert.Equal(t, 2, run.Made, "no one while the batch is under way")
	assert.Equal(t, api.JobadderBringRunWaitingFor("batch"), run.WaitingFor.MustGet())
	assert.Equal(t, api.JobadderBringRunStatus("running"), run.Status)

	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind IN ('jobadder.bring_batch', 'jobadder.bring_all')`, tenant.ID)
	require.NoError(t, err)
	require.True(t, a.oneCoreJob(tenant.ID), "the batch, ranked before the run")
	assert.Equal(t, 3, a.batchNow(recruiter, batch.Id).Made)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [4]int{6, 0, 0, 6}, [4]int{run.Made, run.Joined, run.Refused, run.Total}, "the three the batch made are no longer the run's")
	assert.Equal(t, "9", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))
}

func TestBringInAllMindsTheDiskAndTheVirusScanner(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(5), false)
	require.NoError(t, err)
	free := int64(2 << 30)
	a.modules.Jobadder.LimitBringAll(func(l *jobadder.BringAllLimits) {
		l.People, l.OthersFor, l.Free = 2, aloneFor, func(string) int64 { return free }
	})
	res := a.request(http.MethodPost, bringAllPath, owner, nil)
	require.Equal(t, http.StatusInsufficientStorage, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERBRINGALLDISKFULL, res.Error().Error.Code)
	assert.Contains(t, res.Error().Error.Message, "2.0 GB free")
	var plan api.JobadderBringAllPlan
	a.request(http.MethodGet, bringAllPath+"/plan", owner, nil).JSON(&plan)
	assert.False(t, plan.EnoughRoom)

	free = 100 << 30
	a.startBringAll(owner)
	require.True(t, a.oneCoreJob(tenant.ID))
	free = 1 << 30
	require.True(t, a.oneCoreJob(tenant.ID))
	run := a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringPausedWhy("disk"), run.PausedWhy.MustGet())
	assert.Equal(t, 2, run.Made)
	assert.Equal(t, http.StatusInsufficientStorage, a.request(http.MethodPost, bringAllPath+"/"+run.Id+"/resume", owner, nil).Status, "still full")
	free = 100 << 30
	a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)

	// The virus scanner is away: no file is kept unchecked, the run waits, then pauses.
	away := newTestApp(t, map[string]string{"HP_CLAMAV_ADDR": "127.0.0.1:9"})
	away.sliceOf(100)
	require.True(t, away.oneCoreJob(tenant.ID))
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunWaitingFor("scanner"), run.WaitingFor.MustGet())
	assert.Equal(t, [2]int{2, 0}, [2]int{run.Made, run.Refused}, "no one is refused for it")
	due := func() {
		_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'jobadder.bring_all'`, tenant.ID)
		require.NoError(t, err)
	}
	due()
	away.modules.Jobadder.LimitBringAll(func(l *jobadder.BringAllLimits) { l.GiveUp = 0 })
	require.True(t, away.oneCoreJob(tenant.ID))
	assert.Equal(t, api.JobadderBringPausedWhy("scanner"), a.bringAllNow(owner).PausedWhy.MustGet())
	a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, [2]any{api.JobadderBringRunStatus("done"), 5}, [2]any{run.Status, run.Made})
	a.bringAllAgrees(tenant.ID, run)
}

// Someone's own work never waits for a run: it ends its slice after the
// person being done when a more urgent job is ready and no slot is free.
func TestBringInAllEndsItsSliceWhenOthersWait(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	const patience = 30 * 24 * time.Hour // longer than any other test's job is due, so that only those below count
	a.modules.Jobadder.LimitBringAll(func(l *jobadder.BringAllLimits) {
		l.Slice, l.Free, l.OthersFor = 10*time.Minute, func(string) int64 { return 500 << 30 }, patience
	})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(6), false)
	require.NoError(t, err)
	a.startBringAll(owner)
	waiting := func(rank int) {
		_, err := testutil.Current.Admin.Exec(t.Context(), `INSERT INTO job (tenant_id, queue, kind, payload, priority, run_after)
			VALUES ($1, 'core', 'nobody.takes', '{}', $2, now() - interval '31 days')`, tenant.ID, rank)
		require.NoError(t, err)
	}
	outside := a.modules.OutsideJobHandlers()[api.JobKindJobadderBringAll]
	payload, err := json.Marshal(api.JobadderBringAllJob{RunId: a.bringAllNow(owner).Id})
	require.NoError(t, err)
	slice := func() error {
		return outside(t.Context(), jobqueue.Job{ID: "job_test", TenantID: tenant.ID, Kind: api.JobKindJobadderBringAll, Payload: payload, Attempts: 1})
	}
	waiting(jobqueue.RankLow)
	require.ErrorContains(t, slice(), "postponed", "its turn is over, and comes again")
	assert.Equal(t, 1, a.bringAllNow(owner).Made, "one person, then others' work")
	_, err = testutil.Current.Admin.Exec(t.Context(), `DELETE FROM job WHERE tenant_id = $1 AND kind = 'nobody.takes'`, tenant.ID)
	require.NoError(t, err)
	waiting(jobqueue.RankImport)
	require.NoError(t, slice(), "work of its own rank takes turns with it by the slice")
	assert.Equal(t, 6, a.bringAllNow(owner).Made)
	_, err = testutil.Current.Admin.Exec(t.Context(), `DELETE FROM job WHERE tenant_id = $1 AND kind = 'nobody.takes'`, tenant.ID)
	require.NoError(t, err)
}
