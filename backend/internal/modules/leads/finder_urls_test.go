package leads_test

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

func TestADirectAdIsOneJobNotAListing(t *testing.T) {
	t.Parallel()
	for address, direct := range map[string]bool{
		"https://www.linkedin.com/jobs/view/4012345678/":                                true,
		"https://www.linkedin.com/jobs/collections/recommended/?currentJobId=401234567": true,
		"https://www.linkedin.com/jobs/search/?keywords=hr":                             false,
		"https://my.jobstreet.com/job/81234567":                                         true,
		"https://my.jobstreet.com/jobs?jobId=87401944&type=standard":                    true,
		"https://my.jobstreet.com/sap-consultant-jobs/in-Kuala-Lumpur":                  false,
		"https://my.jobstreet.com/career-advice/role/sap-consultant/salary":             false,
		"https://my.jobstreet.com/sign-in?jobId=87401944":                               false,
		"https://malaysia.indeed.com/viewjob?jk=abc123":                                 true,
		"https://malaysia.indeed.com/jobs?q=hr&vjk=abc":                                 false,
		"https://www.glassdoor.com/job-listing/hr-manager-maju-JV_IC123.htm":            true,
		"https://www.mycareersfuture.gov.sg/job/hr/hr-manager-abc123":                   true,
		"https://job-boards.greenhouse.io/maju/jobs/123456":                             true,
		"https://jobs.lever.co/maju":                                                    false,
		"https://careers.maju.com.my/job/kuala-lumpur-sap-consultant/123":               true,
		"https://careers.maju.com.my/careers/":                                          false,
		"https://www.google.com/about/careers/applications/jobs/results/12345-swe":      true,
		"https://www.google.com/search?q=hr+jobs":                                       false,
		"https://maju.com/apply?gh_jid=123":                                             true,
		"https://maju.com/":                                                             false,
		"ftp://maju.com/job/1":                                                          false,
	} {
		assert.Equal(t, direct, leads.IsDirectAd(address), address)
	}
}

func TestEachLeadIsOnOneOfLeadFindersSites(t *testing.T) {
	t.Parallel()
	ptr := func(s string) *string { return &s }
	assert.Equal(t, "jobstreet", leads.FinderPortal(ptr("https://my.jobstreet.com/job/1"), nil))
	assert.Equal(t, "foundit", leads.FinderPortal(ptr("https://www.monster.com.my/job/1"), nil))
	assert.Equal(t, "company_careers", leads.FinderPortal(ptr("https://boards.greenhouse.io/maju/jobs/1"), ptr("greenhouse")), "a feed's opening")
	assert.Equal(t, "company_careers", leads.FinderPortal(ptr("https://maju.com.my/careers/1"), ptr("careers_page")))
	assert.Equal(t, "company_careers", leads.FinderPortal(ptr("https://careers.maju.com.my/1"), nil), "an address that is a careers page")
	assert.Equal(t, "other", leads.FinderPortal(ptr("https://example.com/hiring"), nil))
	assert.Equal(t, "other", leads.FinderPortal(nil, nil), "no address")
	assert.Len(t, leads.FinderPortals, 11)
}

func TestSearchHintsPointAtOneAdPerResult(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "site:linkedin.com/jobs/view/", leads.PortalSearchHint("linkedin"))
	assert.Equal(t, "site:jobstreet.com/job/", leads.PortalSearchHint("jobstreet"))
	assert.Equal(t, "site:mycareersfuture.gov.sg", leads.PortalSearchHint("mycareersfuture"))
	assert.Equal(t, "jobs", leads.PortalSearchHint("other"))
}
