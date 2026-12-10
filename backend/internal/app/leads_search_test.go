package app_test

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) leadSearch(token, id string) api.LeadSearch {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/lead-searches/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.LeadSearch
	res.JSON(&out)
	return out
}

func webResultOf(results []api.LeadWebResult, company string) *api.LeadWebResult {
	for i := range results {
		if results[i].CompanyName == company {
			return &results[i]
		}
	}
	return nil
}

func leadCompanies(list []api.JobLead) []string {
	out := []string{}
	for _, l := range list {
		out = append(out, l.CompanyName)
	}
	return out
}

// The owner's report: typing in Job leads' search box, or choosing "LinkedIn
// companion", found nothing. The list finds the words typed in the company,
// the job or the place, in any case and as part of a word, and an ad the
// companion added is under LinkedIn companion.
func TestJobLeadsFindWhatIsTypedAndWhatTheCompanionAdded(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	a.saveLead(token, map[string]any{"companyName": "Maju Foods Bhd", "title": "HR Business Partner", "location": "Petaling Jaya"})
	a.saveLead(token, map[string]any{"companyName": "Kenanga Analytics", "title": "Analytics Engineer", "location": "Kuala Lumpur"})
	a.saveLead(token, map[string]any{"companyName": "Discount 50% Sdn Bhd", "title": "Store_Manager"})
	res := a.request(http.MethodPost, "/v1/job-leads/capture", token, map[string]any{"url": "https://www.linkedin.com/jobs/view/4055555555/",
		"companyName": "Axiata Group", "title": "Payroll Lead", "location": "Kuala Lumpur"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	for q, want := range map[string][]string{
		"maju":       {"Maju Foods Bhd"},
		"ENGIN":      {"Kenanga Analytics"},
		"  payroll ": {"Axiata Group"},
		"petaling":   {"Maju Foods Bhd"},
		"kuala":      {"Axiata Group", "Kenanga Analytics"},
		"50%":        {"Discount 50% Sdn Bhd"},
		"%":          {"Discount 50% Sdn Bhd"},
		"E_m":        {"Discount 50% Sdn Bhd"},
		"s_p":        {}, // "_" is a letter, not "any letter" (which would find "Business Partner")
		"nobody":     {},
	} {
		got := a.jobLeads(token, "?q="+url.QueryEscape(q))
		assert.ElementsMatch(t, want, leadCompanies(got), "q=%q", q)
	}
	assert.Equal(t, []string{"Axiata Group"}, leadCompanies(a.jobLeads(token, "?origin=linkedin")))
	assert.Equal(t, []string{"Axiata Group"}, leadCompanies(a.jobLeads(token, "?origin=linkedin&open=true&q=lead")))
	assert.Empty(t, a.jobLeads(token, "?origin=linkedin&q=maju"))
}

// Job leads finds what is typed on JobStreet, with the company's provider
// (Find on JobStreet, 1.164.0: an ad on another site is left out, LinkedIn's
// come through the companion): direct ads only, each once, an ad saved
// already marked as a lead; only the results picked become leads (origin web).
func TestJobLeadsSearchTheInternet(t *testing.T) {
	t.Parallel()
	a, fake, logs := searchApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer, api.RoleViewer)
	owner, sourcer, viewer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleViewer].Token
	grab := a.saveLead(sourcer, map[string]any{"companyName": "Grab", "title": "Finance Manager", "url": "https://my.jobstreet.com/job/81234567?utm_source=x"})

	res := a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Finance Manager", "region": "Malaysia"})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "off until chosen: %s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADSEARCHNOTSETUP, res.Error().Error.Code)
	a.turnOnSearch(owner, 100)
	fake.answer([]map[string]string{
		{"title": "Finance Manager at Maybank", "url": "https://my.jobstreet.com/job/81230001", "content": "Maybank is hiring in Kuala Lumpur, Malaysia. Posted 2 days ago"},
		{"title": "Finance Manager at CIMB", "url": "https://www.linkedin.com/jobs/view/4012345679/", "content": "CIMB, Kuala Lumpur, Malaysia"},
		fakeAds[1], fakeAds[2], fakeAds[3], fakeAds[4],
	}, nil)

	res = a.request(http.MethodPost, "/v1/lead-searches", viewer, map[string]any{"query": "Finance Manager"})
	assert.Equal(t, http.StatusForbidden, res.Status, "searching adds leads: %s", res.Body)
	res = a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "x"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Finance Manager", "region": "Malaysia"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var search api.LeadSearch
	res.JSON(&search)
	assert.Equal(t, api.LeadSearchStatus("queued"), search.Status)
	res = a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Accountant"})
	require.Equal(t, http.StatusConflict, res.Status, "one at a time: %s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADRUNBUSY, res.Error().Error.Code)

	runCoreJobsUntilIdle(t, a, tenant.ID)
	search = a.leadSearch(sourcer, search.Id)
	require.Equal(t, api.LeadSearchStatus("done"), search.Status, "%v", search.Error)
	assert.Equal(t, api.LeadSearchProvider("tavily"), search.Provider.MustGet())
	queries := fake.searches()
	require.NotEmpty(t, queries)
	assert.Equal(t, len(queries), search.SearchCalls)
	assert.LessOrEqual(t, search.SearchCalls, 4)
	for _, q := range queries {
		assert.Contains(t, q, "Finance Manager")
	}
	assert.Equal(t, search.SearchCalls, a.searchSettings(owner).UsedThisMonth, "each search counted")
	require.NotNil(t, search.Results)
	results := *search.Results
	assert.ElementsMatch(t, []string{"Maybank", "Grab"}, []string{results[0].CompanyName, results[1].CompanyName},
		"the LinkedIn ad, the data job, the listing and the article are left out")
	require.Len(t, results, 2)
	maybank, grabAd := webResultOf(results, "Maybank"), webResultOf(results, "Grab")
	require.NotNil(t, maybank)
	require.NotNil(t, grabAd)
	assert.Equal(t, "Finance Manager", maybank.Title)
	assert.Equal(t, api.LeadPortal("jobstreet"), maybank.Portal)
	for _, q := range queries {
		assert.Contains(t, q, "jobstreet", "JobStreet only")
		assert.NotContains(t, q, "linkedin")
	}
	for _, n := range fake.resultsAsked() {
		assert.Equal(t, 10, n, "the most a provider gives for one counted search")
	}
	assert.False(t, maybank.AlreadyLead)
	assert.True(t, grabAd.AlreadyLead, "the same ad, saved before")
	assert.Equal(t, grab.Id, grabAd.LeadId.MustGet())
	assert.Len(t, a.jobLeads(sourcer, ""), 1, "nothing is saved until picked")

	res = a.request(http.MethodPost, "/v1/lead-searches/"+search.Id+"/saves", viewer, map[string]any{"resultIds": []string{maybank.Id}})
	assert.Equal(t, http.StatusForbidden, res.Status)
	res = a.request(http.MethodPost, "/v1/lead-searches/"+search.Id+"/saves", sourcer, map[string]any{"resultIds": []string{maybank.Id, grabAd.Id}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&search)
	saved := webResultOf(*search.Results, "Maybank")
	assert.True(t, saved.Saved)
	web := a.jobLeads(sourcer, "?origin=web")
	require.Len(t, web, 1)
	assert.Equal(t, "Maybank", web[0].CompanyName)
	assert.Equal(t, "Finance Manager", web[0].Title)
	assert.Equal(t, saved.LeadId.MustGet(), web[0].Id)
	assert.Len(t, a.jobLeads(sourcer, ""), 2, "the ad saved before is not copied")
	res = a.request(http.MethodPost, "/v1/lead-searches/"+search.Id+"/saves", sourcer, map[string]any{"resultIds": []string{maybank.Id}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Len(t, a.jobLeads(sourcer, ""), 2, "saving again changes nothing")

	t.Run("a provider's failure is said, without the key", func(t *testing.T) {
		fake.failWith(http.StatusInternalServerError)
		res := a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Accountant"})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var failed api.LeadSearch
		res.JSON(&failed)
		runCoreJobsUntilIdle(t, a, tenant.ID)
		failed = a.leadSearch(sourcer, failed.Id)
		assert.Equal(t, api.LeadSearchStatus("failed"), failed.Status)
		assert.Equal(t, "Tavily answered with an error (HTTP 500).", failed.Error.MustGet())
		assert.NotEmpty(t, failed.Warnings)
		mustNotHoldKey(t, "the failure", failed.Error.MustGet()+strings.Join(failed.Warnings, " "))
	})

	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT string_agg(action || changes::text, ' ') FROM audit_log WHERE tenant_id = $1`, tenant.ID).Scan(&audit))
	assert.Contains(t, audit, "lead_search.created")
	assert.Contains(t, audit, "lead_search.finished")
	assert.Contains(t, audit, `"origin": "web"`)
	mustNotHoldKey(t, "the audit", audit)
	mustNotHoldKey(t, "the log", logs.String())
	var lastErrors string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT coalesce(string_agg(coalesce(last_error, '') || payload::text, ' '), '') FROM job WHERE tenant_id = $1`, tenant.ID).Scan(&lastErrors))
	mustNotHoldKey(t, "the jobs", lastErrors)
}
