package companion

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// serversFile is the page locations the server ships.
func serversFile(t *testing.T) PageLocations {
	t.Helper()
	f, err := ParsePageLocations(pageLocationsFile)
	require.NoError(t, err)
	require.NoError(t, f.Complete())
	return f
}

func recipe(t *testing.T, data string) Recipe {
	t.Helper()
	var r Recipe
	require.NoError(t, json.Unmarshal([]byte(data), &r))
	return r
}

func TestTheServersFileSaysWhatEveryPlaceIs(t *testing.T) {
	f := serversFile(t)
	for key := range f.Find {
		assert.Contains(t, f.Places, key)
	}
	for _, key := range []string{"pdf.menuItem", "messages.fileButton", "messages.link", "search.next", "jobs.nextButton", "recruiter.keywords", "hr.toolbar",
		"hr.locationField", "access.captcha"} {
		assert.True(t, f.Pinned(key), "%s chooses what the companion clicks, types in or scrolls", key)
	}
	assert.False(t, f.Pinned("hr.card"))
	assert.True(t, f.Pinned("made.up"), "a place it says nothing about is never fixed")
	assert.Equal(t, classOwner, f.Places["company.header"].Class, "it only says which part of the page names the company")
	assert.NotContains(t, FixPlaces(f, "company_people", nil), "company.header", "and is often not there on a page that works")
	assert.Equal(t, classOwner, f.Places["hr.person.link"].Class, "who is read is the owner's to decide")
	assert.Error(t, PageLocations{Version: 1, Find: f.Find}.Complete(), "the server's own must say it")
}

func TestAPageLocationsFileWithAnInconsistentPlaceIsRefused(t *testing.T) {
	const find = `{"version": 2, "find": {"hr.card": ["li"]}, `
	good := find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "all"},
		"about.name": {"kind": "name", "cls": "auto", "mode": "first", "scope": "hr.card"}},
		"recipes": {"about.name": [{"v": 1, "from": "main", "steps": [{"find": "h1"}]}]}, "reads": {"people_search": ["hr.card", "about.name"]}}`
	_, err := ParsePageLocations([]byte(good))
	require.NoError(t, err)
	for name, file := range map[string]string{
		"a kind of its own":         find + `"places": {"hr.card": {"kind": "thing", "cls": "auto", "mode": "all"}}}`,
		"a class of its own":        find + `"places": {"hr.card": {"kind": "card", "cls": "free", "mode": "all"}}}`,
		"a mode of its own":         find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "some"}}}`,
		"found in no place":         find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "all", "scope": "gone"}}}`,
		"a place not said":          find + `"places": {"hr.other": {"kind": "card", "cls": "auto", "mode": "all"}}}`,
		"neither found nor recipes": find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "all"}, "x.y": {"kind": "any", "cls": "auto", "mode": "all"}}}`,
		"both":                      find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "first"}}, "recipes": {"hr.card": [{"v": 1, "from": "main", "steps": [{"find": "h1"}]}]}}`,
		"a recipe that is not one":  find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "all"}, "x.y": {"kind": "any", "cls": "auto", "mode": "first"}}, "recipes": {"x.y": [{"v": 1, "from": "main", "steps": [{"click": "h1"}]}]}}`,
		"a read of no place":        find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "all"}}, "reads": {"people_search": ["gone"]}}`,
		"a read named badly":        find + `"places": {"hr.card": {"kind": "card", "cls": "auto", "mode": "all"}}, "reads": {"People": ["hr.card"]}}`,
	} {
		_, err := ParsePageLocations([]byte(file))
		assert.Error(t, err, name)
	}
}

// The values the companion's validHeal and the AI worker's unusable answer
// too (testdata/healcases.json): a fix kept here is never one they refuse.
func TestAFixMayOnlyGiveAPlaceWhatTheCompanionTakes(t *testing.T) {
	f := serversFile(t)
	data, err := os.ReadFile("testdata/healcases.json")
	require.NoError(t, err)
	var shared struct {
		Values []struct {
			Name  string     `json:"name"`
			Key   string     `json:"key"`
			Value PlaceValue `json:"value"`
			OK    bool       `json:"ok"`
		} `json:"values"`
	}
	require.NoError(t, json.Unmarshal(data, &shared))
	require.GreaterOrEqual(t, len(shared.Values), 30)
	for _, c := range shared.Values {
		why := f.CheckValue(c.Key, c.Value)
		assert.Equal(t, c.OK, why == "", "%s: %q", c.Name, why)
	}
}

func TestFixPlacesAreThoseTheReadLookedForButNeverWhatIsClickedOrAbsentByDesign(t *testing.T) {
	f := serversFile(t)
	assert.Equal(t, []string{"job.workspace"}, FixPlaces(f, "job_ad", []string{"access.captcha", "job.verified", "job.workspace", "unknown.place"}))
	inside := FixPlaces(f, "job_ad", []string{"job.panel", "access.captcha"})
	for _, key := range []string{"job.panel", "job.title", "job.company", "job.location", "job.description"} {
		assert.Contains(t, inside, key, "the panel is gone: what is read in it was never looked for")
	}
	assert.NotContains(t, inside, "job.about", "found elsewhere, and not looked for")
	all := FixPlaces(f, "people_search", nil)
	assert.Contains(t, all, "hr.person.link", "an older companion's sample says none: the read's own")
	assert.NotContains(t, all, "hr.toolbar")
	assert.NotContains(t, all, "hr.person.place", "it may well be absent")
	assert.Empty(t, FixPlaces(f, "people_search", []string{"access.captcha"}), "it looked for none of its own")
	assert.Empty(t, FixPlaces(f, "profile_pdf", nil), "every place of it is clicked: one for a developer")
	assert.NotContains(t, FixableReads(f), "profile_pdf")
	assert.Contains(t, FixableReads(f), "company_about")
}
