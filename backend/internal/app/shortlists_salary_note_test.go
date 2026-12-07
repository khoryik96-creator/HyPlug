package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A note on a client link that holds the candidate's salary is read on the
// job's links only by those who may see salaries; sending it counts as a
// salary shown; and only they may send one.
func TestASalaryInAClientLinkNoteStaysWithThoseWhoMaySeeIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(admin.Token, tenant.ID, map[string]map[string]any{"Siti": {}, "Wei": {}})
	withNote := func(name, note string, salary bool) map[string]any {
		p := pick(sj, name)
		p["note"], p["noteHasSalary"] = note, salary
		return p
	}
	created, _ := a.makeShortlist(admin.Token, sj.job.Id, map[string]any{"candidates": []any{
		withNote("Siti", "Expected salary: MYR 9,000 a month", true), withNote("Wei", "Strong on month-end close.", false),
	}}, http.StatusCreated)
	notes := func(token string) map[string]api.ClientShortlistCandidate {
		t.Helper()
		var list api.ClientShortlistList
		res := a.request(http.MethodGet, "/v1/jobs/"+sj.job.Id+"/client-shortlists", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&list)
		require.Len(t, list.Items, 1)
		out := map[string]api.ClientShortlistCandidate{}
		for _, c := range list.Items[0].Candidates {
			out[c.CandidateId] = c
		}
		return out
	}
	siti, wei := sj.candidates["Siti"].Id, sj.candidates["Wei"].Id
	assert.Equal(t, "Expected salary: MYR 9,000 a month", created.Shortlist.Candidates[0].Note.MustGet(), "its maker may see salaries")
	assert.Equal(t, "Expected salary: MYR 9,000 a month", notes(admin.Token)[siti].Note.MustGet())

	// The salary was shown (sent to the client), counted for whoever sent it.
	var kinds int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM salary_view WHERE tenant_id = $1 AND user_id = $2 AND kind = 'client_link' AND candidate_id = $3`, tenant.ID, admin.ID, siti).Scan(&kinds))
	assert.Equal(t, 1, kinds)

	// Recruiters may no longer see salaries: the note is left out for them, the other note is not.
	noSalary := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionCandidatesCompensationUpdate, api.PermissionPlacementsFeesRead)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": noSalary, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	got := notes(recruiter)
	assert.True(t, got[siti].Note.IsNull(), "hidden: it holds the salary")
	assert.True(t, got[siti].NoteHidden)
	assert.Equal(t, "Strong on month-end close.", got[wei].Note.MustGet())
	assert.False(t, got[wei].NoteHidden)

	// Nor may they send one with the salary.
	a.makeShortlist(recruiter, sj.job.Id, map[string]any{"candidates": []any{withNote("Wei", "Expects MYR 9,000", true)}}, http.StatusForbidden)
}

// The client's answers on a link whose maker has left the team reach the
// job's owner instead of no one.
func TestTheJobsOwnerHearsTheAnswersOnALinkWhoseMakerLeft(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin]
	sj := a.shortlistJob(recruiter, tenant.ID, map[string]map[string]any{"Siti": {}}) // the recruiter's job
	created, token := a.makeShortlist(admin.Token, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti")}}, http.StatusCreated)
	require.Equal(t, http.StatusOK, a.clientAnswer(token, created.Shortlist.Candidates[0].Id, map[string]any{"decision": "approved"}).Status)
	bell := func(tok string) []api.Notification {
		var out api.NotificationList
		res := a.request(http.MethodGet, "/v1/notifications", tok, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&out)
		return kindsOf(out, api.NotificationKindClientAnswer)
	}
	assert.Empty(t, bell(recruiter), "while its maker is on the team, only they hear")

	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE app_user SET active = false WHERE tenant_id = $1 AND id = $2`, tenant.ID, admin.ID)
	require.NoError(t, err)
	got := bell(recruiter)
	require.Len(t, got, 1, "the job's owner hears it now")
	assert.Equal(t, "Client approved "+created.Shortlist.Candidates[0].Label, got[0].Title)
}
