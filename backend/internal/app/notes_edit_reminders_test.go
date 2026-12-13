package app_test

// /date when editing a note (1.184.1): a day picked in the editor reminds
// whoever edits it, as when writing one; a day the note reminds of already
// (done or not) is never set twice, a note reminds of at most 5 days in all,
// and a day taken out of its words keeps its reminder.

import (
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

// remindersOf is the note's reminders in token's tasks, by day.
func (a *testApp) remindersOf(token, noteID string) map[string]api.Task {
	a.t.Helper()
	var list api.TaskList
	res := a.request(http.MethodGet, "/v1/tasks", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	out := map[string]api.Task{}
	for _, tk := range list.Items {
		if id, err := tk.NoteId.Get(); err == nil && id == noteID {
			out[tk.DueOn.Format(time.DateOnly)] = tk
		}
	}
	return out
}

func TestEditingANoteWithDateRemindsWhoeverEditsIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	today := time.Now().In(a.deps.Config.TimeZone)
	day := func(d int) string { return today.AddDate(0, 0, d).Format(time.DateOnly) }
	mark := func(d int) string { return "📅 " + today.AddDate(0, 0, d).Format("2 Jan 2006") }
	n := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "body": "Ask Farid about his notice period"})
	require.Empty(t, a.remindersOf(recruiter, n.Id))

	n = a.mustEdit(recruiter, n, map[string]any{"body": "Ask Farid about his notice period " + mark(3), "reminders": []string{day(3)}})
	got := a.remindersOf(recruiter, n.Id)
	require.Len(t, got, 1, "the day picked while editing reminds its editor")
	assert.Equal(t, "Reminder: Ask Farid about his notice period", got[day(3)].Title, "its first line as edited, without its day")
	assert.Equal(t, c.Id, got[day(3)].SubjectId.MustGet())

	n = a.mustEdit(recruiter, n, map[string]any{"body": "Ask Farid about his notice period (one month?) " + mark(3), "reminders": []string{day(3)}})
	assert.Len(t, a.remindersOf(recruiter, n.Id), 1, "a day it reminds of already is not set again")
	res := a.request(http.MethodPatch, "/v1/tasks/"+got[day(3)].Id, recruiter, map[string]any{"done": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	n = a.mustEdit(recruiter, n, map[string]any{"body": "Ask Farid about his notice period (one month) " + mark(3), "reminders": []string{day(3)}})
	assert.Len(t, a.remindersOf(recruiter, n.Id), 1, "nor when it is done")

	// An owner editing it (notes:manage) is reminded of the day they add; the writer's day stays the writer's.
	n = a.mustEdit(owner, n, map[string]any{"body": "Ask Farid about his notice period " + mark(3) + " " + mark(5), "reminders": []string{day(3), day(5)}})
	assert.Equal(t, []string{day(5)}, daysOf(a.remindersOf(owner, n.Id)), "only the day it did not remind of, for whoever edits it")
	assert.Equal(t, []string{day(3)}, daysOf(a.remindersOf(recruiter, n.Id)))

	// Only a reminder: the note itself is as it was (its version too).
	again := a.mustEdit(recruiter, n, map[string]any{"reminders": []string{day(6)}})
	assert.Equal(t, n.Version, again.Version, "its words did not change")
	assert.Contains(t, a.remindersOf(recruiter, n.Id), day(6))

	// A day taken out of its words keeps its reminder.
	n = a.mustEdit(recruiter, again, map[string]any{"body": "Ask Farid about his notice period"})
	assert.Equal(t, []string{day(3), day(6)}, daysOf(a.remindersOf(recruiter, n.Id)), "taking the day out of the words leaves its reminder")

	// At most 5 in all: three set (days 3, 5, 6), two more may be added, not three.
	res = a.editNote(recruiter, n.Id, map[string]any{"version": n.Version, "body": "Too many", "reminders": []string{day(7), day(8), day(9)}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), `"reminders"`)
	assert.Equal(t, []string{day(3), day(6)}, daysOf(a.remindersOf(recruiter, n.Id)), "nothing kept from the refused edit")
	assert.Equal(t, "Ask Farid about his notice period", a.notesOn(recruiter, "candidate", c.Id)[0].Body)
	res = a.editNote(recruiter, n.Id, map[string]any{"version": n.Version, "reminders": []string{day(-3)}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "a day already past, as when writing one")
	n = a.mustEdit(recruiter, n, map[string]any{"reminders": []string{day(7), day(8)}})
	assert.Len(t, a.remindersOf(recruiter, n.Id), 4, "five in all with the owner's")

	// The record's Activity names the days, never the note's words.
	var activity api.ActivityList
	a.request(http.MethodGet, "/v1/activity?entityType=candidate&entityId="+c.Id, recruiter, nil).JSON(&activity)
	var days []any
	for _, e := range activity.Items {
		if e.Action == "note.updated" && e.Changes["reminders"] != nil {
			days = append(days, e.Changes["reminders"].([]any)...)
			assert.NotContains(t, e.Changes, "body")
		}
	}
	assert.ElementsMatch(t, []any{day(3), day(5), day(6), day(7), day(8)}, days)
}

// A reminder is a task: a role that does not see tasks may not set one when
// editing a note either, with the same answer as when writing one.
func TestARoleThatSeesNoTasksSetsNoRemindersWhenEditing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	defaults := authz.PermissionsForRole(api.RoleSourcer)
	_, err := testutil.Current.Admin.Exec(t.Context(), `INSERT INTO role_setting (tenant_id, role, permissions, known_permissions, candidate_scope, job_candidates, updated_by)
		VALUES ($1, $2, $3, $4, 'all', true, 'synthetic-owner')`, tenant.ID, string(api.RoleSourcer), without(defaults, api.PermissionAutomationsTasksRead), defaults)
	require.NoError(t, err)
	c := a.createCandidate(sourcer, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	n := a.mustNote(sourcer, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "body": "Ping"})
	tomorrow := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 0, 1).Format(time.DateOnly)
	res := a.editNote(sourcer, n.Id, map[string]any{"version": n.Version, "body": "Ping again", "reminders": []string{tomorrow}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "automations.tasks:read")
	assert.Equal(t, "Ping", a.notesOn(sourcer, "candidate", c.Id)[0].Body, "the edit is refused whole")
	a.mustEdit(sourcer, n, map[string]any{"body": "Ping again"}) // without one, as before
}

func daysOf(m map[string]api.Task) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	slices.Sort(out)
	return out
}
