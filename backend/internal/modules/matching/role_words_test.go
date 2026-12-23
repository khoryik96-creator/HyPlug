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
		`sale* exec*`:                                           "sales exec",
		`ba`:                                                    "BA",
		`marketing intern*`:                                     "marketing intern",
		`"talent acquisition specialist"`:                       "talent acquisition specialist",
		// Two jobs far apart are both asked for; another name for one is not a second job.
		`accountant OR "finance manager"`:                 "accountant or finance manager",
		`business analyst* or project manager*`:           "business analyst or project manager",
		`"sales manager" OR "supply chain manager"`:       "sales manager or supply chain manager",
		`accountant OR auditor OR "finance manager"`:      "accountant or finance manager",
		`"head of finance" OR "finance director" OR cfo`:  "head of finance",
		`"business analyst" OR "senior business analyst"`: "business analyst",
	} {
		assert.Equal(t, want, RoleFor("", partsOf(t, boolean)), boolean)
	}
}

func TestOtherNamesForTheRole(t *testing.T) {
	assert.Equal(t, []string{"finance director"}, OtherNames("Head of Finance", partsOf(t, `"head of finance" OR "finance director"`)))
	assert.Equal(t, []string{"sap fico analyst"}, OtherNames("SAP FICO consultant", partsOf(t, `"SAP FICO" AND (consultant OR analyst)`)))
	assert.Empty(t, OtherNames("data engineer", partsOf(t, `"data engineer" AND snowflake`)))
	assert.Empty(t, OtherNames("data engineer", partsOf(t, `"data engineer" AND ("data analyst" OR accountant)`)), "what they must have as well")
	assert.Empty(t, OtherNames("data engineer", partsOf(t, `engineer OR analyst`)), "wider than the role")
	assert.Equal(t, []string{"talent partner"}, OtherNames("recruiter", partsOf(t, `"talent partner" AND accountant`)), "the role in other words")
	assert.Equal(t, []string{"finance manager"}, OtherNames("senior accountant", partsOf(t, `senior AND (accountant OR "finance manager")`)))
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
		"any candidate":                        "",
		"staff":                                "",
		// Job titles that start as an answer without a role may.
		"talent acquisition specialists": "talent acquisition specialist",
		"Talent Acquisition Manager":     "Talent Acquisition Manager",
		"talent acquisition":             "talent acquisition",
		"staff nurses":                   "staff nurse",
		"Staff Accountant":               "Staff Accountant",
		"people operations manager":      "people operations manager",
		"any business analyst":           "business analyst",
		// More than one job.
		"accountants and finance managers":     "accountant or finance manager",
		"business analysts or project manager": "business analyst or project manager",
		"Business Analyst / Project Manager":   "Business Analyst or Project Manager",
		"SAP FICO consultants or analysts":     "SAP FICO consultant or SAP FICO analyst",
		"sales or marketing executives":        "sales executive or marketing executive",
		"BA or business analyst":               "BA",
		// One.
		"sales and marketing manager":       "sales and marketing manager",
		"Head of Sales and Marketing":       "Head of Sales and Marketing",
		"HR & Admin Executive":              "HR & Admin Executive",
		"business analysts in KL or Penang": "business analyst",
		"business analysts with SQL or dbt": "business analyst",
		"SAP FI/CO Consultant":              "SAP FI/CO Consultant",
	} {
		assert.Equal(t, want, CleanRole(in), in)
	}
}

// The role Bola wrote stands, a boolean's title far from it is asked for
// too, and one that is no job title leaves it to the boolean.
func TestTheRoleASearchIsRankedFor(t *testing.T) {
	for _, c := range []struct{ given, boolean, want string }{
		{"business analyst", `"business analyst" OR "business analysis"`, "business analyst"},
		{"accountant", `accountant OR "finance manager"`, "accountant or finance manager"},
		{"accountant or finance manager", `accountant OR "finance manager"`, "accountant or finance manager"},
		{"SAP FICO consultant", `"SAP FICO" AND (consultant OR manager)`, "SAP FICO consultant or SAP FICO manager"},
		{"business analyst", `"business analyst" OR "operations analyst"`, "business analyst"}, // another name for it
		// Only a title beside the role is asked for: not one they must have as well, nor any title of a search wider than the role.
		{"finance manager", `"finance manager" AND accountant`, "finance manager"},
		{"finance manager", `accountant AND "finance manager"`, "finance manager"},
		{"finance manager", `"finance manager" AND (accountant OR auditor)`, "finance manager"},
		{"", `"finance manager" AND accountant`, "finance manager"},
		{"project manager", `manager OR analyst OR executive OR engineer`, "project manager"},
		{"head of finance", `"finance director" OR "finance analyst"`, "head of finance"},
		{"talent acquisition specialist", `"talent acquisition"`, "talent acquisition specialist"},
		{"candidates", `"staff nurse"`, "staff nurse"},
		{"people who know Snowflake", `snowflake`, ""},
		{"", `snowflake`, ""},
		{"", `accountant OR "human resources and general administration manager" OR "regional customer relationship management director"`,
			"accountant or human resources and general administration manager"}, // as many as a role has room for
	} {
		assert.Equal(t, c.want, RoleFor(c.given, partsOf(t, c.boolean)), "%s: %s", c.given, c.boolean)
	}
}
