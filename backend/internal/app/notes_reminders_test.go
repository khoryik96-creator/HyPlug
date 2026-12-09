package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// /date in a note (1.131.0): each day picked is a task of the author's, in
// their bell that day with a link to the record; gone with the note, and
// following a merged duplicate.
func TestANotesDatesRemindItsAuthorOnTheDay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	today := time.Now().In(a.deps.Config.TimeZone)
	day := func(d int) string { return today.AddDate(0, 0, d).Format(time.DateOnly) }
	write := func(tok, subjectID string, body map[string]any) (api.Note, *response) {
		body["subjectType"], body["subjectId"] = "candidate", subjectID
		res := a.request(http.MethodPost, "/v1/notes", tok, body)
		var n api.Note
		if res.Status == http.StatusCreated {
			res.JSON(&n)
		}
		return n, res
	}
	tasks := func(tok string) []api.Task {
		var out api.TaskList
		res := a.request(http.MethodGet, "/v1/tasks", tok, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&out)
		return out.Items
	}

	n, res := write(recruiter, c.Id, map[string]any{"body": "Call back about the bank offer 📅 " + today.Format("2 Jan 2006"), "reminders": []string{day(3), day(0)}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	mine := tasks(recruiter)
	require.Len(t, mine, 2, "a task for each day")
	assert.Equal(t, day(0), mine[0].DueOn.Format(time.DateOnly))
	assert.Equal(t, "Reminder: Call back about the bank offer", mine[0].Title, "the note's first line, without its day")
	assert.Equal(t, n.Id, mine[0].NoteId.MustGet())
	assert.Equal(t, "candidate", mine[0].SubjectType.MustGet())
	assert.Equal(t, c.Id, mine[0].SubjectId.MustGet())
	assert.Equal(t, "Nurul Huda", mine[0].SubjectName.MustGet())
	assert.Empty(t, tasks(owner), "the author's own reminder")

	var bell api.NotificationList
	a.request(http.MethodGet, "/v1/notifications", recruiter, nil).JSON(&bell)
	due := slices.DeleteFunc(slices.Clone(bell.Items), func(it api.Notification) bool { return it.Kind != api.NotificationKindTask })
	require.Len(t, due, 1, "only today's, on the day")
	assert.Equal(t, "#/candidates/"+c.Id+"?tab=activity&note="+n.Id, due[0].Href, "the note itself")
	assert.Equal(t, "Due today · Nurul Huda", due[0].Detail)

	_, res = write(recruiter, c.Id, map[string]any{"body": "Too late", "reminders": []string{day(-3)}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "a day already past")
	_, res = write(recruiter, c.Id, map[string]any{"body": "Too many", "reminders": []string{day(1), day(2), day(3), day(4), day(5), day(6)}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "at most 5")
	secret, res := write(recruiter, c.Id, map[string]any{"body": "Salary talk", "sensitive": true, "reminders": []string{day(1)}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	titles := []string{}
	for _, tk := range tasks(recruiter) {
		if tk.NoteId.MustGet() == secret.Id {
			titles = append(titles, tk.Title)
		}
	}
	assert.Equal(t, []string{"Reminder: a sensitive note"}, titles, "a sensitive note's words are not shown")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+n.Id, recruiter, nil).Status)
	for _, tk := range tasks(recruiter) {
		assert.NotEqual(t, n.Id, tk.NoteId.MustGet(), "gone with the note")
	}

	dup := a.createCandidate(recruiter, map[string]any{"firstName": "Nurul", "lastName": "H."})
	_, res = write(recruiter, dup.Id, map[string]any{"body": "Ask for references", "reminders": []string{day(2)}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	keep := a.candidateNow(recruiter, c.Id)
	merged := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/merge", recruiter, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, merged.Status, "%s", merged.Body)
	for _, tk := range tasks(recruiter) {
		assert.Equal(t, c.Id, tk.SubjectId.MustGet(), "the merged duplicate's reminder follows it")
	}
}

// A record deleted for good (the Bin, after 30 days; or erased) takes its
// notes' reminders with them: their words are the note's.
func TestARecordDeletedForGoodTakesItsNotesRemindersWithIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	siti := a.createCandidate(admin, map[string]any{"firstName": "Siti"})
	tomorrow := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 0, 1).Format(time.DateOnly)
	res := a.request(http.MethodPost, "/v1/notes", admin, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "body": "Chase her references", "reminders": []string{tomorrow}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res = a.bin(admin, map[string]any{"kind": "candidate", "id": siti.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	purgeNow(t, a, tenant.ID)
	var left int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM recruiter_task WHERE subject_id = $1`, siti.Id).Scan(&left))
	assert.Zero(t, left)
}

// A reminder is a task: a role that does not see tasks (a company's own
// setting) is never reminded, so it may not set one.
func TestARoleThatSeesNoTasksSetsNoReminders(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	defaults := authz.PermissionsForRole(api.RoleSourcer)
	_, err := testutil.Current.Admin.Exec(t.Context(), `INSERT INTO role_setting (tenant_id, role, permissions, known_permissions, candidate_scope, job_candidates, updated_by)
		VALUES ($1, $2, $3, $4, 'all', true, 'synthetic-owner')`, tenant.ID, string(api.RoleSourcer), without(defaults, api.PermissionAutomationsTasksRead), defaults)
	require.NoError(t, err)
	c := a.createCandidate(sourcer, map[string]any{"firstName": "Farid"})
	tomorrow := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 0, 1).Format(time.DateOnly)
	res := a.request(http.MethodPost, "/v1/notes", sourcer, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "body": "Ping", "reminders": []string{tomorrow}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "automations.tasks:read")
	res = a.request(http.MethodPost, "/v1/notes", sourcer, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "body": "Ping"})
	assert.Equal(t, http.StatusCreated, res.Status, "a note without one, as before")
}

// Editing a note's words (1.156.0) retitles its reminders not done yet, by
// whoever edits it: the words taken out are not left on the task. A done
// reminder stays as it was ticked off; the days stay as set.
func TestEditingANoteRetitlesItsReminders(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	today := time.Now().In(a.deps.Config.TimeZone)
	day := func(d int) string { return today.AddDate(0, 0, d).Format(time.DateOnly) }
	n := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": c.Id,
		"body": "Call Siti re the 9k offer 📅 " + today.AddDate(0, 0, 2).Format("2 Jan 2006"), "reminders": []string{day(1), day(2)}})
	titles := func() map[string]string {
		var list api.TaskList
		a.request(http.MethodGet, "/v1/tasks", recruiter, nil).JSON(&list)
		out := map[string]string{}
		for _, tk := range list.Items {
			out[tk.DueOn.Format(time.DateOnly)] = tk.Title
		}
		return out
	}
	var first api.TaskList
	a.request(http.MethodGet, "/v1/tasks", recruiter, nil).JSON(&first)
	require.Len(t, first.Items, 2)
	done := first.Items[0]
	require.Equal(t, day(1), done.DueOn.Format(time.DateOnly))
	res := a.request(http.MethodPatch, "/v1/tasks/"+done.Id, recruiter, map[string]any{"done": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	a.mustEdit(owner, n, map[string]any{"body": "Call Siti about the offer 📅 " + today.AddDate(0, 0, 2).Format("2 Jan 2006")})
	got := titles()
	assert.Equal(t, "Reminder: Call Siti about the offer", got[day(2)], "the first line as edited, by whoever edits it")
	assert.Equal(t, "Reminder: Call Siti re the 9k offer", got[day(1)], "a reminder done stays as it was ticked off")
}
