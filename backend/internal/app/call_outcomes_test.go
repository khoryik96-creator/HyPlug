package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) writeNote(token string, body map[string]any) (api.Note, *response) {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/notes", token, body)
	var n api.Note
	if res.Status == http.StatusCreated {
		res.JSON(&n)
	}
	return n, res
}

// noteAudits returns the changes of a record's note audit entries, oldest first.
func noteAudits(t *testing.T, subjectID string) []string {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(),
		`SELECT changes::text FROM audit_log WHERE entity_id = $1 AND action LIKE 'note.%' ORDER BY id`, subjectID)
	require.NoError(t, err)
	defer rows.Close()
	var out []string
	for rows.Next() {
		var c string
		require.NoError(t, rows.Scan(&c))
		out = append(out, c)
	}
	require.NoError(t, rows.Err())
	return out
}

func outcomeOf(n api.Note) string {
	if n.Outcome == nil {
		return ""
	}
	return string(*n.Outcome)
}

// A call is saved with how it ended in one tap (1.195.0): shown on the
// record's timeline, changed or taken off when the note is edited, and
// audited as the outcome only, never the note's words.
func TestACallIsSavedWithItsOutcomeInOneTap(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})

	n, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call",
		"body": "Keen on the Finance Manager role at Maju Foods, send the JD", "outcome": "interested"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	assert.Equal(t, "interested", outcomeOf(n))

	var list api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+c.Id, token, nil).JSON(&list)
	require.Len(t, list.Items, 1)
	assert.Equal(t, "interested", outcomeOf(list.Items[0]), "the timeline shows it")

	res = a.request(http.MethodPatch, "/v1/notes/"+n.Id, token, map[string]any{"version": n.Version, "outcome": "not_now"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var edited api.Note
	res.JSON(&edited)
	assert.Equal(t, "not_now", outcomeOf(edited))
	assert.Equal(t, "Keen on the Finance Manager role at Maju Foods, send the JD", edited.Body, "the words unchanged")
	assert.Greater(t, edited.Version, n.Version)

	res = a.request(http.MethodPatch, "/v1/notes/"+n.Id, token, map[string]any{"version": edited.Version, "outcome": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var cleared api.Note
	res.JSON(&cleared)
	assert.Empty(t, outcomeOf(cleared), "null takes it off")

	audits := noteAudits(t, c.Id)
	require.Len(t, audits, 3)
	assert.Contains(t, audits[0], `"outcome": "interested"`)
	assert.Contains(t, audits[1], `"outcome": {"to": "not_now", "from": "interested"}`)
	assert.Contains(t, audits[2], `"outcome": {"to": null, "from": "not_now"}`)
	for _, entry := range audits {
		assert.NotContains(t, entry, "Maju", "never the note's words")
	}

	// A call with nothing to say but how it ended: the app writes its name.
	plain, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call",
		"body": "No answer", "outcome": "no_answer"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	assert.Equal(t, "no_answer", outcomeOf(plain))
}

// Only calls have an outcome: a screening call, a call, a candidate or
// contact update call and a business development call; never a reference
// check, a client meeting, an internal interview or a plain note.
func TestOnlyCallsHaveAnOutcome(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Bhd"})
	contact := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Nurul", "lastName": "Huda"})

	for _, kind := range []string{"general", "reference", "internal_interview"} {
		_, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": kind,
			"body": "Spoke about the role", "outcome": "interested"})
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", kind, res.Body)
		assert.Contains(t, string(res.Body), "outcome", kind)
	}
	_, res := a.writeNote(token, map[string]any{"subjectType": "contact", "subjectId": contact.Id, "kind": "client_meeting",
		"body": "Met the finance team", "outcome": "interested"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	_, res = a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call",
		"body": "Spoke about the role", "outcome": "maybe"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "not an outcome")

	for _, kind := range []string{"call", "update_call"} {
		n, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": kind,
			"body": "Asked to try again next quarter", "outcome": "not_now"})
		require.Equal(t, http.StatusCreated, res.Status, "%s: %s", kind, res.Body)
		assert.Equal(t, "not_now", outcomeOf(n), kind)
	}
	for _, kind := range []string{"bd_call", "update_call"} {
		n, res := a.writeNote(token, map[string]any{"subjectType": "contact", "subjectId": contact.Id, "kind": kind,
			"body": "Left a message with her assistant", "outcome": "voicemail"})
		require.Equal(t, http.StatusCreated, res.Status, "%s: %s", kind, res.Body)
		assert.Equal(t, "voicemail", outcomeOf(n), kind)
	}

	plain, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "general", "body": "Likes Penang"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res = a.request(http.MethodPatch, "/v1/notes/"+plain.Id, token, map[string]any{"version": plain.Version, "outcome": "interested"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "a plain note has no outcome to edit")
}

// Call back offers its day to be reminded right there (1.195.0): the
// reminder is a task named for it.
func TestCallBackRemindsYouOnTheDay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	tomorrow := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 0, 1).Format(time.DateOnly)

	n, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call",
		"body": "In a meeting, asked me to ring after lunch", "outcome": "call_back", "reminders": []string{tomorrow}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var tasks api.TaskList
	a.request(http.MethodGet, "/v1/tasks", token, nil).JSON(&tasks)
	require.Len(t, tasks.Items, 1)
	assert.Equal(t, "Call back: In a meeting, asked me to ring after lunch", tasks.Items[0].Title)
	assert.Equal(t, tomorrow, tasks.Items[0].DueOn.Format(time.DateOnly))
	assert.Equal(t, n.Id, tasks.Items[0].NoteId.MustGet())

	// Changed to another outcome, the reminder is named for the note again.
	res = a.request(http.MethodPatch, "/v1/notes/"+n.Id, token, map[string]any{"version": n.Version, "outcome": "interested"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	a.request(http.MethodGet, "/v1/tasks", token, nil).JSON(&tasks)
	require.Len(t, tasks.Items, 1)
	assert.Equal(t, "Reminder: In a meeting, asked me to ring after lunch", tasks.Items[0].Title)
}

// A screening call's note keeps its outcome, and Call back's reminder, as
// any call's note does; without notes there is no note to keep them on.
func TestAScreeningCallKeepsItsOutcome(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	path := "/v1/candidates/" + c.Id + "/screening-calls"
	tomorrow := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 0, 1).Format(time.DateOnly)

	res := a.request(http.MethodPost, path, token, map[string]any{"version": c.Version, "outcome": "call_back"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "an outcome needs the call's note")
	assert.Contains(t, string(res.Body), "outcome")

	res = a.request(http.MethodPost, path, token, map[string]any{"version": c.Version, "notes": "Driving, call back tomorrow",
		"outcome": "call_back", "reminders": []string{tomorrow}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.ScreeningCallResult
	res.JSON(&got)
	var list api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+c.Id, token, nil).JSON(&list)
	require.Len(t, list.Items, 1)
	assert.Equal(t, got.NoteId.MustGet(), list.Items[0].Id)
	assert.Equal(t, "call_back", outcomeOf(list.Items[0]))
	var tasks api.TaskList
	a.request(http.MethodGet, "/v1/tasks", token, nil).JSON(&tasks)
	require.Len(t, tasks.Items, 1)
	assert.Equal(t, "Call back: Driving, call back tomorrow", tasks.Items[0].Title)
	for _, entry := range noteAudits(t, c.Id) {
		assert.NotContains(t, entry, "Driving")
	}
}

// How a sensitive call ended is part of its note: a role that may not read
// sensitive notes sees in the record's Activity that a call was added or
// its outcome changed, never which outcome.
func TestASensitiveCallsOutcomeStaysOutOfOthersActivity(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	n, res := a.writeNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "call",
		"body": "Talked through her pay and family plans", "sensitive": true, "outcome": "not_interested"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res = a.request(http.MethodPatch, "/v1/notes/"+n.Id, recruiter.Token, map[string]any{"version": n.Version, "outcome": "not_now"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	seen := func(token string) map[string]map[string]any {
		var activity api.ActivityList
		res := a.request(http.MethodGet, "/v1/activity?entityType=candidate&entityId="+c.Id, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&activity)
		out := map[string]map[string]any{}
		for _, e := range activity.Items {
			if e.Action == "note.created" || e.Action == "note.updated" {
				out[e.Action] = e.Changes
			}
		}
		require.Len(t, out, 2)
		return out
	}
	mine := seen(recruiter.Token)
	assert.Equal(t, "not_interested", mine["note.created"]["outcome"])
	assert.Equal(t, map[string]any{"from": "not_interested", "to": "not_now"}, mine["note.updated"]["outcome"])
	theirs := seen(sourcer.Token)
	assert.NotContains(t, theirs["note.created"], "outcome")
	assert.NotContains(t, theirs["note.updated"], "outcome")
	assert.Equal(t, []any{"outcome"}, theirs["note.updated"]["changed"], "that it changed is said")
}
