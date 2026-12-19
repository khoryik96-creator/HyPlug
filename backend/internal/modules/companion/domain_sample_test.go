package companion

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A sample as pagesample.js makes it, of a made-up people search.
func goodSample() []SampleNode {
	return []SampleNode{
		{Tag: "main", Depth: 0, Attrs: map[string]string{"class": "b9rkva b9rjxw", "aria-label": "Search results"}},
		{Tag: "div", Depth: 1, Attrs: map[string]string{"componentkey": "SearchResults_SearchResultsFilterBar", "role": "toolbar"}},
		{Tag: "button", Depth: 2, Attrs: map[string]string{"aria-label": "Current companies filter. {{company}} filter is currently applied"}, Text: "{{company}}"},
		{Tag: "ul", Depth: 1, Attrs: map[string]string{"role": "list", "componentkey": "SearchResults_0000000000_list"}},
		{Tag: "li", Depth: 2, Attrs: map[string]string{"role": "listitem", "componentkey": "entity-collection-item-~"}},
		{Tag: "a", Depth: 3, Attrs: map[string]string{"href": "https://www.linkedin.com/in/*", "aria-label": "View Aa·3 Aa·6 a·5 Aa#a·10 profile"}},
		{Tag: "span", Depth: 4, Attrs: map[string]string{"aria-hidden": "true"}, Text: "Aa·3 Aa·6 a·5 Aa·8"},
		{Tag: "p", Depth: 3, Text: "May 2021 - Present · 3 yrs"},
		{Tag: "a", Depth: 3, Attrs: map[string]string{"href": "/company/acme-sdn-bhd/"}, Text: "{{company}}"},
		{Tag: "a", Depth: 3, Attrs: map[string]string{"class": "ui-attachment__download-button", "href": "https://www.linkedin.com/dms/*", "download": ""},
			Text: "Download Aa#A·21"},
		{Tag: "img", Depth: 3, Attrs: map[string]string{"alt": "Aa·5 Aa·8 photo"}},
		{Tag: "iframe", Depth: 1, Attrs: map[string]string{"src": "external#captcha"}},
		{Tag: "div", Depth: 0, Attrs: map[string]string{"popover": "", "role": "dialog", "aria-label": "Add a location"}},
		{Tag: "label", Depth: 1, Attrs: map[string]string{"for": "geo-1"}, Text: "{{country}}"},
	}
}

func TestASampleAsTheCompanionScrubsItIsKept(t *testing.T) {
	require.NoError(t, CheckSample(goodSample()))
}

func TestASampleWithAnythingPersonalIsRefusedWithoutSayingWhat(t *testing.T) {
	for name, change := range map[string]func(n []SampleNode){
		"a name as text":            func(n []SampleNode) { n[6].Text = "Nur Aisyah binti Abdullah" },
		"a Chinese name":            func(n []SampleNode) { n[6].Text = "陈美玲" },
		"an Indian name in a label": func(n []SampleNode) { n[5].Attrs["aria-label"] = "View Priya Ramasamy's profile" },
		"a profile's address":       func(n []SampleNode) { n[5].Attrs["href"] = "https://www.linkedin.com/in/priya-ramasamy/" },
		"an email":                  func(n []SampleNode) { n[7].Text = "mei.ling.tan@example.com" },
		"a phone number":            func(n []SampleNode) { n[7].Text = "+60 12-345 6789" },
		"a message":                 func(n []SampleNode) { n[7].Text = "Hi Priya, please send your CV" },
		"a long number in an id":    func(n []SampleNode) { n[13].Attrs["for"] = "member-4012345678" },
		"a member's id in an id":    func(n []SampleNode) { n[1].Attrs["id"] = "SearchResultsACoAAExampleId0Zz9Yy8Xx7Ww6Vv5Uu4T" },
		"a coded id in an id":       func(n []SampleNode) { n[1].Attrs["id"] = "result-a1b2c3d4e5" },
		"a coded id in a key":       func(n []SampleNode) { n[4].Attrs["componentkey"] = "entity-collection-item-ACoAABcd12" },
		"a number in a key":         func(n []SampleNode) { n[3].Attrs["componentkey"] = "SearchResults_4012345678_list" },
		"a name in an aria state":   func(n []SampleNode) { n[6].Attrs["aria-hidden"] = "Mei Tan" },
		"a file name":               func(n []SampleNode) { n[9].Attrs["download"] = "Siti_CV.pdf" },
		"a photo's address":         func(n []SampleNode) { n[10].Attrs["src"] = "https://media.licdn.com/priya.jpg" },
		"another attribute":         func(n []SampleNode) { n[6].Attrs["data-name"] = "Mei Tan" },
		"what was typed":            func(n []SampleNode) { n[6].Attrs["value"] = "a note" },
		"a person's site":           func(n []SampleNode) { n[8].Attrs["href"] = "https://meitan.example/" },
		"a jump in depth":           func(n []SampleNode) { n[7].Depth = 6 },
		"a bad tag":                 func(n []SampleNode) { n[7].Tag = "p onclick" },
	} {
		nodes := goodSample()
		change(nodes)
		err := CheckSample(nodes)
		require.Error(t, err, name)
		assert.NotRegexp(t, `Aisyah|陈|Priya|meitan|example|4012345678|ACoAA|a1b2c3|Siti|Mei`, err.Error(), "%s: the error never says what", name)
	}
	assert.Error(t, CheckSample(nil))
	big := make([]SampleNode, maxSampleNodes+1)
	for i := range big {
		big[i] = SampleNode{Tag: "div"}
	}
	assert.Error(t, CheckSample(big))
}

func TestScrubbedTextKeepsOnlyLinkedInsWordsAskedValuesAndShapes(t *testing.T) {
	for _, ok := range []string{"All filters", "Show more", "Page 2", "Jan 2019 - Dec 2021", "{{keywords}} Aa·4 · 3 yrs 2 mos",
		"Aa·5 Aa·8, {{country}}", "(Aa·3)", "3rd+", "Aa#a·35", ""} {
		assert.True(t, ScrubbedText(ok), ok)
	}
	for _, bad := range []string{"Mei Tan", "Tan Mei Ling", "Kumar", "RM 12,000", "Siti_CV.pdf", "{{name}}", "12345", strings.Repeat("Next ", 70)} {
		assert.False(t, ScrubbedText(bad), bad)
	}
}

func TestServedPageLocationsPutTheAgencysFixesOverTheFileWithAHigherVersion(t *testing.T) {
	file := PageLocations{Version: 3, Find: map[string][]string{"hr.card": {"li.old"}, "profile.name": {"h1"}}}
	same := Served(file, nil)
	assert.Equal(t, 3, same.Version, "no fix: the file as it is")
	got := Served(file, map[string][]string{"hr.card": {"div.new", "li.old"}, "gone.place": {"div"}, "profile.name": {"h1 { x }"}})
	assert.Equal(t, 1003, got.Version)
	assert.Equal(t, []string{"div.new", "li.old"}, got.Find["hr.card"])
	assert.Equal(t, []string{"h1"}, got.Find["profile.name"], "selectors a companion would refuse are not served")
	assert.NotContains(t, got.Find, "gone.place")
	assert.Equal(t, []string{"li.old"}, file.Find["hr.card"], "the file itself is untouched")
}

func TestFixPlacesAreThoseTheReadLookedForButNeverThoseAbsentByDesign(t *testing.T) {
	file := PageLocations{Version: 1, Find: map[string][]string{"hr.card": {"li"}, "hr.toolbar": {"[role=toolbar]"}, "access.captcha": {"iframe"},
		"profile.name": {"h1"}}}
	got := FixPlaces(file, "people_search", []string{"access.captcha", "hr.card", "unknown.place"})
	assert.Equal(t, []Place{{Key: "hr.card", Selectors: []string{"li"}}}, got)
	byRead := FixPlaces(file, "people_search", nil)
	assert.Equal(t, []string{"hr.card", "hr.toolbar"}, []string{byRead[0].Key, byRead[1].Key}, "an older companion's: by its kind of read")
}

func TestFixChangesKeepOnlyCheckedSelectorsForPlacesAskedAbout(t *testing.T) {
	places := []Place{{Key: "hr.card", Selectors: []string{"li.old"}}, {Key: "hr.toolbar", Selectors: []string{"nav"}}}
	got := FixChanges(places, []Proposal{
		{Key: "hr.card", Selectors: []string{"div[role=listitem]", "div[role=listitem]", "li.old"}, FoundAfter: 10},
		{Key: "hr.card", Selectors: []string{"p"}, FoundAfter: 3},                 // one per place
		{Key: "hr.toolbar", Selectors: []string{"div{x}"}, FoundAfter: 1},         // refused by a companion
		{Key: "profile.name", Selectors: []string{"h2"}, FoundAfter: 1},           // not asked about
		{Key: "hr.toolbar", Selectors: []string{"nav"}, FoundAfter: 1},            // no change
		{Key: "hr.toolbar", Selectors: []string{"[role=toolbar]"}, FoundAfter: 0}, // finds nothing
	})
	require.Len(t, got, 1)
	assert.Equal(t, FixChange{Key: "hr.card", Before: []string{"li.old"}, After: []string{"div[role=listitem]", "li.old"}, FoundAfter: 10}, got[0])
}

func TestAnOlderCompanionsCodedIDsAreTakenOutAndTheRestOfItsSampleKept(t *testing.T) {
	nodes := goodSample()
	nodes[1].Attrs["id"] = "SearchResultsACoAAExampleId0Zz9Yy8Xx7Ww6Vv5Uu4T" // a member's, as 1.23.2 sent it
	nodes[4].Attrs["aria-labelledby"] = "title-1 SearchResultsACoAAExampleId0Zz9Yy8Xx7Ww6Vv5Uu4T"
	nodes[13].Attrs["for"] = "geo-a1b2c3d4e5"
	require.Error(t, CheckSample(nodes))
	DropCodedIDs(nodes)
	require.NoError(t, CheckSample(nodes))
	assert.NotContains(t, nodes[1].Attrs, "id")
	assert.Equal(t, "title-1", nodes[4].Attrs["aria-labelledby"], "the plain id it pointed to stays")
	assert.NotContains(t, nodes[13].Attrs, "for")
	assert.Equal(t, "SearchResults_SearchResultsFilterBar", nodes[1].Attrs["componentkey"], "the rest as it was")
	plain := goodSample()
	DropCodedIDs(plain)
	assert.Equal(t, goodSample(), plain, "a plain sample is left as it is")
}
