package app_test

import (
	"net/http"
	"testing"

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
