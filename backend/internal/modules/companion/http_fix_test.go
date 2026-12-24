package companion

import (
	"encoding/json"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The whole answer as a companion is given it, with fixes of every kind: the
// companion's own test (test/healshared.test.mjs) takes the same file, and
// keeps and uses every fix in it.
func TestTheAnswerACompanionHealsWithIsTheOneItsOwnTestTakes(t *testing.T) {
	file := serversFile(t)
	name := recipe(t, `{"v": 1, "from": "main", "steps": [{"find": "[componentkey^=\"org.header\"] h2"}, {"keep": "visible"}, {"nth": 0}]}`)
	facts := recipe(t, `{"v": 1, "from": "main", "steps": [{"find": "dt"}, {"text": ["industry", "company size", "website"]}, {"outside": "aside, nav"}],
		"value": [{"part": 3}, {"next": "dd > p"}, {"nth": 0}]}`)
	person := recipe(t, `{"v": 1, "from": "scope", "steps": [{"find": "h3"}, {"named": true}, {"up": "div", "max": 2}, {"has": "a[href*=\"/in/\"]"}, {"links": "in"}]}`)
	const applied, trial = "cfx_01jf8z3k4m5n6p7q8r9s0t1v2w", "cfx_01jf8z3k4m5n6p7q8r9s0t1v2x"
	overrides := []Override{
		{Key: "jobs.card", FixID: applied, Value: PlaceValue{Selectors: append([]string{"[data-view-name=\"job-card\"]"}, file.Find["jobs.card"][0])}},
		{Key: "about.facts", FixID: applied, Value: PlaceValue{Recipes: []Recipe{facts}}},
		{Key: "hr.person.name", FixID: applied, Value: PlaceValue{Recipes: []Recipe{person}}},
		{Key: "about.name", FixID: applied, Value: PlaceValue{Selectors: []string{"main h2"}}},
		{Key: "messages.fileButton", FixID: applied, Value: PlaceValue{Selectors: []string{"button"}}}, // what is pressed: never served
	}
	heal := Heal{FileVersion: file.Version, Find: file.Find, Fixed: ServedFixes(file, overrides), TrialID: trial, TrialUntil: time.Date(2026, 12, 24, 9, 0, 0, 0, time.UTC),
		Trial:    TrialFixes(file, trial, []FixChange{{Key: "about.name", RecipesAfter: []Recipe{name}}, {Key: "company.cardName", After: []string{"h3 a"}}}),
		Baseline: []string{"company_about", "people_search"}}
	out, err := toPageLocations(Served(file, overrides), heal, []string{"connect"})
	require.NoError(t, err)
	got, err := json.MarshalIndent(out, "", "  ")
	require.NoError(t, err)
	want, err := os.ReadFile("testdata/healanswer.json")
	require.NoError(t, err)
	assert.JSONEq(t, string(want), string(got), "changed on purpose? then testdata/healanswer.json too, and see that the companion takes it")
	assert.NotContains(t, string(got), `"key": "messages.fileButton"`)
}
