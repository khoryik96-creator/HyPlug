package app_test

import (
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) jobLead(token, id string) api.JobLead {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/job-leads/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var lead api.JobLead
	res.JSON(&lead)
	return lead
}

func (a *testApp) saveLead(token string, body map[string]any) api.JobLead {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/job-leads", token, body)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var lead api.JobLead
	res.JSON(&lead)
	return lead
}

// The rule naming an ad is the same in Go (new leads) and in the database
// (the migration giving the leads saved before it their key).
func TestURLKeyAgreesWithTheDatabase(t *testing.T) {
	t.Parallel()
	for _, address := range []string{
		"https://www.linkedin.com/jobs/view/4012345678/",
		"https://my.linkedin.com/jobs/view/hr-business-partner-at-maju-4012345678?trk=public",
		"http://sg.linkedin.com/jobs/view/4012345678#top",
		"https://www.linkedin.com/jobs/search/?keywords=hr&currentJobId=4012345678&origin=JOBS",
		"https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678",
		"https://www.linkedin.com/jobs/?currentJobId=x&currentJobId=77",
		"https://www.linkedin.com/company/maju/jobs/",
		"https://my.jobstreet.com/job/81234567?type=standout&utm_source=fb&ref=x",
		"HTTPS://WWW.Example.com/Careers/Job-1/?b=2&a=1&gh_src=abc&B=0",
		"https://boards.greenhouse.io/acme/jobs/123?gh_jid=123&&",
		"https://example.com", "https://example.com/?", "https://example.com:8443//",
		"ftp://example.com/job", "javascript:alert(1)", "https://user@example.com/job", "not an address", "",
	} {
		var sqlKey *string
		require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT job_lead_url_key($1)`, address).Scan(&sqlKey))
		got := ""
		if sqlKey != nil {
			got = *sqlKey
		}
		assert.Equal(t, leads.URLKey(address), got, address)
	}
}

// One ad is one lead: a LinkedIn job however its address is written, another
// site's ad without its tracking parameters. The companion's capture fills in
// a lead saved already, and saves a new one as from LinkedIn.
func TestOneAdIsOneLead(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleViewer)
	token := tenant.Users[api.RoleSourcer].Token

	saved := a.saveLead(token, map[string]any{"companyName": "Maju Foods Bhd", "title": "HR Business Partner",
		"url": "https://my.linkedin.com/jobs/view/hr-business-partner-at-maju-4012345678?trk=public_jobs"})
	assert.Equal(t, "https://www.linkedin.com/jobs/view/4012345678/", saved.Url.MustGet(), "kept as the plain address")
	assert.Equal(t, api.LeadOrigin("manual"), saved.Origin)
	assert.Equal(t, api.LeadPortal("linkedin"), saved.Portal.MustGet())
	assert.False(t, saved.Favorite)

	res := a.request(http.MethodPost, "/v1/job-leads", token, map[string]any{"companyName": "Maju", "title": "HRBP",
		"url": "https://www.linkedin.com/jobs/search/?keywords=hr&currentJobId=4012345678"})
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCode("JOB_LEAD_EXISTS"), res.Error().Error.Code)
	require.NotNil(t, res.Error().Error.Details)
	assert.Equal(t, saved.Id, (*res.Error().Error.Details)["existingLeadId"])

	capture := map[string]any{"url": "https://www.linkedin.com/jobs/view/4012345678/", "companyName": "Maju Foods Bhd", "title": "HR Business Partner",
		"location": "Petaling Jaya, Selangor", "postedAt": "2026-12-01T00:00:00Z", "adText": "About the role\n\nPartner the  plant managers.\nPayroll"}
	res = a.request(http.MethodPost, "/v1/job-leads/capture", token, capture)
	require.Equal(t, http.StatusOK, res.Status, "saved already: filled in. %s", res.Body)
	got := a.jobLead(token, saved.Id)
	assert.Equal(t, "Petaling Jaya, Selangor", got.Location.MustGet())
	assert.Equal(t, api.LeadOrigin("manual"), got.Origin, "how it came in stays")
	ad := got.Ad.MustGet()
	assert.Equal(t, "About the role\nPartner the plant managers.\nPayroll", ad.Text)
	assert.False(t, ad.Truncated)

	capture["url"], capture["title"] = "https://sg.linkedin.com/jobs/view/payroll-lead-4099999999", "Payroll Lead"
	capture["adText"] = strings.Repeat("Run payroll for 4,000 staff. ", 600)
	res = a.request(http.MethodPost, "/v1/job-leads/capture", token, capture)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var fresh api.JobLead
	res.JSON(&fresh)
	assert.Equal(t, api.LeadOrigin("linkedin"), fresh.Origin)
	ad = a.jobLead(token, fresh.Id).Ad.MustGet()
	assert.True(t, ad.Truncated, "a long ad is cut, and says so")
	assert.Len(t, []rune(ad.Text), leads.MaxAdText)
	assert.Len(t, a.jobLeads(token, "?origin=linkedin"), 1)
	assert.Len(t, a.jobLeads(token, "?origin=manual"), 1)
	assert.False(t, a.jobLeads(token, "?origin=linkedin")[0].Ad.IsSpecified(), "the list leaves the ad's text out")

	street := a.saveLead(token, map[string]any{"companyName": "Contoh Logistik", "title": "Payroll Executive",
		"url": "https://my.jobstreet.com/job/81234567?type=standout&utm_source=facebook"})
	assert.Equal(t, api.LeadPortal("jobstreet"), street.Portal.MustGet())
	res = a.request(http.MethodPost, "/v1/job-leads/capture", token, map[string]any{"url": "https://my.jobstreet.com/job/81234567/?type=standout",
		"companyName": "Contoh Logistik", "title": "Payroll Executive"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	assert.Equal(t, street.Id, got.Id)

	res = a.request(http.MethodPost, "/v1/job-leads/capture", token, map[string]any{"url": "javascript:alert(1)", "companyName": "x", "title": "y"})
	assert.Equal(t, []string{"url"}, fieldNames(t, res.Error()))
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/job-leads/capture", tenant.Users[api.RoleViewer].Token, capture).Status)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	res = a.request(http.MethodPost, "/v1/job-leads/capture", other, capture)
	assert.Equal(t, http.StatusCreated, res.Status, "another company's leads are its own")
}

// A lead saved by hand that a source then lists becomes that source's
// opening; two openings at one address are both kept.
func TestASourceTakesOverAnAdSavedByHand(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	var openings atomic.Int32
	openings.Store(2)
	site := careersSite(t, &openings)
	byHand := a.saveLead(token, map[string]any{"companyName": "Contoh Berhad", "title": "Account Executive", "url": site.URL + "/careers?utm_campaign=x"})

	src := a.leadSource(token, map[string]any{"kind": "careers_page", "identifier": site.URL + "/careers"})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	list := a.jobLeads(token, "")
	require.Len(t, list, 2, "the ad saved by hand, and the page's other opening")
	adopted := a.jobLead(token, byHand.Id)
	assert.Equal(t, src.Id, adopted.SourceId.MustGet())
	assert.Equal(t, api.LeadOrigin("manual"), adopted.Origin)
	assert.Equal(t, api.LeadPortal("company_site"), adopted.Portal.MustGet())
	assert.Len(t, a.jobLeads(token, "?origin=feed"), 1)

	openings.Store(1)
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/lead-sources/"+src.Id+"/checks", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.True(t, a.jobLead(token, byHand.Id).ClosedAt.IsNull(), "still listed: the source's opening")
	closed := a.jobLeads(token, "?open=false")
	require.Len(t, closed, 1)
	assert.Equal(t, "HR Executive", closed[0].Title)
}

// Favourites are each user's own; the list comes a page at a time; the
// statuses brought from CV Studio and a follow-up date are kept.
func TestJobLeadsPagesFavouritesAndFollowUps(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token, colleague := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	var ids []string
	for _, title := range []string{"Payroll Executive", "HR Manager", "Talent Acquisition Lead"} {
		ids = append(ids, a.saveLead(token, map[string]any{"title": title, "companyName": "Maju Foods Bhd"}).Id)
	}

	res := a.request(http.MethodGet, "/v1/job-leads?limit=2", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.JobLeadList
	res.JSON(&page)
	require.Len(t, page.Items, 2)
	assert.Equal(t, ids[2], page.Items[0].Id, "newest first")
	cursor := page.NextCursor.MustGet()
	rest := a.jobLeads(token, "?limit=2&cursor="+cursor)
	require.Len(t, rest, 1)
	assert.Equal(t, ids[0], rest[0].Id)
	res = a.request(http.MethodGet, "/v1/job-leads?limit=2&cursor="+cursor, token, nil)
	res.JSON(&page)
	assert.True(t, page.NextCursor.IsNull(), "the last page")

	path := "/v1/job-leads/" + ids[1] + "/favorite"
	for range 2 {
		assert.Equal(t, http.StatusNoContent, a.request(http.MethodPut, path, token, nil).Status)
	}
	favourites := a.jobLeads(token, "?favorites=true")
	require.Len(t, favourites, 1)
	assert.True(t, favourites[0].Favorite)
	assert.True(t, a.jobLead(token, ids[1]).Favorite)
	assert.Empty(t, a.jobLeads(colleague, "?favorites=true"), "a colleague's favourites are their own")
	assert.False(t, a.jobLead(colleague, ids[1]).Favorite)
	stranger := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPut, path, stranger, nil).Status)
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, path, token, nil).Status)
	assert.Empty(t, a.jobLeads(token, "?favorites=true"))

	lead := a.jobLead(token, ids[0])
	res = a.request(http.MethodPatch, "/v1/job-leads/"+lead.Id, token, map[string]any{"version": lead.Version, "status": "follow_up", "followUpOn": "2026-12-15"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&lead)
	assert.Equal(t, api.LeadStatus("follow_up"), lead.Status)
	assert.Equal(t, "2026-12-15", lead.FollowUpOn.MustGet().String())
	res = a.request(http.MethodPatch, "/v1/job-leads/"+lead.Id, token, map[string]any{"version": lead.Version, "status": "to_contact", "followUpOn": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&lead)
	assert.True(t, lead.FollowUpOn.IsNull())
	assert.Len(t, a.jobLeads(token, "?status=to_contact"), 1)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPatch, "/v1/job-leads/"+lead.Id, token, map[string]any{"version": lead.Version, "status": "won"}).Status)
}
