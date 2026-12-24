package companion

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestACompanionIsOutdatedByANewerOneInUseOrBeforeTheFirstThatHeals(t *testing.T) {
	assert.True(t, Outdated("1.25.4", ""), "it reads some pages by its own code")
	assert.True(t, Outdated("1.25.4", "1.25.4"))
	assert.False(t, Outdated("1.26.0", ""))
	assert.False(t, Outdated("1.26.0", "1.26.0"))
	assert.True(t, Outdated("1.26.0", "1.26.10"))
	assert.False(t, Outdated("1.26.10", "1.26.9"), "numbers, not letters")
	assert.True(t, Outdated("1.26.10", "2.0.0"))
}

func TestAReadThatLookedForNoneOfItsPlacesReadsThePageItsOwnWay(t *testing.T) {
	f := serversFile(t)
	assert.True(t, OnlyItsOwnWay(f, "company_about", []string{"access.captcha"}))
	assert.False(t, OnlyItsOwnWay(f, "company_about", []string{"access.captcha", "about.name"}))
	assert.False(t, OnlyItsOwnWay(f, "company_about", nil), "it does not say")
	assert.False(t, OnlyItsOwnWay(f, "profile_pdf", []string{"pdf.menuItem"}), "no fix can change any place of it")
}

func TestAPageThatHoldsNoneOfTheFactsIsNoChangeOfLinkedIns(t *testing.T) {
	f := serversFile(t)
	page := func(change func(s *Sample)) Sample {
		s := Sample{Read: "company_about", Kind: SampleFailed, Keys: []string{"about.name", "about.facts", "about.overview", "access.captcha"},
			Found: map[string][]int{"about.name": {1}},
			Nodes: []SampleNode{{Tag: "main"}, {Tag: "h1", Depth: 1, Text: "Aa·6 Aa·8"}, {Tag: "p", Depth: 1, Text: "0·2 followers"}}}
		if change != nil {
			change(&s)
		}
		return s
	}
	assert.True(t, NothingFilledIn(f, page(nil)))
	for name, change := range map[string]func(s *Sample){
		"it says a label":            func(s *Sample) { s.Nodes[2].Text = "Company size" },
		"beside its value":           func(s *Sample) { s.Nodes[2].Text = "Industry: Aa·5" },
		"for a screen reader":        func(s *Sample) { s.Nodes[2].Attrs = map[string]string{"aria-label": "Website"} },
		"the name was not found":     func(s *Sample) { s.Found = nil },
		"nor looked for":             func(s *Sample) { s.Keys = []string{"about.facts"} },
		"an older companion's":       func(s *Sample) { s.Keys = []string{"access.captcha"} },
		"the facts were found":       func(s *Sample) { s.Found["about.facts"] = []int{2} },
		"only the page's first part": func(s *Sample) { s.Cut = true },
		"it worked":                  func(s *Sample) { s.Kind = SampleRescued },
		"a read without labelled facts": func(s *Sample) {
			s.Read, s.Keys, s.Found = "experience", []string{"experience.heading"}, map[string][]int{"experience.heading": {1}}
		},
	} {
		assert.False(t, NothingFilledIn(f, page(change)), name)
	}
}
