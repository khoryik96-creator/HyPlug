package leads_test

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads"
)

const dataEngineerCV = `Aisha Tan
Senior Data Engineer, Maju Digital (2021 - now)
Built the data platform on Databricks and Snowflake; Airflow and dbt pipelines in Python and SQL.
Worked with HR stakeholders on headcount dashboards.`

const hrCV = `Siti Aisyah
HR Business Partner, Maju Foods Bhd
Talent acquisition, employee relations and compensation and benefits for 800 staff.`

func TestTheRoleComesFromTheCVWhenNoneIsTyped(t *testing.T) {
	t.Parallel()
	role, warning := leads.ResolveRole(leads.RoleSources{CV: dataEngineerCV})
	assert.Equal(t, "Data Engineer", role)
	assert.Empty(t, warning)
	role, _ = leads.ResolveRole(leads.RoleSources{CV: hrCV})
	assert.Equal(t, "HR Executive", role)
	role, _ = leads.ResolveRole(leads.RoleSources{CV: "Gardener for 10 years."})
	assert.Empty(t, role, "no role family: nothing to look for")
}

func TestATargetRoleThatDoesNotSuitTheCVIsReplacedWithAWarning(t *testing.T) {
	t.Parallel()
	role, warning := leads.ResolveRole(leads.RoleSources{Target: "HR Manager", CV: dataEngineerCV})
	assert.Equal(t, "Data Engineer", role, "the CV's own family wins")
	assert.Contains(t, warning, `"HR Manager"`)
	assert.Contains(t, warning, `"Data Engineer"`)

	role, warning = leads.ResolveRole(leads.RoleSources{Target: "Analytics Engineer", CV: dataEngineerCV})
	assert.Equal(t, "Analytics Engineer", role, "in the CV's family: kept")
	assert.Empty(t, warning)

	role, warning = leads.ResolveRole(leads.RoleSources{Target: "Gardener", CV: dataEngineerCV})
	assert.Equal(t, "Gardener", role, "a target in no known family is kept as typed")
	assert.Empty(t, warning)
}

func TestNotesAndIndustryHelpWorkOutTheRole(t *testing.T) {
	t.Parallel()
	role, _ := leads.ResolveRole(leads.RoleSources{CV: "Siti Aisyah\nMaju Foods Bhd, 2019 - now", Context: "Wants a talent acquisition role, recruiter for 6 years"})
	assert.Equal(t, "HR Executive", role)
}

func TestTitlesStayInTheRoleFamily(t *testing.T) {
	t.Parallel()
	src := leads.RoleSources{CV: dataEngineerCV}
	titles := leads.TitleAngles("Data Engineer", src)
	assert.Equal(t, []string{"Data Engineer", "Senior Data Engineer", "Lead Data Engineer", "Assistant Data Engineer", "Junior Data Engineer"}, titles[:5],
		"the role and its levels first (it names a job word: no 'Manager')")
	assert.Contains(t, titles, "Analytics Engineer")
	assert.NotContains(t, titles, "HR Executive", "HR stakeholders do not bring HR jobs")
	assert.LessOrEqual(t, len(titles), 40)

	titles = leads.TitleAngles("Payroll", leads.RoleSources{})
	assert.Contains(t, titles, "Payroll Manager", "a role without a job word gets one")
	assert.Contains(t, titles, "Payroll Executive")

	titles = leads.TitleAngles("", leads.RoleSources{CV: "Gardener"})
	assert.Equal(t, []string{"Executive", "Senior Executive", "Specialist", "Analyst", "Associate", "Consultant", "Manager"}, titles, "nothing known: generic titles")

	titles = leads.TitleAngles("HR Executive", leads.RoleSources{Context: "Fresh graduate, internship at a bank"})
	assert.Contains(t, titles, "Graduate Trainee")
}

func TestShortWordsCountOnlyAsWords(t *testing.T) {
	t.Parallel()
	role, _ := leads.ResolveRole(leads.RoleSources{CV: "Walked through the warehouse logistics and supply chain"})
	assert.Equal(t, "Operations Executive", role, `"hr" in "through" is not HR`)
}
