package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The owner's ask (1.164.0): leads come from two sites, LinkedIn and
// JobStreet (SEEK's, so JobsDB and SEEK too), and Job leads filters by them.
// The host decides, not the words in the address: a careers page that names
// LinkedIn in its path is on neither site.
func TestJobLeadsFilterByTheSiteTheAdIsOn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	for company, address := range map[string]string{
		"Axiata Group":      "https://www.linkedin.com/jobs/view/4055555556/",
		"Maju Foods Bhd":    "https://my.jobstreet.com/job/81234567",
		"Kenanga Analytics": "https://www.jobstreet.com.my/job/81234568",
		"Sinar Kapital":     "https://hk.jobsdb.com/job/81234569",
		"Contoh Berhad":     "https://www.seek.com.au/job/81234570",
		"Kenari Pharma":     "https://kenari.example/careers/linkedin.com/jobstreet.com/1",
	} {
		a.saveLead(token, map[string]any{"companyName": company, "title": "Finance Manager", "url": address})
	}
	a.saveLead(token, map[string]any{"companyName": "Tiada Alamat", "title": "Finance Manager"}) // no address

	assert.ElementsMatch(t, []string{"Axiata Group"}, leadCompanies(a.jobLeads(token, "?site=linkedin")))
	assert.ElementsMatch(t, []string{"Maju Foods Bhd", "Kenanga Analytics", "Sinar Kapital", "Contoh Berhad"},
		leadCompanies(a.jobLeads(token, "?site=jobstreet")))
	assert.ElementsMatch(t, []string{"Kenanga Analytics"}, leadCompanies(a.jobLeads(token, "?site=jobstreet&q=kenanga")))
	assert.Len(t, a.jobLeads(token, ""), 7, "without a site, every lead")

	res := a.request(http.MethodGet, "/v1/job-leads?site=indeed", token, nil)
	require.Equal(t, http.StatusBadRequest, res.Status, "only the two sites: %s", res.Body)
}
