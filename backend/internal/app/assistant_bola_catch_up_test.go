package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola catches the recruiter up (1.268.0, in place of the AI assistant tab):
// the last 90 days of the candidate or the job open, with the chat's labels;
// never a name, a salary, a sensitive note or contact details, and only what
// the asker may see.
func TestBolaCatchesTheRecruiterUp(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleHiringManager)
	owner, manager := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleHiringManager]
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	r := a.catchUpRecord(c.token, tenant.ID, manager.ID)
	a.interview(http.MethodPut, "/v1/interviews/"+r.interview.Id+"/feedback", manager.Token,
		map[string]any{"recommendation": "yes", "comments": "Good on month-end close; Siti asked for RM 9,100, call 012-777 8888."}, http.StatusOK)
	leaks := []string{"Siti", "Wei", "siti.home@mail.test", "345 6789", "8,765", "900101", "lapan ribu", "pay dispute", "7,431", "9,100", "777 8888"}

	seen := c.ask(map[string]any{"question": "Catch me up", "candidateId": r.siti.Id}, "Done.")
	siti := seen.label(r.siti.Id)
	require.NotEmpty(t, siti)
	assert.Contains(t, seen.section(assistant.CatchUpTitle), "The last 90 days of "+siti+" follow")
	assert.Contains(t, seen.section(assistant.CatchUpTitle), "Read: 1 note, 1 call, 1 interview, 3 stage moves, 1 open task.")
	for _, kept := range []string{
		"Keen on the finance role", "Prefers a hybrid arrangement", "Good on month-end close",
		siti + " for Finance Manager at Maju Bhd moved from Submitted to the client to Interview",
	} {
		assert.Contains(t, seen.all, kept)
	}
	for _, leak := range leaks {
		assert.NotContains(t, seen.all, leak)
	}

	about := c.ask(map[string]any{"question": "Is she a fit for a finance role?", "candidateId": r.siti.Id}, "Yes.")
	assert.Empty(t, about.section(assistant.CatchUpTitle), "her history only when it is asked for")

	a.mustNote(c.token, map[string]any{"subjectType": "job", "subjectId": r.sj.job.Id, "kind": "client_meeting",
		"body": "Aisyah wants Siti Tan and Wei Tan met this week; budget RM 12,000."})
	onJob := map[string]any{"type": "job", "id": r.sj.job.Id}
	job := c.ask(map[string]any{"question": "Catch me up on this job", "onScreen": onJob}, "Done.")
	wei := job.label(r.sj.candidates["Wei"].Id)
	require.NotEmpty(t, wei)
	assert.Equal(t, siti, job.label(r.siti.Id), "the same label all through the chat")
	assert.Contains(t, job.section(assistant.CatchUpTitle), "The last 90 days of the job open on their screen follow")
	assert.Regexp(t, `wants `+siti+` and `+wei+` met this week|wants `+wei+` and `+siti+` met this week`, job.all)
	assert.Contains(t, job.all, "the client approved "+wei)
	for _, leak := range append(leaks, "12,000", "888 7777") {
		assert.NotContains(t, job.all, leak)
	}

	// Without notes:read the notes are not read, and it says so.
	a.setRole(owner, "recruiter", map[string]any{
		"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesRead), "candidateScope": "all", "jobCandidates": true,
	}, http.StatusOK)
	hidden := c.ask(map[string]any{"question": "Catch me up", "candidateId": r.siti.Id}, "Done.")
	assert.NotContains(t, hidden.all, "Keen on the finance role")
	assert.Contains(t, hidden.all, "(not read: the recruiter may not see these")

	// A candidate out of their scope is not read at all, whatever the address says.
	a.setRole(owner, "recruiter", map[string]any{
		"version": 1, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false,
	}, http.StatusOK)
	theirs := a.createCandidate(owner, map[string]any{"firstName": "Farah", "lastName": "Aziz"})
	a.mustNote(owner, map[string]any{"subjectType": "candidate", "subjectId": theirs.Id, "body": "Only wants a role in Penang"})
	require.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/candidates/"+theirs.Id, c.token, nil).Status)
	gone := c.ask(map[string]any{"question": "Catch me up", "candidateId": theirs.Id}, "Done.")
	assert.Empty(t, gone.label(theirs.Id))
	assert.NotContains(t, gone.all, "Penang")
}
