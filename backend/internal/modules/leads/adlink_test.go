package leads_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

// URLKeyCases are addresses and the key naming their ad; the app's tests
// check the database's job_lead_url_key() gives the same.
var URLKeyCases = map[string]string{
	"https://www.linkedin.com/jobs/view/4012345678/":                                        "linkedin.com/jobs/view/4012345678",
	"https://my.linkedin.com/jobs/view/hr-business-partner-at-maju-4012345678?trk=public":   "linkedin.com/jobs/view/4012345678",
	"http://sg.linkedin.com/jobs/view/4012345678#top":                                       "linkedin.com/jobs/view/4012345678",
	"https://www.linkedin.com/jobs/search/?keywords=hr&currentJobId=4012345678&origin=JOBS": "linkedin.com/jobs/view/4012345678",
	"https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4012345678":        "linkedin.com/jobs/view/4012345678",
	"https://www.linkedin.com/jobs/?currentJobId=x&currentJobId=77":                         "linkedin.com/jobs/view/77",
	"https://www.linkedin.com/company/maju/jobs/":                                           "linkedin.com/company/maju/jobs",
	"https://www.linkedin.com/jobs/search/?keywords=hr":                                     "linkedin.com/jobs/search?keywords=hr",
	"https://my.jobstreet.com/job/81234567?type=standout&utm_source=fb&ref=x":               "my.jobstreet.com/job/81234567?type=standout",
	"HTTPS://WWW.Example.com/Careers/Job-1/?b=2&a=1&gh_src=abc":                             "example.com/Careers/Job-1?a=1&b=2",
	"https://boards.greenhouse.io/acme/jobs/123?gh_jid=123":                                 "boards.greenhouse.io/acme/jobs/123?gh_jid=123",
	"https://example.com":          "example.com",
	"https://example.com/?":        "example.com",
	"ftp://example.com/job":        "",
	"javascript:alert(1)":          "",
	"https://user@example.com/job": "",
	"not an address":               "",
}

func TestURLKeyNamesTheAd(t *testing.T) {
	t.Parallel()
	for address, want := range URLKeyCases {
		assert.Equal(t, want, leads.URLKey(address), address)
	}
	assert.Empty(t, leads.URLKey("https://example.com/"+strings.Repeat("a", 1000)), "too long to keep")
}

func TestLinkedInJobIsThePlainAddress(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "https://www.linkedin.com/jobs/view/42/", leads.LinkedInJob("linkedin.com/jobs/view/42"))
	assert.Empty(t, leads.LinkedInJob("example.com/jobs/view/42"))
}

func TestPortalIsTheAdsSite(t *testing.T) {
	t.Parallel()
	ptr := func(s string) *string { return &s }
	cases := []struct {
		address, kind *string
		want          string
	}{
		{ptr("https://my.linkedin.com/jobs/view/1"), nil, "linkedin"},
		{ptr("https://www.jobstreet.com.my/job/1"), nil, "jobstreet"},
		{ptr("https://hk.jobsdb.com/job/1"), nil, "jobsdb"},
		{ptr("https://malaysia.indeed.com/viewjob?jk=1"), nil, "indeed"},
		{ptr("https://www.foundit.my/job/1"), nil, "foundit"},
		{ptr("https://www.mycareersfuture.gov.sg/job/1"), nil, "mycareersfuture"},
		{ptr("https://acme.wd3.myworkdayjobs.com/en-US/careers/job/1"), nil, "workday"},
		{ptr("https://jobs.lever.co/acme/1"), nil, "lever"},
		{ptr("https://careers.maju.com.my/jobs/1"), nil, "other"},
		{ptr("https://boards.greenhouse.io/acme/jobs/1"), ptr("greenhouse"), "greenhouse"},
		{ptr("https://maju.com.my/careers"), ptr("careers_page"), "company_site"},
		{nil, nil, ""},
	}
	for _, c := range cases {
		assert.Equal(t, c.want, leads.Portal(c.address, c.kind))
	}
}

func TestAdTextKeepsParagraphsAndSaysWhenCut(t *testing.T) {
	t.Parallel()
	text, cut, ok := leads.AdText("<p>About  us</p><script>x()</script><ul><li>Payroll</li><li>Claims &amp; leave</li></ul>", true)
	assert.True(t, ok)
	assert.False(t, cut)
	assert.Equal(t, "About us\n\nPayroll\nClaims & leave", text)

	text, _, _ = leads.AdText("<h3>About Maju Foods</h3><p>We make noodles.</p><h3>The role</h3><p>Partner the plant.<br/>Run payroll.</p>", true)
	assert.Equal(t, "About Maju Foods\n\nWe make noodles.\n\nThe role\n\nPartner the plant.\nRun payroll.", text, "headings stand apart from their text")
	text, _, _ = leads.AdText("\n About the role\n\n \n\nPartner  the plant.\nPayroll\n\n", false)
	assert.Equal(t, "About the role\n\nPartner the plant.\nPayroll", text, "one blank line between paragraphs")

	text, cut, ok = leads.AdText(strings.Repeat("é", leads.MaxAdText+5), false)
	assert.True(t, ok)
	assert.True(t, cut)
	assert.Equal(t, leads.MaxAdText, len([]rune(text)))

	_, _, ok = leads.AdText(" \n\t ", false)
	assert.False(t, ok)
}
