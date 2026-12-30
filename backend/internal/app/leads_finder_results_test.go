package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func leadIDs(list []api.JobLead) []string {
	out := make([]string, len(list))
	for i, l := range list {
		out[i] = l.Id
	}
	return out
}

// Job leads › Found for: the leads saved for one candidate, for those who may
// see that candidate (nothing for others).
func TestJobLeadsFoundForACandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	leads := a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	run := a.startRun(sourcer, map[string]any{"candidateId": aisha.Id, "documentId": a.readCV(sourcer, aisha.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet", "company_careers"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.ElementsMatch(t, []string{leads["seniorDE"], leads["analytic"]}, resultIDs(a.leadRun(sourcer, run.Id)))
	assert.Empty(t, a.jobLeads(owner, "?candidateId="+aisha.Id), "results not saved are not found for her")

	a.runResults(sourcer, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})
	assert.Equal(t, []string{leads["seniorDE"]}, leadIDs(a.jobLeads(owner, "?candidateId="+aisha.Id)), "only the lead saved for her")
	assert.Len(t, a.jobLeads(owner, ""), 5, "without the filter: every lead")
	assert.Empty(t, a.jobLeads(recruiter, "?candidateId="+aisha.Id), "a recruiter who may not see her learns nothing")
}

// Ignoring a result saved for the candidate unsaves it: the lead is no longer
// found for them (and stays out of their later runs).
func TestIgnoringASavedResultUnsavesIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	leads := a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	ask := map[string]any{"candidateId": aisha.Id, "documentId": a.readCV(sourcer, aisha.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}}
	run := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	a.runResults(sourcer, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})
	require.Equal(t, []string{"Aisha Tan"}, foundForNames(a.jobLead(sourcer, leads["seniorDE"])))

	got := a.runResults(sourcer, run.Id, "ignores", map[string]any{"leadIds": []string{leads["seniorDE"]}, "ignored": true})
	result := (*got.Results)[slicesIndex(resultIDs(got), leads["seniorDE"])]
	assert.True(t, result.Ignored)
	assert.False(t, result.Saved, "saved or ignored, not both")
	assert.Empty(t, foundForNames(a.jobLead(sourcer, leads["seniorDE"])), "no longer found for her")
	assert.Empty(t, a.jobLeads(sourcer, "?candidateId="+aisha.Id))
	var actions []string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT coalesce(array_agg(action ORDER BY id), '{}') FROM audit_log WHERE tenant_id = $1 AND entity_id = $2`, tenant.ID, leads["seniorDE"]).Scan(&actions))
	assert.Contains(t, actions, "job_lead.found_for_removed")

	// Saving it again (from this run or a later one) takes the ignore back.
	got = a.runResults(sourcer, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})
	result = (*got.Results)[slicesIndex(resultIDs(got), leads["seniorDE"])]
	assert.True(t, result.Saved)
	assert.False(t, result.Ignored)
	again := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Contains(t, resultIDs(a.leadRun(sourcer, again.Id)), leads["seniorDE"], "saved for her: not left out of her runs")
}

// A search whose job fails for good ends its run as failed, so its user can
// start another; a CV in the bin is refused at the start (the bin hides it).
func TestALeadFinderSearchThatDiesFreesItsUser(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	ask := map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}}
	run := a.startRun(sourcer, ask)
	busy := a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, ask)
	require.Equal(t, http.StatusConflict, busy.Status, "%s", busy.Body)

	// Its last try fails (what it asked cannot be read), so the job dies.
	ctx := context.Background()
	var input []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT input FROM lead_run WHERE id = $1`, run.Id).Scan(&input))
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE lead_run SET input = '[]'::jsonb WHERE id = $1`, run.Id)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET attempts = max_attempts - 1 WHERE tenant_id = $1 AND kind = 'lead_run.search'`, tenant.ID)
	require.NoError(t, err)
	w, err := app.NewWorker(a.deps, a.modules)
	require.NoError(t, err)
	w.Tenant = tenant.ID
	ran, err := w.RunOnce(ctx)
	require.NoError(t, err)
	require.True(t, ran)
	var status string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT status FROM job WHERE tenant_id = $1 AND kind = 'lead_run.search'`, tenant.ID).Scan(&status))
	require.Equal(t, "dead", status)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE lead_run SET input = $2 WHERE id = $1`, run.Id, input)
	require.NoError(t, err)

	run = a.leadRun(sourcer, run.Id)
	assert.Equal(t, api.LeadRunStatus("failed"), run.Status)
	assert.Equal(t, "The search stopped before it finished. Try again.", run.Error.MustGet())
	a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE document SET binned_at = now(), is_main = false WHERE id = $1`, cv) // as the retention rules bin it
	require.NoError(t, err)
	res := a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, ask)
	assert.Equal(t, http.StatusNotFound, res.Status, "a CV in the bin is hidden, so refused as gone: %s", res.Body)
}

// Merging candidates moves the duplicate's runs and saved results even when
// the person merging may not see Lead finder (candidates:merge without
// leads:read): otherwise they were deleted with the duplicate.
func TestMergingCandidatesKeepsRunsTheMergerCannotSee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	perms := slices.DeleteFunc(authz.PermissionsForRole(api.RoleRecruiter), func(p api.Permission) bool { return p == "leads:read" || p == "leads:manage" })
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": false}, http.StatusOK)
	leads := a.finderLeads(owner)
	keep := a.createCandidate(owner, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	dup := a.createCandidate(owner, map[string]any{"firstName": "Aisha", "lastName": "Tan Mei"})
	run := a.startRun(owner, map[string]any{"candidateId": dup.Id, "documentId": a.readCV(owner, dup.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	a.runResults(owner, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})

	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", recruiter, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.LeadRunList
	a.request(http.MethodGet, "/v1/lead-finder/runs?candidateId="+keep.Id, owner, nil).JSON(&list)
	require.Len(t, list.Items, 1, "the run was moved, not deleted with the duplicate")
	assert.Equal(t, run.Id, list.Items[0].Id)
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(a.jobLead(owner, leads["seniorDE"])))
}

// A candidate in the Bin: their runs are not listed or opened, as the leads
// found for them are not, until they are put back.
func TestLeadFinderLeavesOutRunsOfABinnedCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	aisha := a.createCandidate(owner, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	ben := a.createCandidate(owner, map[string]any{"firstName": "Ben", "lastName": "Lim"})
	kept := a.startRun(owner, map[string]any{"candidateId": ben.Id, "documentId": a.readCV(owner, ben.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	binned := a.startRun(owner, map[string]any{"candidateId": aisha.Id, "documentId": a.readCV(owner, aisha.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)

	res := a.bin(owner, map[string]any{"kind": "candidate", "id": aisha.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var list api.LeadRunList
	a.request(http.MethodGet, "/v1/lead-finder/runs", owner, nil).JSON(&list)
	require.Len(t, list.Items, 1, "the newest run's candidate is in the Bin")
	assert.Equal(t, kept.Id, list.Items[0].Id)
	assert.Equal(t, "Ben Lim", list.Items[0].CandidateName)
	a.request(http.MethodGet, "/v1/lead-finder/runs?candidateId="+aisha.Id, owner, nil).JSON(&list)
	assert.Empty(t, list.Items)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/lead-finder/runs/"+binned.Id, owner, nil).Status)
}

// Ignoring is for the candidate, not the run: each of their runs shows a lead
// ignored in one, and taking it back in any run takes it back in all of them.
func TestIgnoringAResultIsForTheCandidateInEachRun(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	leads := a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	ask := map[string]any{"candidateId": aisha.Id, "documentId": a.readCV(sourcer, aisha.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}}
	first := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	second := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	lead := leads["seniorDE"]
	require.Contains(t, resultIDs(a.leadRun(sourcer, first.Id)), lead)
	require.Contains(t, resultIDs(a.leadRun(sourcer, second.Id)), lead)
	ignored := func(run api.LeadRun) bool {
		t.Helper()
		return (*run.Results)[slicesIndex(resultIDs(run), lead)].Ignored
	}

	a.runResults(sourcer, first.Id, "ignores", map[string]any{"leadIds": []string{lead}, "ignored": true})
	assert.True(t, ignored(a.leadRun(sourcer, second.Id)), "ignored in her first run: shown so in the second")
	a.runResults(sourcer, second.Id, "ignores", map[string]any{"leadIds": []string{lead}, "ignored": true})

	got := a.runResults(sourcer, second.Id, "ignores", map[string]any{"leadIds": []string{lead}, "ignored": false})
	assert.False(t, ignored(got))
	assert.False(t, ignored(a.leadRun(sourcer, first.Id)), "taken back in every run of hers")
	third := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Contains(t, resultIDs(a.leadRun(sourcer, third.Id)), lead, "no longer left out of her runs")
}

// Deleting a candidate or a lead (cascading to their results), and taking a
// save or an ignore back in all a candidate's runs, find the results through
// an index, not by reading every result the company has.
func TestLeadFinderResultsAreIndexedByCandidateAndLead(t *testing.T) {
	t.Parallel()
	for _, columns := range [][]string{{"tenant_id", "candidate_id"}, {"lead_id"}} {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `
			SELECT count(*) FROM pg_index i
			WHERE i.indrelid = 'job_lead_match'::regclass AND i.indpred IS NULL
			  AND (SELECT array_agg(a.attname::text ORDER BY k.n) FROM unnest((i.indkey::int2[])[0:cardinality($1::text[]) - 1]) WITH ORDINALITY k(attnum, n)
			       JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum) = $1::text[]`, columns).Scan(&n))
		assert.Positive(t, n, "an index (not partial) that starts with %v", columns)
	}
}
