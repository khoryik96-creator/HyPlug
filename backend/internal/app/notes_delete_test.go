package app_test

import (
	"net/http"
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
}
