package app_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Owners and admins delete call notes (1.127.0): anyone's, the call's whole
// recording (its sensitive note) too; others only their own.
func TestOwnersAndAdminsDeleteAnyonesCallNotes(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner, api.RoleAdmin, api.RoleHiringManager)
	recruiter, owner, admin, manager := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token,
		tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleHiringManager].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Nurul"})
	call := func() (api.Note, []api.Note) {
		var n api.Note
		res := a.request(http.MethodPost, "/v1/notes", recruiter, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "update_call",
			"body": "Next steps: Call back on Monday", "transcript": "Still keen on the bank role."})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		res.JSON(&n)
		var list api.NoteList
		a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+c.Id, owner, nil).JSON(&list)
		return n, list.Items
	}

	n, all := call()
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodDelete, "/v1/notes/"+n.Id, manager, nil).Status, "not theirs, and no notes:manage")
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+n.Id, owner, nil).Status, "an owner: anyone's")
	recorded := 0
	for _, kept := range all {
		if kept.Kind == api.NoteKindTranscript {
			recorded++
			assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+kept.Id, admin, nil).Status, "an admin: the recorded call too")
		}
	}
	assert.Equal(t, 1, recorded, "the call's whole recording, its own note")
	n, _ = call()
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+n.Id, admin, nil).Status, "an admin: anyone's")

	var list api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+c.Id, owner, nil).JSON(&list)
	for _, left := range list.Items {
		assert.NotEqual(t, api.NoteKindUpdateCall, left.Kind, "the call notes deleted are gone")
	}
}

// A call note deleted no longer counts as a call made: on the dashboard and
// in reports, a screening call (its own record goes with its note) and an
// update call alike.
func TestADeletedCallNoteNoLongerCountsAsACall(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleOwner].Token
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Farid"})
	var screened api.ScreeningCallResult
	res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", recruiter.Token, map[string]any{"version": c.Version, "notes": "Wants regional scope"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&screened)
	var update api.Note
	res = a.request(http.MethodPost, "/v1/notes", recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "update_call", "body": "Next steps: Monday"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res.JSON(&update)
	today := "?day=" + time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly) + "&activity=calls&userId=" + recruiter.ID
	require.Len(t, a.activityItems(owner, today).Items, 2, "a screening call and an update call")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+screened.NoteId.MustGet(), owner, nil).Status)
	require.Len(t, a.activityItems(owner, today).Items, 1, "the screening call is gone with its note")
	var calls api.ScreeningCallList
	a.request(http.MethodGet, "/v1/candidates/"+c.Id+"/screening-calls", owner, nil).JSON(&calls)
	assert.Empty(t, calls.Items, "and from the candidate's calls")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+update.Id, owner, nil).Status)
	assert.Empty(t, a.activityItems(owner, today).Items)

	// A call saved with only its whole recording (Save while recording):
	// deleting that note stops it counting too.
	c = a.candidateNow(owner, c.Id)
	res = a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", recruiter.Token,
		map[string]any{"version": c.Version, "notes": "", "transcript": "So what made you look?"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var recorded api.ScreeningCallResult
	res.JSON(&recorded)
	require.True(t, recorded.NoteId.IsNull(), "no notes: the recording is its only note")
	require.Len(t, a.activityItems(owner, today).Items, 1)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+recorded.TranscriptNoteId.MustGet(), owner, nil).Status)
	assert.Empty(t, a.activityItems(owner, today).Items)
}

// A screening call removed with its note keeps its salary: the salary still
// follows it, so a call dated before it cannot replace what it set.
func TestARemovedScreeningCallStillSetsWhichSalaryIsLatest(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Aina"})
	salary := func(amount string) map[string]any {
		return map[string]any{"currentSalary": map[string]any{"amount": amount, "currency": "MYR", "period": "month"}, "expectedSalary": nil}
	}
	call := func(on, amount string, expected int) api.ScreeningCallResult {
		c = a.candidateNow(owner, c.Id)
		comp := salary(amount)
		comp["expectedVersion"] = expected
		res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", recruiter,
			map[string]any{"version": c.Version, "calledOn": on, "notes": "Salary talk", "compensation": comp})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var r api.ScreeningCallResult
		res.JSON(&r)
		return r
	}
	call("2026-12-01", "8000", 0)
	newer := call("2026-12-03", "9000", 1)
	require.True(t, newer.SalaryApplied)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+newer.NoteId.MustGet(), owner, nil).Status)

	older := call("2026-12-02", "7000", 2)
	assert.False(t, older.SalaryApplied, "the removed 3 Dec call still set the latest salary")
	assert.True(t, strings.HasPrefix(string(a.candidateNow(owner, c.Id).Compensation.MustGet().CurrentSalary.MustGet().Amount), "9000"), "the 3 Dec salary stays")

	var log api.ActivityList
	a.request(http.MethodGet, "/v1/activity?entityType=candidate&entityId="+c.Id, owner, nil).JSON(&log)
	removed := 0
	for _, e := range log.Items {
		if e.Action == "candidate.screening_call_removed" {
			removed++
		}
	}
	assert.Equal(t, 1, removed, "its removal is in the candidate's activity")
}

func (a *testApp) candidateNow(token, id string) api.Candidate {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/candidates/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var c api.Candidate
	res.JSON(&c)
	return c
}
