package leads_test

import (
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

var searchNow = time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)

func TestGuessRoleCompanyReadsTheUsualTitles(t *testing.T) {
	cases := []struct{ title, snippet, role, company string }{
		{"Data Engineer at Maybank", "", "Data Engineer", "Maybank"},
		{"", "Axiata is hiring a Data Engineer in Kuala Lumpur", "Data Engineer", "Axiata"},
		{"Senior Data Engineer - Maybank - LinkedIn", "", "Senior Data Engineer", "Maybank"},
		{"Northwind Trading hiring Site Engineer in Doha, Qatar | LinkedIn", "", "Site Engineer", "Northwind Trading"},
		{"Site Engineer Job in Jeddah at Contoh Logistik - Jobstreet", "", "Site Engineer", "Contoh Logistik"},
		{"Engineer in Training at Contoh Logistik", "", "Engineer in Training", "Contoh Logistik"},
		{"Grab | Data Engineer", "", "Data Engineer", "Grab"},
		{"Finance Manager jobs", "Company: Maju Logistik. Apply now", "Finance Manager", "Maju Logistik"},
		{"Mutiara Logistik Bhd hiring Finance Manager in Port Klang | LinkedIn", "", "Finance Manager", "Mutiara Logistik Bhd"},
	}
	for _, c := range cases {
		role, company := leads.GuessRoleCompany(c.title, c.snippet, nil)
		assert.Equal(t, c.role, role, c.title+c.snippet)
		assert.Equal(t, c.company, company, c.title+c.snippet)
	}
}

func TestParsePostedReadsDatesAndWords(t *testing.T) {
	day := func(y int, m time.Month, d int) time.Time { return time.Date(y, m, d, 0, 0, 0, 0, time.UTC) }
	cases := map[string]time.Time{
		"2026-12-01":           day(2026, 12, 1),
		"posted 03/12/2026":    day(2026, 12, 3),
		"Dec 3, 2026":          day(2026, 12, 3),
		"Posted today":         day(2026, 12, 9),
		"5 hours ago":          day(2026, 12, 9),
		"yesterday":            day(2026, 12, 8),
		"3 days ago":           day(2026, 12, 6),
		"2 weeks ago":          day(2026, 11, 25),
		"1 month ago":          day(2026, 11, 9),
		"2026-12-01T08:00:00Z": day(2026, 12, 1),
	}
	for raw, want := range cases {
		got, ok := leads.ParsePosted(raw, searchNow)
		require.True(t, ok, raw)
		assert.Equal(t, want, got, raw)
	}
	for _, raw := range []string{"", "Full time", "2027-01-05", "31/02/2026", "new"} {
		_, ok := leads.ParsePosted(raw, searchNow)
		assert.False(t, ok, raw)
	}
}

func TestKeepWebHitsKeepsDirectAdsOnceAndOnTheSitesAsked(t *testing.T) {
	hits := []leads.WebHit{
		{Title: "Finance Manager at Maybank", URL: "https://www.linkedin.com/jobs/view/4012345678/", Snippet: "posted 2 days ago", Query: "Finance Manager Malaysia"},
		{Title: "Finance Manager at Maybank", URL: "https://my.linkedin.com/jobs/view/finance-manager-at-maybank-4012345678?trk=x", Query: "Finance Manager"},
		{Title: "Finance Manager jobs in Malaysia", URL: "https://www.linkedin.com/jobs/search/?keywords=finance", Query: "Finance Manager"},
		{Title: "How to become a Finance Manager", URL: "https://blog.example.com/blog/finance-manager-career", Query: "Finance Manager"},
		{Title: "Finance Manager | Grab", URL: "https://my.jobstreet.com/job/81234567", Query: "Finance Manager"},
		{Title: "Finance Manager", URL: "https://careers.axiata.com/job/finance-manager-77", Company: "Axiata", Location: "Kuala Lumpur", Query: "Finance Manager"},
	}
	got := leads.KeepWebHits(hits, nil, nil, []string{"Malaysia"}, leads.SearchScorer("Finance Manager", "", searchNow), searchNow)
	require.Len(t, got, 3, "the listing, the article and the second copy of the LinkedIn ad are left out")
	byURL := map[string]leads.WebFound{}
	for _, f := range got {
		byURL[f.URL] = f
	}
	maybank := byURL["https://www.linkedin.com/jobs/view/4012345678/"]
	assert.Equal(t, "Finance Manager", maybank.Title)
	assert.Equal(t, "Maybank", maybank.Company)
	assert.Equal(t, "linkedin", maybank.Portal)
	require.NotNil(t, maybank.Posted)
	assert.Equal(t, 90, maybank.Relevance, "all the words, and posted in the last 14 days")
	assert.Equal(t, "Axiata", byURL["https://careers.axiata.com/job/finance-manager-77"].Company)
	assert.Equal(t, "Kuala Lumpur", byURL["https://careers.axiata.com/job/finance-manager-77"].Location)
	assert.Equal(t, "Grab", byURL["https://my.jobstreet.com/job/81234567"].Company)
	assert.Equal(t, got[0].URL, maybank.URL, "best first")

	onlyLinkedIn := leads.KeepWebHits(hits, []string{"linkedin"}, nil, nil, leads.SearchScorer("Finance Manager", "", searchNow), searchNow)
	require.Len(t, onlyLinkedIn, 1)
	assert.Equal(t, "linkedin", onlyLinkedIn[0].Portal)
}

func TestSearchScorerKeepsOnlyThePlaceAskedFor(t *testing.T) {
	hits := []leads.WebHit{
		{Title: "Accountant at CIMB", URL: "https://www.linkedin.com/jobs/view/1/", Location: "Singapore"},
		{Title: "Accountant at Maybank", URL: "https://www.linkedin.com/jobs/view/2/", Location: "Kuala Lumpur, Malaysia"},
	}
	got := leads.KeepWebHits(hits, nil, nil, nil, leads.SearchScorer("accountant", "Malaysia", searchNow), searchNow)
	require.Len(t, got, 1)
	assert.Equal(t, "Maybank", got[0].Company)
	assert.Contains(t, got[0].Why, "In Malaysia")
}

func TestSearchScorerLeavesOutAdsWithNoneOfTheWordsTyped(t *testing.T) {
	hits := []leads.WebHit{
		{Title: "Data Engineer at Axiata", URL: "https://www.linkedin.com/jobs/view/3/"},
		{Title: "Payroll Manager at Axiata", URL: "https://www.linkedin.com/jobs/view/4/"},
	}
	got := leads.KeepWebHits(hits, nil, nil, nil, leads.SearchScorer("Finance Manager", "", searchNow), searchNow)
	require.Len(t, got, 1)
	assert.Equal(t, "Payroll Manager", got[0].Title)
	assert.Contains(t, got[0].Why, "Has some of Finance Manager")
}

// Review of 1.160.0: one job of one company on several sites was offered
// once per site (and "Save selected" made a lead of each). The most direct
// copy is kept: the careers page, then LinkedIn.
func TestKeepWebHitsOffersEachCompanysJobOnce(t *testing.T) {
	hits := []leads.WebHit{
		{Title: "Finance Manager Job in Kuala Lumpur - Jobstreet", URL: "https://my.jobstreet.com/job/81234567", Snippet: "Company: Anggerik Retail Group. Apply now", Query: "Finance Manager Malaysia"},
		{Title: "Anggerik Retail Group hiring Finance Manager in Kuala Lumpur | LinkedIn", URL: "https://www.linkedin.com/jobs/view/4012345678/", Query: "Finance Manager Malaysia"},
		{Title: "Finance Manager - Careers at Anggerik Retail Group", URL: "https://careers.anggerik.example/jobs/finance-manager", Query: "Finance Manager Malaysia"},
		{Title: "Finance Manager at Mutiara Logistik Bhd", URL: "https://www.linkedin.com/jobs/view/4012345679/", Query: "Finance Manager Malaysia"},
		{Title: "finance manager at MUTIARA LOGISTIK BHD.", URL: "https://my.hiredly.com/jobs/finance-manager-81000001", Query: "Finance Manager Malaysia"},
		{Title: "Senior Finance Manager at Mutiara Logistik Bhd", URL: "https://my.jobstreet.com/job/81234568", Query: "Finance Manager Malaysia"},
	}
	got := leads.KeepWebHits(hits, nil, []string{"Finance Manager"}, []string{"Malaysia"}, leads.SearchScorer("Finance Manager", "Malaysia", searchNow), searchNow)
	urls := map[string]string{}
	for _, f := range got {
		urls[f.Company+" / "+f.Title] = f.URL
	}
	assert.Equal(t, map[string]string{
		"Anggerik Retail Group / Finance Manager":       "https://careers.anggerik.example/jobs/finance-manager",
		"Mutiara Logistik Bhd / Finance Manager":        "https://www.linkedin.com/jobs/view/4012345679/",
		"Mutiara Logistik Bhd / Senior Finance Manager": "https://my.jobstreet.com/job/81234568",
	}, urls, "another job of the same company stays")
	assert.Len(t, got, 3)
}

func TestAnAdOnAJobSiteIsWhereItsTitleOrItsSiteSays(t *testing.T) {
	keep := func(region string, hits ...leads.WebHit) []leads.WebFound {
		for i := range hits {
			hits[i].Query = `site:jobstreet.com/job/ "Engineer" ` + region + ` job`
		}
		return leads.KeepWebHits(hits, []string{"jobstreet"}, []string{"Engineer"}, []string{region}, leads.SearchScorer("Engineer", region, searchNow), searchNow)
	}
	abroad := leads.WebHit{Title: "Electrical Engineer Job in Saudi Arabia at Northwind Trading - Jobstreet", URL: "https://ph.jobstreet.com/job/90000001"}
	got := keep("Saudi Arabia", abroad,
		leads.WebHit{Title: "Site Engineer Job in Petaling Jaya, Selangor - Jobstreet", URL: "https://my.jobstreet.com/job/90000002"},
		leads.WebHit{Title: "Process Engineer - Maju Foods - Jobstreet", URL: "https://my.jobstreet.com/job/90000003"})
	require.Len(t, got, 1, "an ad in Malaysia, or on JobStreet Malaysia with no place named, is not in Saudi Arabia")
	assert.Equal(t, "Electrical Engineer", got[0].Title)
	assert.Equal(t, "Northwind Trading", got[0].Company)
	assert.Equal(t, "Saudi Arabia", got[0].Location)
	assert.Contains(t, got[0].Why, "In Saudi Arabia")

	got = keep("Malaysia", abroad,
		leads.WebHit{Title: "Process Engineer - Maju Foods - Jobstreet", URL: "https://my.jobstreet.com/job/90000003"},
		leads.WebHit{Title: "Design Engineer - Contoh Logistik - Jobstreet", URL: "https://www.jobstreet.com/job/90000004"})
	assert.Len(t, got, 2, "an ad naming no place is where its search asked, as before; one abroad is not")
}

func TestAnAdIsWhereItsOwnSearchAsked(t *testing.T) {
	regions := []string{"Niger", "Guinea", "Nigeria", "Papua New Guinea"}
	var hits []leads.WebHit
	for i, r := range regions {
		hits = append(hits, leads.WebHit{Title: "Mining Engineer - Company " + r + " - Jobstreet", URL: "https://www.jobstreet.com/job/9000001" + strconv.Itoa(i),
			Query: `site:jobstreet.com/job/ "Mining Engineer" ` + r + ` job`})
	}
	where := map[string]string{}
	leads.KeepWebHits(hits, []string{"jobstreet"}, []string{"Mining Engineer"}, regions, func(ad leads.FinderAd) (int, []string, bool) {
		where[ad.Company] = ad.Location
		return 0, nil, true
	}, searchNow)
	assert.Equal(t, map[string]string{"Company Niger": "Niger", "Company Guinea": "Guinea", "Company Nigeria": "Nigeria", "Company Papua New Guinea": "Papua New Guinea"}, where)
}
