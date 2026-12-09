package app_test

import (
	"context"
	"net/http"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) startSearch(token, query string) api.LeadSearch {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/lead-searches", token, map[string]any{"query": query, "region": "Malaysia"})
	require.Equal(a.t, http.StatusAccepted, res.Status, "%s", res.Body)
	var out api.LeadSearch
	res.JSON(&out)
	return out
}

// Review of 1.159.0: with the key refused, or the provider's searches used
// up, every query of a search was still counted and sent (a Lead finder run
// spent 12 of the month's searches for nothing). The first such failure ends it.
func TestARefusedKeyOrUsedUpSearchesEndTheSearching(t *testing.T) {
	t.Parallel()
	a, fake, _ := searchApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	a.turnOnSearch(owner, 100)
	for i, status := range []int{http.StatusUnauthorized, http.StatusTooManyRequests, http.StatusPaymentRequired} {
		fake.failWith(status)
		search := a.startSearch(sourcer, "Finance Manager")
		runCoreJobsUntilIdle(t, a, tenant.ID)
		search = a.leadSearch(sourcer, search.Id)
		assert.Equal(t, api.LeadSearchStatus("failed"), search.Status, "%d", status)
		assert.Equal(t, 1, search.SearchCalls, "%d: one search made and counted", status)
		assert.Len(t, fake.searches(), i+1, "%d", status)
		assert.Equal(t, i+1, a.searchSettings(owner).UsedThisMonth, "%d", status)
	}
}

// Review of 1.159.0: a search showed the provider in use when it ended, not
// the one it searched with; and a search or a run marked failed while it
// searched still had its results written onto it.
func TestASearchKeepsItsProviderAndNothingIsKeptOnOneEndedMeanwhile(t *testing.T) {
	t.Parallel()
	a, fake, _ := searchApp(t)
	ctx := context.Background()
	admin := testutil.Current.Admin
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	a.turnOnSearch(owner, 100)

	fake.answer(nil, func() {
		_, _ = admin.Exec(ctx, `UPDATE lead_search_setting SET provider = 'serper' WHERE tenant_id = $1`, tenant.ID)
	})
	search := a.startSearch(sourcer, "Finance Manager")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	search = a.leadSearch(sourcer, search.Id)
	require.Equal(t, api.LeadSearchStatus("done"), search.Status, "%v", search.Error)
	assert.Equal(t, api.LeadSearchProvider("tavily"), search.Provider.MustGet(), "the provider it searched with")
	_, err := admin.Exec(ctx, `UPDATE lead_search_setting SET provider = 'tavily' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)

	fake.answer(nil, func() {
		_, _ = admin.Exec(ctx, `UPDATE lead_search SET status = 'failed', error = 'Stopped.', finished_at = now()
			WHERE tenant_id = $1 AND status = 'running'`, tenant.ID)
	})
	search = a.startSearch(sourcer, "Finance Manager")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	search = a.leadSearch(sourcer, search.Id)
	assert.Equal(t, api.LeadSearchStatus("failed"), search.Status)
	assert.Empty(t, *search.Results)
	assert.Zero(t, countRows(t, `SELECT count(*) FROM lead_web_result WHERE search_id = $1`, search.Id))

	own := a.finderLeads(sourcer)
	require.NotEmpty(t, own)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	fake.answer(nil, func() {
		_, _ = admin.Exec(ctx, `UPDATE lead_run SET status = 'failed', error = 'Stopped.', finished_at = now()
			WHERE tenant_id = $1 AND status IN ('queued', 'running')`, tenant.ID)
	})
	run := a.startRun(sourcer, map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"},
		"portals": []string{"linkedin", "jobstreet", "company_careers"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.leadRun(sourcer, run.Id)
	assert.Equal(t, api.LeadRunStatus("failed"), run.Status)
	assert.Zero(t, countRows(t, `SELECT count(*) FROM job_lead_match WHERE run_id = $1`, run.Id), "its own leads' matches")
	assert.Zero(t, countRows(t, `SELECT count(*) FROM lead_web_result WHERE run_id = $1`, run.Id))
}

// Review of 1.159.0: a result was "already a lead" only if it was one at
// the search, and saving it made a second lead of a job saved meanwhile
// (another site's copy, or by hand). Both look at the leads as they are now.
func TestAResultSavedMeanwhileIsAlreadyALead(t *testing.T) {
	t.Parallel()
	a, fake, _ := searchApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	a.turnOnSearch(owner, 100)
	fake.answer([]map[string]string{
		{"title": "Finance Manager at Mutiara Logistik Bhd", "url": "https://www.linkedin.com/jobs/view/4012345679/", "content": "Port Klang, Malaysia"},
		{"title": "Finance Manager - Careers at Mutiara Logistik Bhd", "url": "https://careers.mutiara.example/jobs/finance-manager", "content": "Port Klang, Malaysia"},
		{"title": "Finance Manager at Kenari Pharma Sdn Bhd", "url": "https://my.jobstreet.com/job/81000002", "content": "Petaling Jaya, Malaysia"},
	}, nil)
	search := a.startSearch(sourcer, "Finance Manager")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	search = a.leadSearch(sourcer, search.Id)
	require.Equal(t, api.LeadSearchStatus("done"), search.Status, "%v", search.Error)
	require.Len(t, *search.Results, 2, "one job of one company is offered once")
	mutiara := webResultOf(*search.Results, "Mutiara Logistik Bhd")
	require.NotNil(t, mutiara)
	assert.Equal(t, "https://careers.mutiara.example/jobs/finance-manager", mutiara.Url, "the careers page is kept")
	kenari := webResultOf(*search.Results, "Kenari Pharma Sdn Bhd")
	require.NotNil(t, kenari)
	assert.False(t, kenari.AlreadyLead)

	byHand := a.saveLead(sourcer, map[string]any{"companyName": "Kenari Pharma Sdn Bhd", "title": "finance manager", "url": "https://kenari.example/jobs/1"})
	search = a.leadSearch(sourcer, search.Id)
	kenari = webResultOf(*search.Results, "Kenari Pharma Sdn Bhd")
	assert.True(t, kenari.AlreadyLead, "saved by hand since the search")
	assert.Equal(t, byHand.Id, kenari.LeadId.MustGet())

	res := a.request(http.MethodPost, "/v1/lead-searches/"+search.Id+"/saves", sourcer, map[string]any{"resultIds": []string{kenari.Id, mutiara.Id}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	leads := a.jobLeads(sourcer, "")
	assert.ElementsMatch(t, []string{"Kenari Pharma Sdn Bhd", "Mutiara Logistik Bhd"}, leadCompanies(leads), "no second Kenari lead")
}

// Review of 1.159.0: a Lead finder run and a Job leads search started at
// the same moment both started (each index covers its own table): one at a
// time now, however they are started.
func TestARunAndASearchStartedAtOnceDoNotBothStart(t *testing.T) {
	t.Parallel()
	a, _, _ := searchApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	a.turnOnSearch(owner, 1000)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	for round := range 8 {
		var wg sync.WaitGroup
		statuses := make([]int, 4)
		for i := range statuses {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if i%2 == 0 {
					statuses[i] = a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Data Engineer"}).Status
				} else {
					statuses[i] = a.request(http.MethodPost, "/v1/lead-finder/runs", sourcer, map[string]any{"candidateId": aisha.Id,
						"documentId": cv, "countries": []string{"Malaysia"}, "portals": []string{"jobstreet"}}).Status
				}
			}()
		}
		wg.Wait()
		started := 0
		for _, s := range statuses {
			if s == http.StatusAccepted {
				started++
			} else {
				assert.Equal(t, http.StatusConflict, s, "round %d", round)
			}
		}
		assert.Equal(t, 1, started, "round %d: %v", round, statuses)
		runCoreJobsUntilIdle(t, a, tenant.ID)
	}
}

// Review of 1.159.0: a Lead finder run was held after a restore with every
// outbound job, though with internet search off it reaches nothing outside;
// held, it blocked its user's next run. It is not held now, and while a
// restore holds jobs it searches only the company's own leads.
// Not parallel: the restore is the whole server's.
func TestLeadFinderSearchesNoInternetWhileARestoreHoldsJobs(t *testing.T) {
	a, fake, _ := searchApp(t)
	ctx := context.Background()
	admin := testutil.Current.Admin
	t.Cleanup(func() { _, _ = admin.Exec(context.Background(), `DELETE FROM restore_marker`) })
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	a.turnOnSearch(owner, 100)
	a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	_, err := admin.Exec(ctx, `INSERT INTO restore_marker (backup_name, source_server, destination_server, held)
		VALUES ('hiringplug-20261209-023050', '1', '2', 1)`)
	require.NoError(t, err)
	body := map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"}, "portals": []string{"jobstreet", "company_careers"}}
	run := a.startRun(sourcer, body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.leadRun(sourcer, run.Id)
	require.Equal(t, api.LeadRunStatus("done"), run.Status, "not held: %v", run.Error)
	assert.Zero(t, run.SearchCalls)
	assert.Empty(t, fake.searches(), "nothing outside while the restore holds jobs")
	assert.NotEmpty(t, *run.Results, "its own leads are searched")
	assert.Contains(t, run.Warnings, "The internet was not searched: the server was restored, and its held jobs wait for an owner in Settings › System.")

	_, err = admin.Exec(ctx, `UPDATE restore_marker SET released_at = now()`)
	require.NoError(t, err)
	run = a.startRun(sourcer, body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.leadRun(sourcer, run.Id)
	require.Equal(t, api.LeadRunStatus("done"), run.Status, "%v", run.Error)
	assert.Positive(t, run.SearchCalls, "settled: the internet is searched again")
}
