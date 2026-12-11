package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) leadPeople(token string, ids ...string) map[string]api.LeadPeople {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/job-leads/people", token, map[string]any{"leadIds": ids})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.LeadPeopleList
	res.JSON(&list)
	out := map[string]api.LeadPeople{}
	for _, l := range list.Items {
		out[l.LeadId] = l
	}
	return out
}

func personIDs(l api.LeadPeople) []string {
	out := []string{}
	for _, p := range l.People {
		out = append(out, p.CandidateId)
	}
	return out
}

func peopleJobs(t *testing.T, tenantID string) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = 'lead_people.find' AND status = 'pending'`, tenantID).Scan(&n))
	return n
}

// Every lead comes with the candidates who fit its ad (1.171.0): found in the
// background as the app, by meaning first and then by the ad's words, kept,
// and shown to each person as they may see them.
func TestEveryLeadComesWithTheCandidatesWhoFitIt(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	aina := a.createCandidate(owner, map[string]any{"firstName": "Aina", "currentTitle": "Senior Recruiter"})
	ben := a.createCandidate(owner, map[string]any{"firstName": "Ben", "currentTitle": "Accountant"})
	withCV(t, a, aiConn, owner, ben.Id, "Bookkeeping, ledger reconciliations and audit support.")
	fiona := a.createCandidate(recruiter, map[string]any{"firstName": "Fiona"}) // no title: found by the ad's words
	withCV(t, a, aiConn, recruiter, fiona.Id, "Interviews and offers for our engineering teams.")
	a.request(http.MethodGet, "/v1/meaning/status", owner, nil)
	readByMeaning(t, a, aiConn, tenant.ID)

	lead := a.saveLead(owner, map[string]any{"companyName": "Maju Bhd", "title": "Talent Acquisition Lead",
		"adText": "Own hiring for our engineering teams: sourcing, interviews and offers."})
	other := a.saveLead(owner, map[string]any{"companyName": "Sinar Kapital", "title": "Talent Acquisition Lead"})
	stranger := testutil.Current.NewTenant(t, api.RoleRecruiter)
	theirs := a.saveLead(stranger.Users[api.RoleRecruiter].Token, map[string]any{"companyName": "Theirs", "title": "Recruiter"})

	got := a.leadPeople(owner, lead.Id, theirs.Id)
	require.Len(t, got, 1, "another agency's lead is left out")
	assert.True(t, got[lead.Id].Finding, "found in the background")
	assert.Empty(t, got[lead.Id].People)
	assert.Equal(t, 1, peopleJobs(t, tenant.ID))
	a.leadPeople(owner, lead.Id)
	assert.Equal(t, 1, peopleJobs(t, tenant.ID), "not queued twice while it runs")

	runCoreJobsUntilIdle(t, a, tenant.ID)
	got = a.leadPeople(owner, lead.Id)
	assert.True(t, got[lead.Id].Finding, "meaning is reading the ad")
	assert.Equal(t, []string{fiona.Id}, personIDs(got[lead.Id]), "those found by the ad's words meanwhile")
	asked, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("talent acquisition lead"), Family: str("recruitment")})
	require.True(t, ok)
	require.NotNil(t, asked.Title)
	assert.Equal(t, "Talent Acquisition Lead", *asked.Title)
	assert.Contains(t, asked.Body, "sourcing, interviews and offers", "and the ad's text")
	assert.NotContains(t, asked.Body, "Maju", "never its employer")
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'lead_people.find' AND status = 'pending'`, tenant.ID)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	got = a.leadPeople(owner, lead.Id, other.Id)
	mine := got[lead.Id]
	assert.False(t, mine.Finding)
	require.NotNil(t, mine.FoundAt)
	require.Equal(t, []string{aina.Id, fiona.Id}, personIDs(mine), "by meaning first, then by the ad's words; never the accountant")
	assert.Equal(t, "Aina", mine.People[0].Name)
	title, _ := mine.People[0].CurrentTitle.Get()
	assert.Equal(t, "Senior Recruiter", title)
	require.NotNil(t, mine.People[0].Why)
	assert.Equal(t, "Senior Recruiter", *mine.People[0].Why.Title)
	assert.Nil(t, mine.People[1].Why, "by the ad's words only")
	require.NotNil(t, mine.People[1].Snippet)
	assert.Contains(t, *mine.People[1].Snippet, "[[")
	assert.True(t, got[other.Id].Finding, "a lead without an ad's text is found by its title")
	assert.Equal(t, 1, peopleJobs(t, tenant.ID), "only the other lead is queued; this one is found")

	// Each person sees only the candidates they may see, and CV text only if they may read CVs.
	var without []string
	for _, perm := range authz.PermissionsForRole(api.RoleRecruiter) {
		if perm != api.PermissionDocumentsRead {
			without = append(without, string(perm))
		}
	}
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without, "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	theirsNow := a.leadPeople(recruiter, lead.Id)[lead.Id]
	require.Equal(t, []string{fiona.Id}, personIDs(theirsNow), "Aina is the owner's, and this recruiter sees only their own")
	assert.Nil(t, theirsNow.People[0].Snippet, "no CV text without documents:read")

	// Found again a week later.
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET people_at = now() - interval '8 days', people_asked_at = NULL WHERE id = $1`, lead.Id)
	require.NoError(t, err)
	again := a.leadPeople(owner, lead.Id)[lead.Id]
	assert.True(t, again.Finding)
	assert.Equal(t, []string{aina.Id, fiona.Id}, personIDs(again), "those found before, meanwhile")
}
