package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Asked about a job, Bola reads what the client asked for on the calls the
// job uses as its brief, and says of a contact's calls which are tagged Job
// brief: people as labels, and nothing the role does not show.
func TestBolaReadsAJobsBrief(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	const job, notes = "job | job: Finance Manager", "notes | company: Northwind Trading Sdn Bhd | who: Mei Tan"
	call := func(token, kind, body string, more map[string]any) api.Note {
		t.Helper()
		n := map[string]any{"subjectType": "contact", "subjectId": d.mei.Id, "kind": kind, "body": body, "jobBrief": true}
		for k, v := range more {
			n[k] = v
		}
		return d.a.mustNote(token, n)
	}
	use := func(n api.Note) {
		t.Helper()
		res := d.a.request(http.MethodPut, "/v1/jobs/"+d.job.Id+"/briefs/"+n.Id, d.token, nil)
		require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	}
	of := func(token string) string {
		t.Helper()
		found, all := d.lookUp(t, token, job)
		for _, private := range []string{"Mei", "345 6789", "Ivan"} {
			assert.NotContains(t, all, private)
		}
		return found[job]
	}
	shown := func() int { return len(d.a.answers(d.token, "chat", "me")) }
	d.a.createCandidate(d.token, map[string]any{"firstName": "Ivan", "lastName": "Goh"}) // on no job

	assert.Contains(t, of(d.token), "\nJob brief: none.\n")
	meeting := call(d.token, "client_meeting", "Roles discussed: a finance manager who has closed a group's books, said Mei Tan\nNext steps: Ring her on +60 12-345 6789", nil)
	assert.Contains(t, of(d.token), "Job brief: none chosen. Calls with the client tagged Job brief, to choose from on the job's Job brief tab: 1.")
	use(meeting)
	told := of(d.token)
	assert.Contains(t, told, "\nJob brief, what the client asked for on calls: 1\n- ")
	assert.Regexp(t, `Client meeting; With: (Contact \d+); By: Test recruiter: Roles discussed: a finance manager who has closed a group's books, said Contact \d+ Next steps: Ring her on \[phone removed\]`, told)
	assert.Contains(t, told, "Description: Lead the month-end close.", "beside its description")

	secret := call(d.owner.Token, "update_call", "New needs: someone who can calm the team after a dispute", map[string]any{"sensitive": true})
	use(secret)
	assert.Contains(t, of(d.token), "calm the team", "a recruiter reads sensitive notes")

	found, _ := d.lookUp(t, d.token, notes)
	for _, text := range found {
		assert.Contains(t, text, "Client meeting, tagged Job brief; By: Test recruiter: Roles discussed")
		assert.Contains(t, text, "Note; By: Test recruiter: ", "the others without it")
	}
	assert.Len(t, found, 1)

	read := shown() // before the call marked sensitive, one answer less
	for _, need := range []string{"payroll in three countries, as Ivan Goh had", "leads a team of six"} {
		use(call(d.token, "bd_call", "Hiring needs: "+need, nil))
	}
	told = of(d.token)
	assert.Contains(t, told, "what the client asked for on calls: 4\n")
	assert.Contains(t, told, "leads a team of six")
	assert.NotContains(t, told, "closed a group's books", "only the newest are written out")
	assert.Contains(t, told, "\n(the newest 3 of 4)\n")

	role := func(version int, drop ...api.Permission) {
		t.Helper()
		d.a.setRole(d.owner.Token, "recruiter", map[string]any{"version": version, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), drop...), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	}
	role(0, api.PermissionNotesSensitiveRead)
	assert.Less(t, shown(), read, "answers that told of a call marked sensitive are gone")
	told = of(d.token)
	assert.Contains(t, told, "what the client asked for on calls: 3\n", "nor that there is one more")
	assert.Contains(t, told, "closed a group's books")
	assert.NotContains(t, told, "calm the team")
	for i, need := range []api.Permission{api.PermissionNotesRead, api.PermissionContactsRead} {
		role(i+1, need)
		assert.Equal(t, i, shown(), "of the answers so far, only one that told of no call is left")
		told = of(d.token)
		assert.Contains(t, told, "Description: Lead the month-end close.", need)
		assert.NotContains(t, told, "Job brief", need)
	}
}
