package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The owner: "its supposed to crawl the linkedin company url and help me
// populate" (1.169.0). The company's LinkedIn page the ad named is kept on
// the lead, so Find HR can read it before the lead is linked to a company; a
// linked company's own page comes first.
func TestALeadKeepsTheCompanyPageItsAdNamed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	capture := func(body map[string]any) api.JobLead {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/job-leads/capture", token, body)
		require.Contains(t, []int{http.StatusOK, http.StatusCreated}, res.Status, "%s", res.Body)
		var l api.JobLead
		res.JSON(&l)
		return l
	}
	job := map[string]any{"url": "https://www.linkedin.com/jobs/view/4199990001/", "companyName": "NexSap Solution", "title": "SAP S/4HANA FICO Consultant"}

	l := capture(map[string]any{"url": job["url"], "companyName": job["companyName"], "title": job["title"],
		"companyUrl": "https://my.linkedin.com/company/nexsap-solution/life/?trk=x"})
	assert.Equal(t, "https://www.linkedin.com/company/nexsap-solution/", l.CompanyLinkedinUrl.MustGet(), "as kept: the plain page")
	assert.False(t, l.CompanyId.IsSpecified() && !l.CompanyId.IsNull(), "not linked to a company")

	plain := capture(map[string]any{"url": "https://www.linkedin.com/jobs/view/4199990002/", "companyName": "Lavu Tech", "title": "SAP FICO Consultant",
		"companyUrl": "https://www.linkedin.com/in/someone/"})
	assert.True(t, plain.CompanyLinkedinUrl.IsNull(), "a person's page is no company page")
	plain = capture(map[string]any{"url": "https://www.linkedin.com/jobs/view/4199990002/", "companyName": "Lavu Tech", "title": "SAP FICO Consultant",
		"companyUrl": "https://www.linkedin.com/company/lavu-tech/"})
	assert.Equal(t, "https://www.linkedin.com/company/lavu-tech/", plain.CompanyLinkedinUrl.MustGet(), "saved again: the page it lacked is filled in")
	assert.Greater(t, plain.Version, 1)

	// A company in HyPlug of its name is its company before anyone links it (1.281.0), unless LinkedIn has them as two.
	lavu := a.createCompany(token, map[string]any{"name": "Lavu Tech Sdn. Bhd."})
	assert.Equal(t, lavu.Id, a.jobLead(token, plain.Id).CompanyId.MustGet())
	nexsap := a.createCompany(token, map[string]any{"name": "NexSap Solution Sdn Bhd", "linkedinUrl": "https://www.linkedin.com/company/nexsap/"})
	assert.True(t, a.jobLead(token, l.Id).CompanyId.IsNull(), "another page: a person decides whether it is theirs")

	// Linked to a company with its own page: that one shows.
	res := a.request(http.MethodPatch, "/v1/job-leads/"+l.Id, token, map[string]any{"version": l.Version, "companyId": nexsap.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "https://www.linkedin.com/company/nexsap", a.jobLead(token, l.Id).CompanyLinkedinUrl.MustGet(), "as the company keeps it")
}
