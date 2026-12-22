package matching

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/boolsearch"
)

func partsOf(t *testing.T, boolean string) [][]string {
	t.Helper()
	q, err := boolsearch.Parse(boolean)
	require.NoError(t, err, boolean)
	return q.Parts()
}

// The role a search is for is read from its own words when it was not said:
// as Bola writes booleans, and as the plain search does without the AI.
func TestTheRoleABooleanPlainlyNames(t *testing.T) {
	for boolean, want := range map[string]string{
		`"business analyst" OR "business analysts"`:             "business analyst",
		`business analyst*`:                                     "business analyst",
		`"SAP FICO" AND (consultant OR analyst)`:                "SAP FICO consultant",
		`sap fico consultant* penang`:                           "SAP FICO consultant",
		`("data engineer" OR "data engineering") AND snowflake`: "data engineer",
		`data engineer* AND snowflake`:                          "data engineer",
		`"head of finance" OR "finance director"`:               "head of finance",
		`account* executive*`:                                   "accounts executive", // as "find accounts executives" is searched without the AI
		`sale* manager* penang`:                                 "sales manager",
		`head* finance`:                                         "head of finance",
		`cfo`:                                                   "CFO",
		`"chief financial officer" OR cfo`:                      "chief financial officer",
		`senior AND "business analyst"`:                         "senior business analyst",
		`recruiter* OR "talent acquisition specialist"`:         "recruiter",
		`"human resources" manager`:                             "human resources manager",
		`"head of human resources" OR chro`:                     "head of human resources",
		`cfos`:                                                  "CFO",
		`(python OR java) AND "software engineer" NOT (intern)`: "software engineer",
		`snowflake`:                                             "",
		`snowflake AND dbt`:                                     "",
		`"power bi" OR tableau`:                                 "",
		`penang`:                                                "",
		`NOT "business analyst"`:                                "",
		`manager`:                                               "",
		`"project management" AND pmp`:                          "",
	} {
		assert.Equal(t, want, RoleIn(partsOf(t, boolean)), boolean)
	}
}

func TestOtherNamesForTheRole(t *testing.T) {
	assert.Equal(t, []string{"finance director"}, OtherNames("Head of Finance", partsOf(t, `"head of finance" OR "finance director"`)))
	assert.Equal(t, []string{"sap fico analyst"}, OtherNames("SAP FICO consultant", partsOf(t, `"SAP FICO" AND (consultant OR analyst)`)))
	assert.Empty(t, OtherNames("data engineer", partsOf(t, `"data engineer" AND snowflake`)))
}

func TestARoleAsAskedForIsMadeAJobTitle(t *testing.T) {
	for in, want := range map[string]string{
		"business analysts":                    "business analyst",
		"  Head  of Finance ":                  "Head of Finance",
		"Business Analysts with SQL in Penang": "Business Analyst",
		`"SAP FICO consultants"`:               "SAP FICO consultant",
		"Head, Finance":                        "Head, Finance",
		"Sales":                                "Sales",
		"none":                                 "",
		"N/A":                                  "",
		"people who know Snowflake":            "",
		"-":                                    "",
	} {
		assert.Equal(t, want, CleanRole(in), in)
	}
}
