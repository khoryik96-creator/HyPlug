package leads_test

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

func TestSearchRelevanceSaysWhatCounted(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)
	ask := leads.FinderAsk{Role: "Data Engineer", Titles: []string{"Data Engineer", "Analytics Engineer"}, Regions: []string{"Malaysia"},
		Filters: leads.FinderFilters{MustHave: []string{"Databricks", "Kafka"}}}
	ad := leads.FinderAd{Title: "Senior Data Engineer", Company: "Maju Digital", Location: "Kuala Lumpur", Text: "We use Databricks.",
		Direct: true, Posted: now.AddDate(0, 0, -3), PostedKnown: true}
	relevance, why, keep := leads.Weigh(ad, ask, now)
	assert.True(t, keep)
	assert.Equal(t, 50+10+10+10+5, relevance)
	assert.Equal(t, []string{"Title matches Data Engineer", "A job ad of its own", "In Malaysia", "Posted 3 days ago", "Has Databricks"}, why)

	ad.Title, ad.Direct, ad.PostedKnown, ad.Posted = "Analytics Engineer", false, false, now.AddDate(0, 0, -20)
	relevance, why, keep = leads.Weigh(ad, ask, now)
	assert.True(t, keep)
	assert.Equal(t, 42+10+4+5, relevance)
	assert.Contains(t, why, "First seen 20 days ago", "no posted date: when first seen, and it says so")

	ad.Posted, ad.PostedKnown = now.Add(-30*time.Hour), true
	_, why, _ = leads.Weigh(ad, ask, now)
	assert.Contains(t, why, "Posted yesterday", "one day is not \"1 days ago\"")
}

func TestAnAdThatDoesNotCountIsLeftOut(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)
	ask := leads.FinderAsk{Role: "Data Engineer", Titles: []string{"Data Engineer"}, Regions: []string{"Malaysia"},
		Filters: leads.FinderFilters{Exclude: []string{"night shift"}, ExcludeCompanies: []string{"Acme"}, PostedWithinDays: 14}}
	good := leads.FinderAd{Title: "Data Engineer", Company: "Maju", Location: "Penang", Posted: now, PostedKnown: true}
	_, _, keep := leads.Weigh(good, ask, now)
	assert.True(t, keep)
	for name, change := range map[string]func(*leads.FinderAd){
		"another kind of work": func(a *leads.FinderAd) { a.Title = "HR Executive" },
		"another country":      func(a *leads.FinderAd) { a.Location = "Jakarta" },
		"an excluded word":     func(a *leads.FinderAd) { a.Text = "Night shift allowance" },
		"an excluded company":  func(a *leads.FinderAd) { a.Company = "Acme Sdn Bhd" },
		"too old":              func(a *leads.FinderAd) { a.Posted = now.AddDate(0, 0, -15) },
	} {
		ad := good
		change(&ad)
		_, _, keep := leads.Weigh(ad, ask, now)
		assert.False(t, keep, name)
	}
}

func TestRelevanceNeverPassesOneHundred(t *testing.T) {
	t.Parallel()
	now := time.Now()
	ask := leads.FinderAsk{Role: "Data Engineer", Titles: []string{"Data Engineer"}, Regions: []string{"Malaysia"}, Filters: leads.FinderFilters{
		MustHave: []string{"Spark", "Kafka", "SQL"}, Seniority: "senior", WorkSetup: "hybrid", Employment: "permanent", IncludeCompanies: []string{"bank"},
	}}
	ad := leads.FinderAd{Title: "Senior Data Engineer", Company: "Maju Bank", Location: "KL", Text: "Spark, Kafka, SQL. Hybrid, permanent.", Direct: true, Posted: now, PostedKnown: true}
	relevance, _, keep := leads.Weigh(ad, ask, now)
	assert.True(t, keep)
	assert.Equal(t, 100, relevance)
}

func TestExcludeWordsAreWholeWordsNearTheTop(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 9, 10, 0, 0, 0, time.UTC)
	ask := leads.FinderAsk{Role: "Payroll Manager", Titles: []string{"Payroll Manager"}, Regions: []string{"Malaysia"},
		Filters: leads.FinderFilters{Exclude: []string{"intern", "contract"}, ExcludeCompanies: []string{"Bank"}}}
	ad := leads.FinderAd{Title: "International Payroll Manager", Company: "Maju Group", Location: "Kuala Lumpur",
		Text: "Internal and international payroll. You will manage vendor contracts. Our clients include a big bank.", Posted: now, PostedKnown: true}
	_, _, keep := leads.Weigh(ad, ask, now)
	assert.True(t, keep, `"intern" is not "International", "contract" is not "contracts", and a bank in the text is not the company`)

	ad.Text = strings.Repeat("About us. ", 100) + "This is a contract role."
	_, _, keep = leads.Weigh(ad, ask, now)
	assert.True(t, keep, "a word deep in the ad does not rule it out")

	for name, change := range map[string]func(*leads.FinderAd){
		"the word in the title":      func(a *leads.FinderAd) { a.Title = "Payroll Manager (Contract)" },
		"the word early in the text": func(a *leads.FinderAd) { a.Text = "A 12-month contract." },
		"the company's name":         func(a *leads.FinderAd) { a.Company = "Maju Bank Berhad" },
	} {
		changed := ad
		change(&changed)
		_, _, keep := leads.Weigh(changed, ask, now)
		assert.False(t, keep, name)
	}
}
