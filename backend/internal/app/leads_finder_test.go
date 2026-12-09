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

const finderDataCV = `Aisha Tan
Senior Data Engineer, Maju Digital Sdn Bhd (2021 - now)
Built the data platform on Databricks and Snowflake; Airflow and dbt pipelines in Python and SQL.
Expected salary: RM 15,500 a month
Worked with HR stakeholders on headcount dashboards.`

// readCV adds a CV to a candidate and marks it read, with text (as the AI
// worker would).
func (a *testApp) readCV(token, candidateID, text string) string {
	a.t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "original", "CV.pdf", minimalPDF)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	id := res.Map()["id"].(string)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE document SET status = 'extracted', extracted_text = $2 WHERE id = $1`, id, text)
	require.NoError(a.t, err)
	return id
}

func (a *testApp) leadRun(token, id string) api.LeadRun {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/lead-finder/runs/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var run api.LeadRun
	res.JSON(&run)
	return run
}

func (a *testApp) startRun(token string, body map[string]any) api.LeadRun {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/lead-finder/runs", token, body)
	require.Equal(a.t, http.StatusAccepted, res.Status, "%s", res.Body)
	var run api.LeadRun
	res.JSON(&run)
	return run
}

func (a *testApp) runResults(token, runID, action string, body map[string]any) api.LeadRun {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/lead-finder/runs/"+runID+"/"+action, token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var run api.LeadRun
	res.JSON(&run)
	return run
}

func resultIDs(run api.LeadRun) []string {
	var out []string
	for _, r := range *run.Results {
		out = append(out, r.Lead.Id)
	}
	return out
}

func foundForNames(l api.JobLead) []string {
	var out []string
	for _, f := range l.FoundFor {
		out = append(out, f.Name)
	}
	return out
}

// finderLeads saves the company's own leads Lead finder looks at.
func (a *testApp) finderLeads(token string) map[string]string {
	a.t.Helper()
	out := map[string]string{}
	for key, body := range map[string]map[string]any{
		"seniorDE": {"companyName": "Maju Digital Sdn Bhd", "title": "Senior Data Engineer", "location": "Kuala Lumpur", "url": "https://my.jobstreet.com/job/81234567"},
		"hrbp":     {"companyName": "Maju Foods Bhd", "title": "HR Business Partner", "location": "Petaling Jaya", "url": "https://my.jobstreet.com/job/81234568"},
		"sgDE":     {"companyName": "Lion City Data Pte Ltd", "title": "Data Engineer", "location": "Singapore", "url": "https://sg.jobstreet.com/job/81234569"},
		"analytic": {"companyName": "Kenanga Analytics", "title": "Analytics Engineer", "location": "Kuala Lumpur", "url": "https://careers.kenanga.example/job/analytics-engineer-123"},
		"noLink":   {"companyName": "Penang Chips Sdn Bhd", "title": "Data Engineer", "location": "Penang"},
	} {
		out[key] = a.saveLead(token, body).Id
	}
	return out
}

// Lead finder finds the company's own leads that suit a candidate's CV; the
// results stay with the run until saved, and saving never copies a lead.
func TestLeadFinderFindsTheCompanysLeadsForACandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	leads := a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	ask := map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"}, "portals": []string{"jobstreet", "company_careers"},
		"targetRole": "HR Manager", "context": "Wants RM 16,000; open to hybrid"}

	run := a.startRun(sourcer, ask)
	assert.Equal(t, api.LeadRunStatus("queued"), run.Status)
	assert.Equal(t, "Aisha Tan", run.CandidateName)
	assert.Equal(t, "Wants [amount removed]; open to hybrid", *run.Input.Context, "amounts of money are left out of the notes")
	res := a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, ask)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADRUNBUSY, res.Error().Error.Code, "one run at a time")
	assert.Equal(t, run.Id, (*res.Error().Error.Details)["runId"])

	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.leadRun(sourcer, run.Id)
	require.Equal(t, api.LeadRunStatus("done"), run.Status, "%v", run.Error)
	assert.Equal(t, "Data Engineer", run.Role.MustGet(), "the CV's own kind of work, not the HR target")
	assert.Contains(t, run.Warning.MustGet(), `"HR Manager"`)
	assert.Contains(t, run.Titles, "Analytics Engineer")
	assert.Equal(t, 4, run.Looked, "the leads on the sites asked for")
	assert.ElementsMatch(t, []string{leads["seniorDE"], leads["analytic"]}, resultIDs(run), "in Malaysia, in data work, on the sites asked for")
	assert.Equal(t, 2, run.Found)
	for _, r := range *run.Results {
		assert.False(t, r.Saved)
		assert.Empty(t, r.Lead.FoundFor, "not saved: not found for anyone yet")
		assert.Contains(t, r.Why, "In Malaysia")
	}
	assert.Empty(t, a.jobLead(sourcer, leads["seniorDE"]).FoundFor)

	run = a.runResults(sourcer, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})
	saved := (*run.Results)[slicesIndex(resultIDs(run), leads["seniorDE"])]
	assert.True(t, saved.Saved)
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(saved.Lead))
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(a.jobLead(owner, leads["seniorDE"])), "seen in Job leads by others who may see her")
	assert.Len(t, a.jobLeads(owner, ""), 5, "saving made no copy")

	run = a.runResults(sourcer, run.Id, "ignores", map[string]any{"leadIds": []string{leads["analytic"]}, "ignored": true})
	assert.True(t, (*run.Results)[slicesIndex(resultIDs(run), leads["analytic"])].Ignored)

	// Again: the ignored lead is left out; saving the same lead again changes nothing.
	again := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	again = a.leadRun(sourcer, again.Id)
	assert.Equal(t, []string{leads["seniorDE"]}, resultIDs(again))
	a.runResults(sourcer, again.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(a.jobLead(sourcer, leads["seniorDE"])), "once per candidate")

	// Another candidate's result on the same ad is saved into the same lead.
	ben := a.createCandidate(sourcer, map[string]any{"firstName": "Ben", "lastName": "Lim"})
	benRun := a.startRun(sourcer, map[string]any{"candidateId": ben.Id, "documentId": a.readCV(sourcer, ben.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	a.runResults(sourcer, benRun.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})
	assert.Equal(t, []string{"Aisha Tan", "Ben Lim"}, foundForNames(a.jobLead(owner, leads["seniorDE"])))
	assert.Len(t, a.jobLeads(owner, ""), 5, "still one lead per ad")

	var list api.LeadRunList
	a.request(http.MethodGet, "/v1/lead-finder/runs?candidateId="+aisha.Id, sourcer, nil).JSON(&list)
	assert.Len(t, list.Items, 2)
	assert.Nil(t, list.Items[0].Results, "results only on one run")
}

func slicesIndex(list []string, s string) int {
	for i, x := range list {
		if x == s {
			return i
		}
	}
	return -1
}

// A recruiter who may not see a candidate cannot start a run for them, and
// sees neither the candidate's runs nor whom a lead was found for.
func TestLeadFinderRunsAreSeenOnlyByThoseWhoSeeTheCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	leads := a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	ask := map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}}

	res := a.request(http.MethodPost, "/v1/lead-finder/runs", recruiter, ask)
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)

	run := a.startRun(sourcer, ask)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	a.runResults(sourcer, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})

	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/lead-finder/runs/"+run.Id, recruiter, nil).Status)
	var list api.LeadRunList
	a.request(http.MethodGet, "/v1/lead-finder/runs", recruiter, nil).JSON(&list)
	assert.Empty(t, list.Items)
	res = a.request(http.MethodPost, "/v1/lead-finder/runs/"+run.Id+"/saves", recruiter, map[string]any{"leadIds": []string{leads["seniorDE"]}})
	assert.Equal(t, http.StatusNotFound, res.Status)
	assert.Empty(t, a.jobLead(recruiter, leads["seniorDE"]).FoundFor, "the lead, without whom it was found for")
	for _, l := range a.jobLeads(recruiter, "") {
		assert.Empty(t, l.FoundFor)
	}
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(a.jobLead(owner, leads["seniorDE"])))
}

// Only a CV the candidate sent, read, of the candidate asked for.
func TestLeadFinderReadsOnlyTheCandidatesOwnReadCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleViewer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	ben := a.createCandidate(sourcer, map[string]any{"firstName": "Ben", "lastName": "Lim"})
	bensCV := a.readCV(sourcer, ben.Id, finderDataCV)
	ask := func(doc string) map[string]any {
		return map[string]any{"candidateId": aisha.Id, "documentId": doc, "countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}}
	}

	res := a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, ask(bensCV))
	assert.Equal(t, http.StatusNotFound, res.Status, "another candidate's CV: %s", res.Body)

	formatted := a.readCV(sourcer, aisha.Id, finderDataCV)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE document SET source = 'formatted' WHERE id = $1`, formatted)
	require.NoError(t, err)
	res = a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, ask(formatted))
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADCVNOTREADABLE, res.Error().Error.Code)

	unread := a.upload("/v1/candidates/"+aisha.Id+"/documents", sourcer, "original", "CV.pdf", minimalPDF).Map()["id"].(string)
	res = a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, ask(unread))
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Contains(t, res.Error().Error.Message, "not been read")

	res = a.request(http.MethodPost, "/v1/lead-finder/runs", tenant.Users[api.RoleViewer].Token, ask(formatted))
	assert.Equal(t, http.StatusForbidden, res.Status, "viewers do not manage leads")
}

// Merging candidates: the duplicate's runs and saved results follow the one kept.
func TestLeadFinderRunsFollowAMergedCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	leads := a.finderLeads(owner)
	keep := a.createCandidate(owner, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	dup := a.createCandidate(owner, map[string]any{"firstName": "Aisha", "lastName": "Tan Mei"})
	run := a.startRun(owner, map[string]any{"candidateId": dup.Id, "documentId": a.readCV(owner, dup.Id, finderDataCV),
		"countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	a.runResults(owner, run.Id, "saves", map[string]any{"leadIds": []string{leads["seniorDE"]}})

	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", owner, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.LeadRunList
	a.request(http.MethodGet, "/v1/lead-finder/runs?candidateId="+keep.Id, owner, nil).JSON(&list)
	require.Len(t, list.Items, 1)
	assert.Equal(t, run.Id, list.Items[0].Id)
	found := a.jobLead(owner, leads["seniorDE"]).FoundFor
	require.Len(t, found, 1)
	assert.Equal(t, keep.Id, found[0].CandidateId)
}
