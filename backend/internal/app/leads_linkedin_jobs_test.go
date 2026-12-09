package app_test

import (
	"fmt"
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A job read by the LinkedIn companion's job search (synthetic: invented companies and ids).
func liJob(id, company, title string) map[string]any {
	return map[string]any{"url": "https://www.linkedin.com/jobs/view/" + id + "/", "companyName": company, "title": title,
		"location": "Kuala Lumpur, Malaysia", "postedAt": "2026-12-01T00:00:00Z", "adText": "Lead the month-end close."}
}

func (a *testApp) captureMany(token string, items ...map[string]any) api.JobLeadCaptureOutcome {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/job-leads/capture-batch", token, map[string]any{"items": items})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobLeadCaptureOutcome
	res.JSON(&out)
	return out
}

func (a *testApp) knownLeads(token string, items ...map[string]any) []api.JobLeadKnown {
	a.t.Helper()
	asked := make([]map[string]any, len(items)) // what a job search row is looked up by
	for i, it := range items {
		asked[i] = map[string]any{"url": it["url"], "companyName": it["companyName"], "title": it["title"]}
	}
	res := a.request(http.MethodPost, "/v1/job-leads/known", token, map[string]any{"items": asked})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobLeadKnownList
	res.JSON(&out)
	return out.Items
}

// The owner's complaint ("when i select linkedin companion, or if i type
// anything, i dont get any hits"): the jobs a recruiter picks from a LinkedIn
// job search are saved from LinkedIn, so Came from: LinkedIn companion lists
// them, and words typed find them by company or title, in any letter case
// and from part of a word.
func TestPickedLinkedInJobsAreFoundInJobLeads(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	a.saveLead(token, map[string]any{"companyName": "Contoh Logistik", "title": "Warehouse Lead"}) // saved by hand

	out := a.captureMany(token, liJob("4100000001", "Maju Foods Bhd", "Finance Manager"), liJob("4100000002", "Sinar Kapital", "Senior Accountant"))
	assert.Equal(t, 2, out.Created)
	assert.Equal(t, 0, out.Already)

	linkedin := a.jobLeads(token, "?origin=linkedin")
	require.Len(t, linkedin, 2)
	for _, l := range linkedin {
		assert.Equal(t, api.LeadOrigin("linkedin"), l.Origin)
		assert.Equal(t, api.LeadPortal("linkedin"), l.Portal.MustGet())
	}
	for q, want := range map[string]string{"maju": "Maju Foods Bhd", "FINANCE": "Maju Foods Bhd", "nior acc": "Sinar Kapital", "kapital": "Sinar Kapital"} {
		got := a.jobLeads(token, "?origin=linkedin&q="+url.QueryEscape(q))
		require.Len(t, got, 1, "q=%s", q)
		assert.Equal(t, want, got[0].CompanyName, "q=%s", q)
	}
	assert.Empty(t, a.jobLeads(token, "?origin=linkedin&q=logistik"), "a lead saved by hand is not from LinkedIn")
	assert.Len(t, a.jobLeads(token, "?q=logistik"), 1)

	lead := a.jobLead(token, out.Items[0].JobLeadId)
	assert.Equal(t, "Lead the month-end close.", lead.Ad.MustGet().Text, "a text sent with a pick is kept (HyPlug's page sends none: a card's summary is not the ad)")
	assert.Equal(t, "https://www.linkedin.com/jobs/view/4100000001/", lead.Url.MustGet())
}

// Each job read is marked: the same ad in Leads already (by its LinkedIn job
// id, however the address is written), another ad of the same company and
// title, or new. Saving takes only what was picked, adds no job twice, and
// says what became of each.
func TestSavingPickedLinkedInJobs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleViewer)
	token := tenant.Users[api.RoleSourcer].Token
	byHand := a.saveLead(token, map[string]any{"companyName": "Maju  Foods Bhd", "title": "Finance manager",
		"url": "https://www.linkedin.com/jobs/view/finance-manager-at-maju-4200000001?trk=x"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPost, "/v1/job-leads/capture", token, map[string]any{"url": byHand.Url.MustGet(),
		"companyName": "Maju Foods Bhd", "title": "Finance Manager", "adText": "The full ad, read from its own page."}).Status)
	careers := a.saveLead(token, map[string]any{"companyName": "Sinar Kapital", "title": "Payroll Executive", "url": "https://sinar.example/jobs/9"})

	reads := []map[string]any{
		liJob("4200000001", "Maju Foods Bhd", "Finance Manager"),     // the same ad
		liJob("4200000002", "SINAR KAPITAL", "Payroll  Executive"),   // the same job, another ad
		liJob("4200000003", "Sinar Kapital", "Head of Tax"),          // new
		{"url": "not a link", "companyName": "", "title": "Analyst"}, // unreadable: never known
	}
	known := a.knownLeads(token, reads...)
	require.Len(t, known, 4)
	assert.Equal(t, byHand.Id, known[0].JobLeadId.MustGet())
	assert.Equal(t, api.JobLeadKnownMatch("url"), known[0].By.MustGet())
	assert.Equal(t, careers.Id, known[1].JobLeadId.MustGet())
	assert.Equal(t, api.JobLeadKnownMatch("company_title"), known[1].By.MustGet())
	assert.True(t, known[2].JobLeadId.IsNull())
	assert.True(t, known[3].JobLeadId.IsNull())

	out := a.captureMany(token, reads[0], reads[1], reads[2], reads[2])
	assert.Equal(t, 1, out.Created)
	assert.Equal(t, 3, out.Already)
	assert.Equal(t, byHand.Id, out.Items[0].JobLeadId)
	assert.Equal(t, api.JobLeadKnownMatch("url"), out.Items[0].Already.MustGet())
	assert.Equal(t, careers.Id, out.Items[1].JobLeadId, "the same company and title is not added again")
	assert.Equal(t, api.JobLeadKnownMatch("company_title"), out.Items[1].Already.MustGet())
	assert.True(t, out.Items[2].Created)
	assert.True(t, out.Items[2].Already.IsNull())
	assert.Equal(t, out.Items[2].JobLeadId, out.Items[3].JobLeadId, "picked twice, saved once")
	assert.Len(t, a.jobLeads(token, ""), 3, "two before, one new: nothing that was not picked")
	filled := a.jobLead(token, byHand.Id)
	assert.Equal(t, api.LeadOrigin("manual"), filled.Origin, "how it came in stays")
	assert.Equal(t, "Kuala Lumpur, Malaysia", filled.Location.MustGet(), "the details it lacked")
	assert.Equal(t, "The full ad, read from its own page.", filled.Ad.MustGet().Text, "a search's summary never replaces an ad's text")

	var changes map[string]any
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT changes FROM audit_log
		WHERE tenant_id = $1 AND action = 'job_lead.captured' AND entity_id = $2`, tenant.ID, out.Items[2].JobLeadId).Scan(&changes))
	assert.Equal(t, map[string]any{"created": true, "origin": "linkedin", "adText": true, "batch": true}, changes, "ids and flags only")

	res := a.request(http.MethodPost, "/v1/job-leads/capture-batch", token, map[string]any{"items": []map[string]any{reads[2],
		{"url": "javascript:alert(1)", "companyName": "Sinar Kapital", "title": "Analyst"}}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"items.1.url"}, fieldNames(t, res.Error()))
	assert.Len(t, a.jobLeads(token, ""), 3, "one bad job saves none")

	many := make([]map[string]any, 101)
	for i := range many {
		many[i] = liJob(fmt.Sprintf("43%08d", i), "Maju Foods Bhd", fmt.Sprintf("Role %d", i))
	}
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/job-leads/capture-batch", token, map[string]any{"items": many}).Status)
	assert.Equal(t, 100, a.captureMany(token, many[:100]...).Created, "up to 100 in one save")

	viewer := tenant.Users[api.RoleViewer].Token
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/job-leads/capture-batch", viewer, map[string]any{"items": reads[:1]}).Status)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.True(t, a.knownLeads(other, reads[0])[0].JobLeadId.IsNull(), "another company's leads are its own")
}

// A lead's company and title match whatever kind of space they were saved
// with (a tab, a non-breaking or an ideographic space), as Go compares them;
// and two picked ads of one job in the same save make one lead.
func TestPickedLinkedInJobsMatchTitlesWithAnySpace(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	saved := a.saveLead(token, map[string]any{"companyName": "Maju Foods Bhd", "title": "Finance Manager", "url": "https://maju.example/jobs/1"})
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE job_lead SET company_name = E'\tMaju Foods Bhd', title = E'Finance　Manager '
		WHERE tenant_id = $1 AND id = $2`, tenant.ID, saved.Id) // as a source or an older save might have kept it
	require.NoError(t, err)

	read := liJob("4300000001", "Maju Foods Bhd", "Finance Manager")
	known := a.knownLeads(token, read)
	assert.Equal(t, saved.Id, known[0].JobLeadId.MustGet())
	assert.Equal(t, api.JobLeadKnownMatch("company_title"), known[0].By.MustGet())
	out := a.captureMany(token, read, liJob("4300000002", "Sinar Kapital", "Tax Lead"), liJob("4300000003", "sinar  kapital", "TAX LEAD"))
	assert.Equal(t, saved.Id, out.Items[0].JobLeadId, "not saved again")
	assert.Equal(t, api.JobLeadKnownMatch("company_title"), out.Items[0].Already.MustGet())
	assert.True(t, out.Items[1].Created)
	assert.Equal(t, out.Items[1].JobLeadId, out.Items[2].JobLeadId, "two ads of one job picked together: one lead")
	assert.Equal(t, api.JobLeadKnownMatch("company_title"), out.Items[2].Already.MustGet())
	assert.Equal(t, 1, out.Created)
	assert.Len(t, a.jobLeads(token, ""), 2)
}
