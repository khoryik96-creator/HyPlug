package emails

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// What Outlook is asked, way by way.
func askedOf(typed string) map[string]string {
	out := map[string]string{}
	for _, ask := range readMailSearch(typed).asks() {
		out[ask.kind] = ask.query
	}
	return out
}

// A search is asked of Outlook in its subjects, among its people, as a phrase
// and as words anywhere. No sign or capital in it is an order to Microsoft,
// and nothing typed can close the quotes it is asked in.
func TestAMailSearchIsAskedOfOutlookInSeveralWays(t *testing.T) {
	for typed, want := range map[string]map[string]string{
		"Head of Group Finance": { // a small word is in most emails, and in no name
			"subject": `"subject:head AND subject:group AND subject:finance"`,
			"phrase":  `"\"Head of Group Finance\""`,
			"words":   `"head of group finance"`,
		},
		"  Finance + AI ": { // a plus and a minus are orders to Microsoft
			"subject": `"subject:finance AND subject:ai"`,
			"names":   `"participants:finance AND participants:ai"`,
			"phrase":  `"\"Finance + AI\""`,
			"words":   `"finance ai"`,
		},
		"HR AND ADMIN": { // so are AND, OR and NOT in capitals
			"subject": `"subject:hr AND subject:admin"`,
			"phrase":  `"\"HR AND ADMIN\""`,
			"words":   `"hr and admin"`,
		},
		"RE: FW: CVs Review - Head of Finance (5+2)": { // a subject copied whole
			"subject": `"subject:cvs AND subject:review AND subject:head AND subject:finance AND subject:5 AND subject:2"`,
			"phrase":  `"\"CVs Review - Head of Finance (5+2)\""`,
			"words":   `"cvs review head of finance 5 2"`,
		},
		"Nadia O'Brien": {
			"subject": `"subject:nadia AND subject:o'brien"`,
			"names":   `"participants:nadia AND participants:o'brien"`,
			"phrase":  `"\"Nadia O'Brien\""`,
			"words":   `"nadia o'brien"`,
		},
		"onboarding": { // one word is its own phrase
			"subject": `"subject:onboarding"`,
			"names":   `"participants:onboarding"`,
			"words":   `"onboarding"`,
		},
		"<Nadia@Example.test>": { // an address stays whole, and is looked for among people
			"names": `"participants:nadia@example.test"`,
			"words": `"nadia@example.test"`,
		},
		`"group finance" manager`: { // in double quotes: together
			"subject": `"subject:group AND subject:finance AND subject:manager"`,
			"names":   `"participants:group AND participants:finance AND participants:manager"`,
			"words":   `"\"group finance\" manager"`,
		},
		"“Head of Finance”": { // the quotes a phone types
			"subject": `"subject:head AND subject:finance"`,
			"words":   `"\"head of finance\""`,
		},
		`a "loose quote`: {
			"subject": `"subject:loose AND subject:quote"`,
			"phrase":  `"\"a  loose quote\""`,
			"words":   `"a loose quote"`,
		},
		"Daniel\\\nTan\\": { // a backslash would escape the closing quote
			"subject": `"subject:daniel AND subject:tan"`,
			"names":   `"participants:daniel AND participants:tan"`,
			"phrase":  `"\"Daniel  Tan\""`,
			"words":   `"daniel tan"`,
		},
		"2027 budget": { // a number is no name
			"subject": `"subject:2027 AND subject:budget"`,
			"phrase":  `"\"2027 budget\""`,
			"words":   `"2027 budget"`,
		},
		"林美玲": {"subject": `"subject:林美玲"`, "names": `"participants:林美玲"`, "words": `"林美玲"`},
		"the": {"words": `"the"`},
		// Outlook's own search words work as in Outlook.
		"from:nadia offer":                     {"as typed": `"from:nadia offer"`},
		`subject:"Offer letter" received>2026`: {"as typed": `"subject:\"Offer letter\" received>2026"`},
		"(from:nadia OR to:siti)":              {"as typed": `"(from:nadia OR to:siti)"`},
		"???":                                  {"as typed": `"???"`},
		" \t ":                                 {},
	} {
		assert.Equal(t, want, askedOf(typed), "%q", typed)
	}
	// A heading copied with its colon is no order: it has a space after it.
	assert.Equal(t, `"offer letter"`, askedOf("Subject: Offer letter")["words"])
	assert.Equal(t, `"job title director"`, askedOf("Job Title: Director")["words"])
	// Too many words for Outlook to look for one by one: the longest.
	long := askedOf("one two three four five six seventh eighth ninth tenth")["subject"]
	assert.Equal(t, `"subject:one AND subject:three AND subject:four AND subject:five AND subject:seventh AND subject:eighth AND subject:ninth AND subject:tenth"`, long)
	// Nor is a name that long.
	assert.NotContains(t, askedOf("senior regional finance tax audit manager malaysia"), "names")
	// No longer than the list allows.
	assert.Equal(t, `"`+strings.Repeat("é", mailSearchLength)+`"`, askedOf(strings.Repeat("é", 400))["words"])
	// The ways that find the best answers come first; the last finds the words anywhere.
	asks := readMailSearch("Nadia Rahman").asks()
	kinds := []string{}
	for _, ask := range asks {
		kinds = append(kinds, ask.kind)
	}
	assert.Equal(t, []string{"subject", "names", "phrase", "words"}, kinds)
	assert.Equal(t, []mailFit{fitWords, fitWords, fitText, fitApart}, []mailFit{asks[0].fit, asks[1].fit, asks[2].fit, asks[3].fit})
	one := readMailSearch("onboarding").asks()
	assert.Equal(t, fitText, one[len(one)-1].fit, "one word is always together")
}

// How well an email answers is told by its subject and its people: the words
// together in one of them, or each of them somewhere there.
func TestHowWellAnEmailAnswersASearch(t *testing.T) {
	people := func(names ...string) []string { return names }
	for _, c := range []struct {
		typed, subject   string
		names, addresses []string
		want             mailFit
	}{
		// The words together, in order, signs and capitals apart.
		{typed: "Head of Group Finance", subject: "RE: CVs Review - Head of Group Finance + AI (5+2)", want: fitExact},
		{typed: "head of group finance + ai", subject: "RE: CVs Review - Head of Group Finance + AI (5+2)", want: fitExact},
		{typed: "RE: CVs Review - Head of Finance", subject: "Automatic reply: CVs Review - Head of Finance", want: fitExact},
		{typed: "CV review", subject: "CVs Review", want: fitExact},
		{typed: "O'Brien", subject: "Notes from O’Brien", want: fitExact},
		{typed: "obrien", names: people("Nadia O'Brien"), want: fitExact},
		{typed: "Muller", names: people("Dana Müller"), want: fitExact}, // an accent is no gap in a word
		{typed: "e-commerce", subject: "E-Commerce Manager", want: fitExact},
		{typed: "美玲", subject: "面试 林美玲", want: fitExact},
		{typed: "Nadia Rahman", names: people("Nadia Rahman"), want: fitExact},
		{typed: "Rahman", names: people("Recruiter", "Nadia Rahman"), want: fitExact},
		{typed: "nadia@example.test", addresses: people("nadia@example.test"), want: fitExact},
		{typed: "northwind", addresses: people("mei.tan@northwind.test"), want: fitExact},
		// Every word there, in any order, or as the beginning of a word.
		{typed: "Head of Group Fin", subject: "Head of Group Finance", want: fitWords},
		{typed: "finance head", subject: "Head of Finance", want: fitWords},
		{typed: "Nadia Rahman", names: people("Rahman, Nadia"), want: fitWords},
		{typed: "nadia offer", subject: "Offer letter", names: people("Nadia Rahman"), want: fitWords},
		{typed: "nadia@exam", addresses: people("nadia@example.test"), want: fitWords},
		{typed: "dana lim", addresses: people("danalim@example.test"), want: fitWords},
		{typed: `"group finance" head`, subject: "Head of Group Finance", want: fitWords},
		{typed: "Head of Group Finance", subject: "Head of Finance, Group", want: fitWords},
		// Not from these: only its text can answer.
		{typed: "Head of Group Finance", subject: "Head of Finance"},
		{typed: "Head of Group Finance", subject: "Director of Group IT Finance", names: people("Hana Aziz"), addresses: people("hana@example.test")},
		{typed: "IT manager", subject: "Items for the manager"}, // too short for the beginning of a word
		{typed: "limited", subject: "Unlimited plan"},           // the middle of a word
		{typed: `"group finance"`, subject: "Finance, group of companies"},
		{typed: `"group fin"`, subject: "Group Finance"}, // in quotes: whole words
		{typed: `"dana goh"`, addresses: people("danalim@example.test")},
		{typed: "li", addresses: people("danalim@example.test")}, // too short for part of an address
		{typed: "from:nadia", subject: "from: nadia", names: people("Nadia Rahman")},
		{typed: "status", subject: "statu"},
	} {
		assert.Equal(t, c.want, readMailSearch(c.typed).fit(c.subject, c.names, c.addresses), "%q in %q, %v, %v", c.typed, c.subject, c.names, c.addresses)
	}
	// Of two ways that found it, the better counts; not known is no answer.
	assert.Equal(t, fitExact, fitExact.better(fitApart))
	assert.Equal(t, fitExact, fitApart.better(fitExact))
	assert.Equal(t, fitText, mailFit(0).better(fitText))
	assert.Equal(t, fitText, fitText.better(0))
}

// HyPlug's copy is searched for every word, a part of one enough: the signs a
// pattern gives a meaning to are only signs.
func TestTheCopyIsSearchedForEveryWord(t *testing.T) {
	for typed, want := range map[string][]string{
		"CVs Review - Head of Finance": {"%cv%", "%review%", "%head%", "%of%", "%finance%"},
		"nadia@exam":                   {"%nadia@exam%"},
		"offer_letter.pdf 50%":         {`%offer\_letter.pdf%`, "%50%"},
		"O’Brien":                      {"%o%", "%brien%"},
		`"group finance"`:              {"%group%", "%finance%"},
		"???":                          {"%???%"},
		"from:nadia":                   {"%from:nadia%"},
		"  ":                           nil,
	} {
		assert.Equal(t, want, readMailSearch(typed).copyPatterns(), "%q", typed)
	}
}
