package leads_test

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

func TestARunsSizeFollowsItsDepthAndSites(t *testing.T) {
	t.Parallel()
	assert.Equal(t, 20, leads.ResultLimit("quick"))
	assert.Equal(t, 40, leads.ResultLimit("standard"))
	assert.Equal(t, 60, leads.ResultLimit("thorough"))
	assert.Equal(t, 5, leads.QueryBudget("quick", 2))
	assert.Equal(t, 11, leads.QueryBudget("quick", 11), "each site asked for gets its first search")
	assert.Equal(t, 12, leads.QueryBudget("thorough", 3))
	assert.Equal(t, 12, leads.QueryBudget("standard", 30), "never more than 12 sites")
}

func TestWebSearchesCoverEverySiteFirst(t *testing.T) {
	t.Parallel()
	f := leads.FinderFilters{MustHave: []string{"Databricks"}, Seniority: "senior", Exclude: []string{"night shift"}, ExcludeCompanies: []string{"Acme"}}
	got := leads.WebQueries([]string{"jobstreet", "company_careers"}, []string{"Data Engineer", "Analytics Engineer"}, []string{"Malaysia", "Singapore"},
		"Data Engineer", f, 3)
	assert.Equal(t, []string{
		`site:jobstreet.com/job/ "Data Engineer" Malaysia job Databricks Senior / Specialist -night-shift -Acme`,
		`careers jobs "Data Engineer" Malaysia job Databricks Senior / Specialist -night-shift -Acme`,
		`site:jobstreet.com/job/ "Data Engineer" Singapore job Databricks Senior / Specialist -night-shift -Acme`,
	}, got)
	standard := leads.WebQueries([]string{"jobstreet", "linkedin"}, []string{"Data Engineer", "Analytics Engineer", "ETL Developer", "BI Developer"},
		[]string{"Malaysia", "Saudi Arabia"}, "Data Engineer", leads.FinderFilters{}, leads.QueryBudget("standard", 2))
	assert.Contains(t, standard, `site:linkedin.com/jobs/view/ "Data Engineer" Saudi Arabia job`, "a country added to the first is searched too")
	assert.Contains(t, standard, `site:linkedin.com/jobs/view/ "Analytics Engineer" Malaysia job`)
	assert.Equal(t, []string{`jobs "job" job`}, leads.WebQueries(nil, nil, nil, "", leads.FinderFilters{}, 5))
}
