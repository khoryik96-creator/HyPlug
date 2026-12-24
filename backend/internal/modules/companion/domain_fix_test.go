package companion

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestServedPageLocationsPutTheAgencysFixesOverTheFileWithAHigherVersion(t *testing.T) {
	file := serversFile(t)
	card := file.Find["hr.card"]
	same := Served(file, nil)
	assert.Equal(t, file.Version, same.Version, "no fix: the file as it is")
	assert.Nil(t, same.Places, "what the places are stays here: an older companion refuses a file with more")

	got := Served(file, []Override{
		{Key: "hr.card", FixID: "f", Value: PlaceValue{Selectors: []string{"div.new", "li.old"}}},
		{Key: "gone.place", FixID: "f", Value: PlaceValue{Selectors: []string{"div"}}},
		{Key: "profile.name", FixID: "f", Value: PlaceValue{Selectors: []string{"h1 { x }"}}},
		{Key: "messages.fileButton", FixID: "f", Value: PlaceValue{Selectors: []string{"button"}}},
		{Key: "jobs.card", FixID: "f", Value: PlaceValue{Selectors: []string{"div"}}, Base: &PlaceValue{Selectors: []string{"li.before"}}},
	})
	assert.Equal(t, file.Version+1000, got.Version)
	assert.Equal(t, []string{"div.new", "li.old"}, got.Find["hr.card"])
	assert.Equal(t, file.Find["profile.name"], got.Find["profile.name"], "selectors a companion would refuse are not served")
	assert.Equal(t, file.Find["messages.fileButton"], got.Find["messages.fileButton"], "what is clicked is never a fix's")
	assert.Equal(t, file.Find["jobs.card"], got.Find["jobs.card"], "made for a value the file no longer has")
	assert.NotContains(t, got.Find, "gone.place")
	assert.Equal(t, card, file.Find["hr.card"], "the file itself is untouched")
	recipes := []Recipe{recipe(t, `{"v": 1, "from": "main", "steps": [{"find": "h2"}]}`)}
	assert.Equal(t, file.Version, Served(file, []Override{{Key: "about.name", Value: PlaceValue{Recipes: recipes}}}).Version,
		"a fix with recipes only is nothing to an older companion")
}

func TestServedFixesSayWhatValueTheyAreOver(t *testing.T) {
	file := serversFile(t)
	recipes := []Recipe{recipe(t, `{"v": 1, "from": "main", "steps": [{"find": "h2"}]}`)}
	got := ServedFixes(file, []Override{
		{Key: "hr.card", FixID: "fix_2", Value: PlaceValue{Selectors: []string{"div"}}},
		{Key: "about.name", FixID: "fix_1", Value: PlaceValue{Recipes: recipes}},
		{Key: "messages.link", FixID: "fix_2", Value: PlaceValue{Selectors: []string{"a"}}},
	})
	require.Len(t, got, 2, "never one of what is clicked")
	assert.Equal(t, ServedFix{Key: "about.name", Fix: "fix_1", Base: PlaceValue{Recipes: file.Recipes["about.name"]}, Value: PlaceValue{Recipes: recipes}}, got[0])
	assert.Equal(t, PlaceValue{Selectors: file.Find["hr.card"]}, got[1].Base)
	data, err := json.Marshal(got[0].Value)
	require.NoError(t, err)
	assert.JSONEq(t, `{"recipes": [{"v": 1, "from": "main", "steps": [{"find": "h2"}]}]}`, string(data), "one of the two, never both")
	assert.Len(t, TrialFixes(file, "fix_3", []FixChange{{Key: "hr.card", After: []string{"div"}}, {Key: "pdf.menuItem", After: []string{"div"}}}), 1)
}

func TestFixChangesKeepOnlyValuesThatPassForPlacesAskedAbout(t *testing.T) {
	file := serversFile(t)
	now := file.Find["hr.card"]
	h2 := recipe(t, `{"v": 1, "from": "scope", "steps": [{"find": "h2"}]}`)
	click := recipe(t, `{"v": 1, "from": "scope", "steps": [{"click": "h2"}]}`)
	places := []string{"hr.card", "hr.cardName", "hr.person.name", "hr.person.title", "hr.toolbar"}
	got := FixChanges(file, places, file.Base, []string{"p1", "p2"}, []Proposal{
		{Key: "hr.card", Value: PlaceValue{Selectors: []string{"div[role=listitem]", "div[role=listitem]", now[0]}}, FoundAfter: 10, Confidence: "high", Source: "seed",
			Results: []FixResult{{Sample: "p1", Kind: "failed", Passed: true, Found: 10}, {Sample: "other", Kind: "failed", Passed: true, Found: 1}}},
		{Key: "hr.card", Value: PlaceValue{Selectors: []string{"p"}}, FoundAfter: 3},                   // one per place
		{Key: "hr.toolbar", Value: PlaceValue{Selectors: []string{"[role=toolbar]"}}, FoundAfter: 1},   // what the companion clicks in
		{Key: "profile.name", Value: PlaceValue{Selectors: []string{"h2"}}, FoundAfter: 1},             // not asked about
		{Key: "hr.cardName", Value: file.Base("hr.cardName"), FoundAfter: 1},                           // no change
		{Key: "hr.person.name", Value: PlaceValue{Recipes: []Recipe{h2}}, FoundAfter: 0},               // finds nothing
		{Key: "hr.person.title", Value: PlaceValue{Recipes: []Recipe{click}}, FoundAfter: 1},           // it would click
		{Key: "hr.person.title", Value: PlaceValue{Recipes: []Recipe{h2}}, FoundAfter: 1, Source: "x"}, // the next that passes
	})
	require.Len(t, got, 2)
	assert.Equal(t, FixChange{Key: "hr.card", Before: now, After: []string{"div[role=listitem]", now[0]}, FoundAfter: 10, Confidence: "high", Source: "seed",
		Results: []FixResult{{Sample: "p1", Kind: "failed", Passed: true, Found: 10}}}, got[0], "results of the pages sent only")
	assert.Equal(t, "hr.person.title", got[1].Key)
	assert.Equal(t, []Recipe{h2}, got[1].RecipesAfter)
	assert.Equal(t, file.Recipes["hr.person.title"], got[1].RecipesBefore)
	assert.Empty(t, got[1].After)
	assert.Equal(t, ConfidenceMedium, got[1].Confidence, "not said: not sure")
	assert.Empty(t, got[1].Source)
}
