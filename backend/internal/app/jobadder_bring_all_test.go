package app_test

// Bring in all (1.262.0): everyone left in the JobAdder archive in one run,
// through the real API, queue and database. Made-up people only.

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// manyInJobAdder is n made-up people (ids from 1000), each with a résumé of
// their own: every fifth never active, two active at each same moment.
func manyInJobAdder(n int) *jobaddertest.Export {
	e := jobaddertest.New()
	for i := range n {
		id := fmt.Sprint(1000 + i)
		active := ""
		if i%5 != 4 {
			active = fmt.Sprintf(`,"updatedAt":"20%02d-0%d-01T00:00:00Z"`, 10+i%14, 1+(i/2)%9)
		}
		e.Candidate(id, fmt.Sprintf(`{"candidateId":%s,"firstName":"Person","lastName":"Number%d","email":"person%d@example.test"%s}`, id, i, i, active))
		e.CandidateFile(id, "9"+id, "CV "+id+".pdf", "application/pdf", append(append([]byte{}, minimalPDF...), "\n% "+id...),
			fmt.Sprintf(`{"attachmentId":9%s,"fileName":"CV %s.pdf","type":"Resume"}`, id, id))
	}
	return e
}

const bringAllPath = "/v1/jobadder/bring-all"

func (a *testApp) bringAllDo(token, method, path string, want int) api.JobadderBringRun {
	a.t.Helper()
	res := a.request(method, bringAllPath+path, token, nil)
	require.Equal(a.t, want, res.Status, "%s", res.Body)
	var run api.JobadderBringRun
	if want < 300 {
		res.JSON(&run)
	}
	return run
}

func (a *testApp) startBringAll(token string) api.JobadderBringRun {
	a.t.Helper()
	return a.bringAllDo(token, http.MethodPost, "", http.StatusAccepted)
}

func (a *testApp) bringAllNow(token string) api.JobadderBringRun {
	a.t.Helper()
	res := a.request(http.MethodGet, bringAllPath, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobadderBringAll
	res.JSON(&out)
	return out.Run.MustGet()
}

func (a *testApp) refusedBy(token, runID string) []api.JobadderBringRefused {
	a.t.Helper()
	var all []api.JobadderBringRefused
	for path := bringAllPath + "/" + runID + "/refused?limit=2"; ; {
		res := a.request(http.MethodGet, path, token, nil)
		require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
		var page api.JobadderBringRefusedList
		res.JSON(&page)
		all = append(all, page.Items...)
		if page.Next.IsNull() {
			return all
		}
		path = bringAllPath + "/" + runID + "/refused?limit=2&after=" + page.Next.MustGet()
	}
}

// counts of a run that must agree with the database: no one lost, no one twice.
func (a *testApp) bringAllAgrees(tenantID string, run api.JobadderBringRun) {
	a.t.Helper()
	assert.Equal(a.t, fmt.Sprint(run.Made+run.Joined), adminText(a.t, `SELECT count(*)::text FROM jobadder_person WHERE tenant_id = $1 AND candidate_id IS NOT NULL`, tenantID),
		"everyone counted is in HyPlug, and everyone in HyPlug counted")
	assert.Equal(a.t, fmt.Sprint(run.Refused), adminText(a.t, `SELECT count(*)::text FROM jobadder_bring_refused WHERE run_id = $1`, run.Id))
	assert.Equal(a.t, fmt.Sprint(run.FilesAdded), adminText(a.t, `SELECT count(*)::text FROM document WHERE tenant_id = $1 AND imported`, tenantID))
	assert.Equal(a.t, "0", adminText(a.t, `SELECT count(*)::text FROM (SELECT entity_id FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.brought_in'
		GROUP BY entity_id HAVING count(*) > 1) twice`, tenantID), "no one brought in twice")
}

// aloneFor is how long others' work may wait in these tests: jobs of the tests
// beside them, whatever company's, would end a slice where a test counts on it.
const aloneFor = 365 * 24 * time.Hour

// sliceOf makes a's runs do this many people a slice, on a disk with room.
func (a *testApp) sliceOf(people int) {
	a.modules.Jobadder.LimitBringAll(func(l *jobadder.BringAllLimits) {
		l.People, l.OthersFor, l.Free = people, aloneFor, func(string) int64 { return 500 << 30 }
	})
}

// oneCoreJob runs the tenant's next core job, if one is due.
func (a *testApp) oneCoreJob(tenantID string) bool {
	a.t.Helper()
	w, err := app.NewWorker(a.deps, a.modules)
	require.NoError(a.t, err)
	w.Tenant = tenantID
	found, err := w.RunOnce(context.Background())
	require.NoError(a.t, err)
	return found
}

func TestBringInAllBringsEveryoneIntoHyPlugInSlices(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(4)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	ai := newCountingAI(t, a, tenant.ID)
	res := a.request(http.MethodPost, "/v1/webhooks", owner, map[string]any{"url": "https://hooks.example.test/hyplug",
		"events": []string{"candidate.created", "candidate.updated"}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	// Someone here already, whom an archive person joins; three JobAdder records of one person.
	here := a.createCandidate(owner, map[string]any{"firstName": "Person", "lastName": "Number3", "email": "person3@example.test"})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	hooks := func() string {
		return adminText(t, `SELECT coalesce(string_agg(event || ' ' || (payload->'entity'->>'type'), ', ' ORDER BY id), '') FROM webhook_delivery WHERE tenant_id = $1`, tenant.ID)
	}
	hooksBefore := hooks()
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(11), false)
	require.NoError(t, err)
	_, err = a.importJobAdder(tenant.ID, twiceInJobAdder(), false)
	require.NoError(t, err)
	_, err = a.importJobAdder(other.ID, manyInJobAdder(2), false)
	require.NoError(t, err)

	var plan api.JobadderBringAllPlan
	res = a.request(http.MethodGet, bringAllPath+"/plan", admin, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&plan)
	assert.Equal(t, 15, plan.People)
	assert.Equal(t, 12, plan.WithResume)
	assert.Equal(t, 12, plan.NotChecked, "the Archive CV check has read none")
	assert.Equal(t, "Test admin", plan.OwnerName, "the candidates made are whose who presses")
	assert.True(t, plan.EnoughRoom)
	assert.Positive(t, plan.NeedBytes)
	assert.Positive(t, plan.Minutes)
	assert.Positive(t, plan.CvMinutes)

	run := a.startBringAll(admin)
	assert.Equal(t, api.JobadderBringRunStatus("queued"), run.Status)
	assert.Equal(t, 15, run.People)
	assert.True(t, run.StartedBy.You)

	require.True(t, a.oneCoreJob(tenant.ID))
	run = a.bringAllNow(owner)
	assert.Equal(t, api.JobadderBringRunStatus("running"), run.Status, "after a slice, seen by another owner")
	assert.Equal(t, "Test admin", run.StartedBy.Name)
	assert.False(t, run.StartedBy.You)
	assert.GreaterOrEqual(t, run.Made+run.Joined, 4)
	assert.Equal(t, 15, run.Total)
	assert.Equal(t, 15-run.Made-run.Joined, run.Left)
	assert.Positive(t, run.CvsWaiting, "their CVs wait to be read")
	a.bringAllAgrees(tenant.ID, run)

	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(admin)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, [3]int{12, 3, 0}, [3]int{run.Made, run.Joined, run.Refused},
		"ten of the eleven, Nurul once and Kamal; the one here already and Nurul's other two records joined")
	assert.Equal(t, [3]int{15, 0, 12}, [3]int{run.Total, run.Left, run.FilesAdded})
	assert.False(t, run.EndedAt.IsNull())
	a.bringAllAgrees(tenant.ID, run)
	assert.Equal(t, here.Id, adminText(t, `SELECT candidate_id FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '1003'`, tenant.ID))
	assert.Equal(t, "13", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))
	assert.Equal(t, "12", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1 AND owner_id = $2`, tenant.ID, tenant.Users[api.RoleAdmin].ID),
		"those made are whose who pressed")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, other.ID), "another company's archive is untouched")

	// Nothing paid, emailed, or sent out for each of them.
	ai.work()
	assert.Empty(t, ai.paid, "no paid AI at all")
	assert.Equal(t, 12, ai.done[api.JobKindDocumentParseCv], "their CVs were read by the free rules")
	assert.Equal(t, hooksBefore, hooks(), "the company's webhooks were not called once for each")
	assert.Empty(t, mailServer.To("admin."+tenant.ID+"@test.local"))
	assert.Zero(t, a.bringAllNow(admin).CvsWaiting, "all read")

	// The audit log: when it began and how it ended, in numbers.
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.bring_all_started' AND actor_id = $2`,
		tenant.ID, tenant.Users[api.RoleAdmin].ID))
	var said map[string]any
	require.NoError(t, json.Unmarshal([]byte(adminText(t, `SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.bring_all_finished'`, tenant.ID)), &said))
	assert.Equal(t, map[string]any{"made": 12.0, "joined": 3.0, "refused": 0.0, "filesAdded": 12.0}, said)

	res = a.request(http.MethodPost, bringAllPath, admin, nil)
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERNOTHINGTOBRING, res.Error().Error.Code)
}

func TestBringInAllIsForOwnersAndAdminsAndOneAtATime(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(100)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleViewer)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	stranger := other.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(3), false)
	require.NoError(t, err)
	_, err = a.importJobAdder(other.ID, manyInJobAdder(2), false)
	require.NoError(t, err)

	for _, token := range []string{recruiter, tenant.Users[api.RoleViewer].Token} {
		a.bringAllDo(token, http.MethodPost, "", http.StatusForbidden)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, bringAllPath, token, nil).Status)
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, bringAllPath+"/plan", token, nil).Status)
	}
	var key api.ApiKeyCreated
	a.request(http.MethodPost, "/v1/api-keys", owner, map[string]any{"name": "Ops", "role": "admin"}).JSON(&key)
	a.bringAllDo(key.Key, http.MethodPost, "", http.StatusForbidden) // no candidate would have an owner

	run := a.startBringAll(owner)
	res := a.request(http.MethodPost, bringAllPath, admin, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERBRINGALLBUSY, res.Error().Error.Code)
	assert.Equal(t, run.Id, (*res.Error().Error.Details)["runId"])
	for _, what := range []string{"pause", "resume", "stop"} {
		a.bringAllDo(recruiter, http.MethodPost, "/"+run.Id+"/"+what, http.StatusForbidden)
		a.bringAllDo(stranger, http.MethodPost, "/"+run.Id+"/"+what, http.StatusNotFound)
	}
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, bringAllPath+"/"+run.Id+"/refused", stranger, nil).Status)

	// Another company runs its own at the same time.
	theirs := a.startBringAll(stranger)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	runCoreJobsUntilIdle(t, a, other.ID)
	assert.Equal(t, 3, a.bringAllNow(owner).Made)
	assert.Equal(t, 2, a.bringAllNow(stranger).Made)
	assert.Equal(t, theirs.Id, a.bringAllNow(stranger).Id)

	// It is over: nothing to change any more. Each company keeps one unfinished run (the database says so too).
	res = a.request(http.MethodPost, bringAllPath+"/"+run.Id+"/pause", admin, nil)
	require.Equal(t, http.StatusConflict, res.Status)
	assert.Equal(t, api.ErrorCodeJOBADDERBRINGALLENDED, res.Error().Error.Code)
	const insert = `INSERT INTO jobadder_bring_run (tenant_id, started_by, runs_as, people, total) VALUES ($1, $2, $2, 1, 1)`
	_, err = testutil.Current.Admin.Exec(t.Context(), insert, tenant.ID, tenant.Users[api.RoleOwner].ID)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), insert, tenant.ID, tenant.Users[api.RoleOwner].ID)
	require.ErrorContains(t, err, "jobadder_bring_run_one_idx")
}

func TestBringInAllIsPausedGoneOnWithAndStopped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(8), false)
	require.NoError(t, err)
	run := a.startBringAll(admin)
	require.True(t, a.oneCoreJob(tenant.ID))

	paused := a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/pause", http.StatusOK)
	assert.Equal(t, api.JobadderBringRunStatus("paused"), paused.Status)
	assert.Equal(t, "Paused by Test owner.", paused.PausedMessage.MustGet())
	assert.Equal(t, 2, paused.Made)
	again := a.bringAllDo(admin, http.MethodPost, "/"+run.Id+"/pause", http.StatusOK)
	assert.Equal(t, "Test owner", again.PausedBy.MustGet().Name, "paused already: as it was")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, 2, a.bringAllNow(owner).Made, "no one more while it is paused")
	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, bringAllPath, owner, nil).Status, "a paused one is unfinished: no second")

	// The starter hears that someone else paused it; the one who did does not.
	bell := func(token string) []api.Notification {
		var list api.NotificationList
		a.request(http.MethodGet, "/v1/notifications", token, nil).JSON(&list)
		return kindsOf(list, api.NotificationKindJobadderBrought)
	}
	told := bell(admin)
	require.Len(t, told, 1)
	assert.Equal(t, "Bringing in the JobAdder archive is paused", told[0].Title)
	assert.Equal(t, "Paused by Test owner.", told[0].Detail)
	assert.Equal(t, "#/jobadder", told[0].Href)
	assert.Empty(t, bell(owner))

	// Another admin goes on with it: the rest come in as them.
	run = a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	assert.Equal(t, "Test owner", run.RunsAs.Name)
	assert.Equal(t, "Test admin", run.StartedBy.Name)
	require.True(t, a.oneCoreJob(tenant.ID))
	run = a.bringAllDo(admin, http.MethodPost, "/"+run.Id+"/stop", http.StatusOK)
	assert.Equal(t, api.JobadderBringRunStatus("stopped"), run.Status)
	assert.Equal(t, "Test admin", run.EndedBy.MustGet().Name)
	assert.Equal(t, 4, run.Made)
	assert.Equal(t, 8, run.Total, "how many it was about")
	assert.Equal(t, run.Id, a.bringAllDo(admin, http.MethodPost, "/"+run.Id+"/stop", http.StatusOK).Id, "stopped already")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner)
	assert.Equal(t, 4, run.Made, "no one more after Stop")
	a.bringAllAgrees(tenant.ID, run)
	a.bringAllDo(owner, http.MethodPost, "/"+run.Id+"/resume", http.StatusConflict)
	for user, n := range map[api.Role]string{api.RoleAdmin: "2", api.RoleOwner: "2"} {
		assert.Equal(t, n, adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1 AND owner_id = $2`, tenant.ID, tenant.Users[user].ID), user)
	}
	assert.Equal(t, "jobadder.bring_all_started,jobadder.bring_all_paused,jobadder.bring_all_resumed,jobadder.bring_all_stopped",
		adminText(t, `SELECT string_agg(action, ',' ORDER BY id) FROM audit_log WHERE tenant_id = $1 AND action LIKE 'jobadder.bring_all%'`, tenant.ID))

	// A new one brings in the rest.
	assert.Equal(t, 4, a.startBringAll(admin).People)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, [2]int{4, 0}, [2]int{a.bringAllNow(owner).Made, a.bringAllNow(owner).Left})
	told = bell(admin)
	require.NotEmpty(t, told)
	assert.Equal(t, "The JobAdder archive is in HyPlug", told[0].Title)
	assert.Equal(t, "4 new, 0 joined to someone here, 0 not brought in", told[0].Detail)
}

func TestBringInAllPausesWhenWhoeverItRunsAsMayNoLonger(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	a.sliceOf(2)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin]
	_, err := a.importJobAdder(tenant.ID, manyInJobAdder(7), false)
	require.NoError(t, err)
	a.startBringAll(admin.Token)
	require.True(t, a.oneCoreJob(tenant.ID))
	res := a.request(http.MethodPatch, "/v1/team/"+admin.ID, owner.Token, map[string]any{"active": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run := a.bringAllNow(owner.Token)
	assert.Equal(t, api.JobadderBringRunStatus("paused"), run.Status)
	assert.Equal(t, api.JobadderBringPausedWhy("access"), run.PausedWhy.MustGet())
	assert.Contains(t, run.PausedMessage.MustGet(), "Test admin can no longer sign in")
	assert.True(t, run.PausedBy.IsNull(), "by itself")
	assert.Equal(t, 2, run.Made)

	// The owner goes on with it, as themselves.
	a.bringAllDo(owner.Token, http.MethodPost, "/"+run.Id+"/resume", http.StatusOK)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.bringAllNow(owner.Token)
	assert.Equal(t, api.JobadderBringRunStatus("done"), run.Status)
	assert.Equal(t, 7, run.Made)
	a.bringAllAgrees(tenant.ID, run)

	// An admin whose role may not add candidates cannot start one.
	other := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	_, err = a.importJobAdder(other.ID, manyInJobAdder(1), false)
	require.NoError(t, err)
	a.setRole(other.Users[api.RoleOwner].Token, "admin", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleAdmin), api.PermissionCandidatesCreate),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	a.bringAllDo(other.Users[api.RoleAdmin].Token, http.MethodPost, "", http.StatusForbidden)
}
