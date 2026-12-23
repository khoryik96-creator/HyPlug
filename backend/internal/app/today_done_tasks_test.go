package app_test

import (
	"context"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) tickTask(token, id string, done bool) {
	a.t.Helper()
	res := a.request(http.MethodPatch, "/v1/tasks/"+id, token, map[string]any{"done": done})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
}

// Marked done before facts were kept (1.259.0), nothing brings a row back
// but something newer: no kind's own facts do, also those that lie ahead
// (the day an offer lapses, an interview's start).
func TestTodayRowsDoneBeforeTheirFactsWereKeptStayOff(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	for _, u := range []testutil.User{s.rec, s.mgr} {
		var stay []api.TodayKind // a lead's was never marked, and a task's row is there while the task is open
		for _, it := range a.today(u.Token, "").Items {
			if it.Kind == api.TodayKindLeadFollowUp || it.Kind == api.TodayKindTask {
				stay = append(stay, it.Kind)
				continue
			}
			todaySQL(t, `INSERT INTO today_mark (tenant_id, user_id, item_key, mark) VALUES ($1, $2, $3, 'done')`, s.tenant.ID, u.ID, it.Key)
		}
		after := a.today(u.Token, "")
		assert.ElementsMatch(t, stay, todayKinds(after), "%v", todayRows(after))
	}
}

// Put back opens a task again whatever its mark says: one put off keeps its
// Later when it is ticked off elsewhere, and in another window Later may be
// pressed on a row already done.
func TestTodayPutBackOpensATaskThatWasPutOff(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPost, "/v1/tasks", rec, map[string]any{"title": "Send the weekly report", "dueOn": time.Now().In(kualaLumpur(t)).Format(time.DateOnly)})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var task api.Task
	res.JSON(&task)
	key := "task:" + task.Id
	backInOne := func(why string) {
		t.Helper()
		archive := a.todayArchive(rec, "")
		require.Equal(t, 1, archive.Total, why)
		assert.True(t, archive.Items[0].CanPutBack, why)
		a.undoDone(rec, key)
		assert.Zero(t, a.todayArchive(rec, "").Total, why)
		assert.Equal(t, []api.TodayKind{api.TodayKindTask}, todayKinds(a.today(rec, "")), why)
		assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM recruiter_task WHERE id = $1 AND done_at IS NULL`, task.Id), why)
	}

	require.Equal(t, http.StatusOK, a.markToday(rec, key, "done").Status)
	require.Equal(t, http.StatusOK, a.markToday(rec, key, "later", "tomorrow").Status)
	backInOne("put off in another window after it was done")

	require.Equal(t, http.StatusOK, a.markToday(rec, key, "later", "tomorrow").Status)
	a.tickTask(rec, task.Id, true)
	backInOne("ticked off elsewhere while put off")

	require.Equal(t, http.StatusOK, a.markToday(rec, key, "later", "later_today").Status)
	todaySQL(t, `UPDATE today_mark SET until = now() - interval '1 day' WHERE item_key = $1`, key)
	a.tickTask(rec, task.Id, true)
	backInOne("ticked off after that time came")

	// Undo of Later alone changes nothing on the task.
	owner := tenant.Users[api.RoleOwner].Token
	changed := len(a.auditLog(owner, "?action=task.updated").Items)
	require.Equal(t, http.StatusOK, a.markToday(rec, key, "later", "tomorrow").Status)
	assert.Empty(t, a.today(rec, "").Items)
	a.undoDone(rec, key)
	assert.Len(t, a.today(rec, "").Items, 1)
	assert.Len(t, a.auditLog(owner, "?action=task.updated").Items, changed)
}

// A task's own words can name who it is about (an automation writes the
// candidate's name in them, a reminder has its note's words): done, it is a
// plain line once they are gone, or no longer the person's to see.
func TestTodayArchivesTasksNameNobodyGone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, user := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter]
	rec := user.Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Accountant"})
	apps, tasks := map[string]api.Application{}, map[string]string{}
	add := func(by, first, last string) api.Candidate {
		c := a.createCandidate(by, map[string]any{"firstName": first, "lastName": last})
		apps[first] = a.addToJob(by, job.Id, c.Id)
		var id string // as the built-in 30-day check-in makes it
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `INSERT INTO recruiter_task (tenant_id, user_id, title, due_on, application_id, automation_name)
			VALUES ($1, $2, $3, current_date, $4, '30-day check-in') RETURNING id`,
			tenant.ID, user.ID, "30-day check-in: call "+first+" "+last+" (Accountant)", apps[first].Id).Scan(&id))
		tasks[first] = id
		return c
	}
	dana := add(rec, "Dana", "Lim")
	add(rec, "Arif", "Rahman")
	add(rec, "Mei", "Tan")
	add(owner, "Farah", "Aziz")
	duplicate := add(rec, "Wei", "Jie")
	kept := a.createCandidate(rec, map[string]any{"firstName": "Wei Jie", "lastName": "Ong"})
	a.addToJob(rec, job.Id, kept.Id)
	res := a.noteWith(rec, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Asked for the notice period."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var note api.Note
	res.JSON(&note)
	todaySQL(t, `INSERT INTO recruiter_task (tenant_id, user_id, title, due_on, note_id, subject_type, subject_id, done_at)
		VALUES ($1, $2, 'Reminder: Ask Dana Lim again', current_date, $3, 'candidate', $4, now() - interval '1 minute')`, tenant.ID, user.ID, note.Id, dana.Id)
	res = a.request(http.MethodPost, "/v1/tasks", rec, map[string]any{"title": "Send the weekly report", "dueOn": "2026-12-23"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var own api.Task
	res.JSON(&own)

	for _, name := range []string{"Dana", "Mei", "Farah", "Wei"} { // from the list
		require.Equal(t, http.StatusOK, a.markToday(rec, "task:"+tasks[name], "done").Status, name)
	}
	a.tickTask(rec, tasks["Arif"], true) // elsewhere
	a.tickTask(rec, own.Id, true)

	says := func() map[string]int {
		t.Helper()
		out := map[string]int{}
		items := a.todayArchive(rec, "").Items
		for i, row := range doneRows(items) {
			require.Equal(t, items[i].Gone, items[i].Href == nil && items[i].Key != "task:"+own.Id, row)
			require.Equal(t, items[i].Gone, !items[i].CanPutBack, row)
			out[row]++
		}
		return out
	}
	named := func(name string) string {
		return "task | Task | 30-day check-in: call " + name + " (Accountant) · " + name + " | done"
	}
	const gone, report = "task | Task | A task about a record no longer in HyPlug | done", "task | Task | Send the weekly report | done"
	assert.Equal(t, map[string]int{named("Dana Lim"): 1, named("Arif Rahman"): 1, named("Mei Tan"): 1, named("Farah Aziz"): 1, named("Wei Jie"): 1,
		"task | Reminder | Reminder: Ask Dana Lim again · Dana Lim | done": 1, report: 1}, says())

	// Dana in the Bin; Arif and Mei taken off the job (still in HyPlug: who
	// it was about is kept with what was done from the list); the duplicate merged.
	require.Equal(t, http.StatusCreated, a.bin(owner, map[string]any{"kind": "candidate", "id": dana.Id}).Status)
	for _, name := range []string{"Arif", "Mei"} {
		path := "/v1/applications/" + apps[name].Id + "?version=" + strconv.Itoa(apps[name].Version)
		require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, path, rec, nil).Status, name)
	}
	require.Equal(t, http.StatusOK, a.mergeInto(owner, kept, duplicate.Id).Status)
	merged := "task | Task | 30-day check-in: call Wei Jie (Accountant) · Wei Jie Ong | done"
	want := map[string]int{gone: 2, "task | Reminder | A task about a record no longer in HyPlug | done": 1,
		named("Mei Tan"): 1, named("Farah Aziz"): 1, merged: 1, report: 1}
	assert.Equal(t, want, says())
	for _, it := range a.todayArchive(rec, "").Items {
		if it.Key == "task:"+tasks["Wei"] {
			assert.Equal(t, "#/candidates/"+kept.Id, *it.Href)
		}
	}

	// Hidden from the recruiter: their role sees only their own candidates.
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	delete(want, named("Farah Aziz"))
	want[gone] = 3
	assert.Equal(t, want, says())

	// Deleted for good: the task stays the person's, and so does the plain line.
	purgeNow(t, a, tenant.ID)
	assert.Zero(t, candidateRows(t, dana.Id))
	delete(want, "task | Reminder | A task about a record no longer in HyPlug | done") // a reminder goes with its note
	assert.Equal(t, want, says())
	assert.NotContains(t, string(a.request(http.MethodGet, "/v1/today", rec, nil).Body), "Dana Lim", "nor under Done today")

	// The company deleted, and its jobs with it: the words name them too.
	require.Equal(t, http.StatusCreated, a.bin(owner, map[string]any{"kind": "company", "id": company.Id}).Status)
	assert.Equal(t, map[string]int{gone: 5, report: 1}, says())
}
