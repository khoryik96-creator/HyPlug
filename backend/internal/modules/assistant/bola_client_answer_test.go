package assistant

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
)

// factsOf are the facts for a question about these clients, as clientFactsOf gathers them.
func factsOf(q string, of ...NamedClient) *clientFacts {
	said := findquery.Words(q)
	_, taken := ClientsNamed(said, of)
	return &clientFacts{question: q, said: said, ask: AskOfClient(said, taken), of: of, saved: map[string]ClientSaved{}}
}

func withSaved(c NamedClient, terms, benefits bool) NamedClient {
	c.HasTerms, c.HasBenefits = terms, benefits
	return c
}

// answerRow is a chat answer as saved.
type answerRow = store.AssistantAnswer

var northwindSaved = ClientSaved{
	Benefits: []SavedOfClient{
		{Key: "annual_leave", Label: "Annual leave", Text: "18 days\nup to 22 after 5 years"},
		{Key: "medical", Label: "Medical and insurance", Text: "RM 1,200 a year at panel clinics, 14 days of sick leave"},
		{Key: "special", Label: "Special benefits", Text: "Season parking RM 150 a month"},
	},
	Steps: []SavedOfClient{{Key: "reference_check", Label: "Reference check", Text: "Applies\nTwo past managers"}},
}

func TestBolaSaysWhatIsSavedOfAClient(t *testing.T) {
	t.Parallel()
	both := withSaved(someClients[0], true, true)
	bare := withSaved(someClients[1], false, false)
	say := func(q string, of ...NamedClient) string {
		f := factsOf(q, of...)
		f.saved[both.ID] = northwindSaved
		return f.answer()
	}
	for q, want := range map[string]string{
		"what rate did we sign with northwind":       "Here are the terms of business saved for Northwind Trading Sdn Bhd:",
		"northwind's benefits?":                      "The benefits at Northwind Trading Sdn Bhd, in short:",
		"the full list of benefits at northwind":     "Here is all that is saved of the benefits at Northwind Trading Sdn Bhd:",
		"the rate and the benefits with northwind":   "Here are the terms of business saved for Northwind Trading Sdn Bhd, and the benefits in short:",
		"full terms and benefits of northwind":       "Here are the terms of business and all the benefits saved for Northwind Trading Sdn Bhd:",
		"annual leave at northwind":                  "Annual leave at Northwind Trading Sdn Bhd:",
		"annual leave and medical at northwind":      "Annual leave and medical cover at Northwind Trading Sdn Bhd:",
		"does northwind give parking":                "Parking at Northwind Trading Sdn Bhd:",
		"sick leave at northwind":                    "Sick leave at Northwind Trading Sdn Bhd:",
		"what is the pre-offer process at northwind": "The steps before an offer at Northwind Trading Sdn Bhd:",
		"dental at northwind":                        "Nothing saved for Northwind Trading Sdn Bhd says anything about dental & optical. The benefits at Northwind Trading Sdn Bhd, in short:",
		"does northwind give a bonus or gym":         "Nothing saved for Northwind Trading Sdn Bhd says anything about bonus and gym. The benefits at Northwind Trading Sdn Bhd, in short:",
		"the rate and annual leave with northwind":   "Here are the terms of business saved for Northwind Trading Sdn Bhd: Annual leave at Northwind Trading Sdn Bhd:",
	} {
		assert.Equal(t, want, say(q, both), q)
	}
	assert.Equal(t, "No terms of business are saved for Bluewater Logistics yet.", say("rate with bluewater", bare))
	assert.Equal(t, "No benefits are saved for Bluewater Logistics yet.", say("bluewater benefits", bare))
	assert.Equal(t, "No terms of business are saved for Bluewater Logistics yet. No benefits are saved for Bluewater Logistics yet.", say("rate and benefits with bluewater", bare))
	assert.Equal(t, "No terms of business are saved for Bluewater Logistics yet. Here are the terms of business saved for Northwind Trading Sdn Bhd:",
		say("rates for northwind and bluewater", both, bare))
	assert.Equal(t, "No benefits are saved for Bluewater Logistics yet. Annual leave at Northwind Trading Sdn Bhd:", say("annual leave at northwind and bluewater", both, bare))
}

func TestBolaAsksWhichClientIsMeant(t *testing.T) {
	t.Parallel()
	f := factsOf("what is the rate?")
	assert.Equal(t, "Which client do you mean? Tell me the name, or open the client's page and ask again.", f.answer())
	assert.True(t, f.settled(false), "HyPlug asks by itself")

	f = factsOf("northwind rate")
	f.pick = []NamedClient{named("Northwind Air", "northwind air"), named("Northwind Oslo", "northwind oslo")}
	f.ask = AskOfClient(f.said, []bool{true, false})
	assert.Equal(t, "Which client do you mean: Northwind Air or Northwind Oslo?", f.answer())
	assert.True(t, f.settled(false))
	for _, c := range []string{"a", "b", "c", "d"} {
		f.pick = append(f.pick, named("Northwind "+c, "northwind "+c))
	}
	assert.Equal(t, "Which client do you mean: Northwind Air, Northwind Oslo, Northwind a, Northwind b, Northwind c or another one?", f.answer())

	f = factsOf("what rate did we sign with Café Foobar?")
	assert.False(t, f.settled(false), "the AI may know better what is meant")
	assert.True(t, f.settled(true), "with the AI off, HyPlug says what it knows")
	assert.Equal(t, `No client in HyPlug is called "Café Foobar". Ask me with the name as it is in HyPlug, or open the client's page and ask again.`, f.answer())

	for q, want := range map[string][2]bool{ // settled with the AI on, and with it off
		"what is the EPF percentage?":                    {false, false},
		"what are the benefits?":                         {false, false},
		"what are their benefits?":                       {true, true},
		"draft an email about our fee to the new client": {false, false},
		"is our fee normal?":                             {false, false},
		"what are the benefits at Foobar?":               {false, true},
		"what is the rate we signed with X company":      {false, true},
		"what are the benefits with x company":           {false, true},
		"what is the rate for a placement at 8k":         {false, false},
		"what is the rate we signed with 3M":             {false, true},
		"what is the fee for HR":                         {false, false},
		"rate with the client QX":                        {false, true},
	} {
		f := factsOf(q)
		assert.Equal(t, want, [2]bool{f.settled(false), f.settled(true)}, q)
	}
	assert.False(t, (*clientFacts)(nil).settled(true))
}

func TestAMisspeltClientIsFoundAndSaidSo(t *testing.T) {
	t.Parallel()
	all := []NamedClient{
		named("Northwind Trading Sdn Bhd", "northwind trading"), named("Bluewater Logistics", "bluewater logistics"), named("Suria Elektronik", "suria elektronik"),
		named("Maju Foods Bhd", "maju foods"), named("Contoh Digital", "contoh digital"), named("Contoh Logistik", "contoh logistik"), named("Rya Logistik", "rya logistik"),
	}
	for called, want := range map[string]string{
		"nothwind":          "Northwind Trading Sdn Bhd",
		"norhtwind trading": "Northwind Trading Sdn Bhd",
		"blue water":        "Bluewater Logistics",
		"suira":             "Suria Elektronik",
		"majo food":         "Maju Foods Bhd",
		"contho logistik":   "Contoh Logistik",
		"contho":            "Contoh Digital, Contoh Logistik",
		"rye":               "", // too short to tell
		"manager":           "",
		"magnesium":         "",
		"senior":            "",
		"trading":           "",
	} {
		var got []string
		for _, c := range spelt(called, all) {
			got = append(got, c.Name)
		}
		assert.Equal(t, want, strings.Join(got, ", "), called)
	}
	f := factsOf("rate with nothwind", withSaved(all[0], true, false))
	f.called, f.ask.Rest = "Nothwind", nil
	assert.Equal(t, `No client is called "Nothwind". The closest name is Northwind Trading Sdn Bhd. Here are the terms of business saved for Northwind Trading Sdn Bhd:`, f.answer())
}

func TestAClientIsPickedFromThoseNamed(t *testing.T) {
	t.Parallel()
	choice := []NamedClient{named("Northwind Air", "northwind air"), named("Northwind Trading Sdn Bhd", "northwind trading"), named("Northwind Trading Oslo", "northwind trading oslo")}
	pick := func(words string) []string {
		var out []string
		for _, c := range pickedFrom(strings.Fields(words), choice) {
			out = append(out, c.Name)
		}
		return out
	}
	assert.Equal(t, []string{"Northwind Air"}, pick("air"))
	assert.Equal(t, []string{"Northwind Trading Oslo"}, pick("the trading oslo one please"))
	assert.Len(t, pick("trading"), 2)
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, pick("the second one"))
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, pick("sdn bhd"), "by the legal form")
	assert.Empty(t, pick("fifth"))
	assert.Empty(t, pick("never mind"))
	assert.Empty(t, pick("the rate with northwind air"), "asked anew, in full")
	assert.Empty(t, pick("yes please"))
	assert.Empty(t, pick(""))

	choice = []NamedClient{named("Contoh (M) Sdn Bhd", "contoh"), named("Contoh (S) Pte Ltd", "contoh"), named("Contoh", "contoh"), named("First Contoh", "first contoh")}
	assert.Equal(t, []string{"Contoh (M) Sdn Bhd"}, pick("the m one"))
	assert.Equal(t, []string{"Contoh (S) Pte Ltd"}, pick("s"))
	assert.Equal(t, []string{"Contoh"}, pick("contoh"), "the one called just that")
	assert.Equal(t, []string{"First Contoh"}, pick("first"), "its name goes before its place")
}

func TestWhatWasAskedToPickFromIsReadInItsOrder(t *testing.T) {
	t.Parallel()
	air, trading, oslo := named("Northwind Air", "northwind air"), named("Northwind Trading Sdn Bhd", "northwind trading"), named("Northwind Trading", "northwind trading")
	twin := trading
	twin.ID = "comp_twin"
	f := factsOf("northwind rate")
	f.pick = []NamedClient{trading, air}
	assert.Equal(t, []NamedClient{trading, air}, offeredIn(f.answer(), []NamedClient{oslo, air, trading, twin}), "none that is not named whole, each once")
	for i := range clientsToPick {
		f.pick = append(f.pick, named("Northwind "+strings.Repeat("x", i+1), "northwind"))
	}
	assert.Equal(t, []NamedClient{trading, air}, offeredIn(f.answer(), []NamedClient{air, trading}), "of more than it could name")
	oneOr, comma := named("Northwind Fish or Fowl", "northwind fish or fowl"), named("Northwind, Oslo", "northwind oslo")
	f.pick = []NamedClient{oneOr, comma}
	assert.Equal(t, []NamedClient{oneOr, comma}, offeredIn(f.answer(), []NamedClient{comma, air, oneOr}))
	assert.Empty(t, offeredIn(whichClient+"? Tell me the name, or open the client's page and ask again.", []NamedClient{air}))
	assert.Empty(t, offeredIn("Here are the terms of business saved for Northwind Air:", []NamedClient{air}))
}

func TestTheCardsUnderAnAnswerNameTheClientAndTheRows(t *testing.T) {
	t.Parallel()
	c := withSaved(someClients[0], true, true)
	f := factsOf("the rate, parking and steps before an offer with northwind", c)
	f.saved[c.ID] = northwindSaved
	got, err := json.Marshal(f.offers())
	require.NoError(t, err)
	assert.JSONEq(t, `[
		{"kind":"client_terms","label":"","candidateId":"","text":"","company":"Northwind Trading Sdn Bhd","companyId":"comp_northwind trading"},
		{"kind":"client_benefits","label":"","candidateId":"","text":"","company":"Northwind Trading Sdn Bhd","companyId":"comp_northwind trading","items":["special","reference_check"]}
	]`, string(got))

	f = factsOf("northwind's benefits", c)
	f.saved[c.ID] = northwindSaved
	require.Len(t, f.offers(), 1)
	assert.Nil(t, f.offers()[0].Items, "all of them")
	assert.Empty(t, (*clientFacts)(nil).offers())
}

func TestTheAIIsToldWhatIsSavedWithoutAnyAmount(t *testing.T) {
	t.Parallel()
	c := withSaved(someClients[0], true, true)
	f := factsOf("explain the rate and the benefits at northwind to a new colleague", c, withSaved(someClients[1], false, false))
	f.saved[c.ID] = northwindSaved
	s := f.section()
	for _, want := range []string{
		"Northwind Trading Sdn Bhd, terms of business: saved, shown below your answer.", "- Annual leave: 18 days up to 22 after 5 years", "14 days of sick leave", "Season parking", "- Reference check: Applies Two past managers",
		"Bluewater Logistics, terms of business: none saved yet.", "Bluewater Logistics, benefits: none saved yet.", "only as something looked up for you says it",
	} {
		assert.Contains(t, s.Text, want)
	}
	for _, never := range []string{"1,200", "150", "RM"} {
		assert.NotContains(t, s.Text, never, "no amount goes with the question: it is looked up")
	}
	f = factsOf("is the annual leave at northwind better than most", c)
	f.saved[c.ID] = northwindSaved
	assert.Contains(t, f.section().Text, "18 days")
	assert.NotContains(t, f.section().Text, "parking", "only the rows asked for")

	f = factsOf("explain the benefits at northwind", c)
	f.saved[c.ID] = ClientSaved{}
	for i := range 40 {
		f.saved[c.ID] = ClientSaved{Benefits: append(f.saved[c.ID].Benefits, SavedOfClient{Key: "k", Label: "Row", Text: strings.Repeat("a long text ", 90+i)})}
	}
	assert.Less(t, len(f.section().Text), clientSaidMax+1500, "a long list is cut")
	assert.Contains(t, factsOf("our fee with foobar?").section().Text, `No client in HyPlug is called "foobar".`)
	f = factsOf("draft a mail to northwind about our fee")
	f.pick = choiceOfTwo()
	assert.Contains(t, f.section().Text, "Northwind Air or Northwind Oslo. Ask which one.")
	assert.NotContains(t, f.section().Text, "No client in HyPlug is called")
	f.of = []NamedClient{withSaved(someClients[1], true, false)} // the other client named is known
	assert.Contains(t, f.section().Text, "Northwind Air or Northwind Oslo. Ask which one.")
	assert.Contains(t, f.section().Text, "never guess one", "nor its fee")
	f.notRead = true
	assert.Contains(t, f.section().Text, "role does not let them see companies")
	assert.NotContains(t, f.section().Text, "Northwind")
}

func TestAnAmountWithoutACurrencyIsNotToldEither(t *testing.T) {
	t.Parallel()
	const gone = "[amount removed]"
	for text, want := range map[string]string{
		"1500 per year at panel clinics":            gone + " per year at panel clinics",
		"Insured for 100000":                        "Insured for " + gone,
		"Optical 2000, dental 300/year":             "Optical " + gone + ", dental " + gone + "/year",
		"Meal allowance 12.50 per day, 0.70 per km": "Meal allowance " + gone + " per day, " + gone + " per km",
		"Season parking 155":                        "Season parking " + gone,
		"Meals 15 a day, 50/visit":                  "Meals " + gone + ", " + gone,
		"12.50 per hour after working hours":        gone + " per hour after working hours",
		// Counts, times, percentages and years stay.
		"14 a year, 1.33 days per month, 120 hours, 365 days cover, 36 x the monthly salary": "",
		"9.30 am to 6.30 pm, 40 hours a week":                                                "9:30 am to 6:30 pm, 40 hours a week",
		"100% of the premium, EPF 13%/12%, up to 3.25% of sales, since 2019, 24/7":           "",
	} {
		if want == "" {
			want = text
		}
		assert.Equal(t, want, SavedOfClient{Label: "Special benefits", Text: text}.withoutAmounts(), text)
	}
	assert.Equal(t, "9:30 to 18:30", SavedOfClient{Label: "Working hours", Text: "9.30 to 18.30"}.withoutAmounts())
}

// What is asked is said in the answer: every benefit and step has its words.
func TestEveryBenefitAskedForHasWords(t *testing.T) {
	t.Parallel()
	for _, phrases := range clientPhrases {
		for _, p := range phrases {
			for _, u := range AskOfClient(p.words, nil).units() {
				assert.NotEmpty(t, u.words, strings.Join(p.words, " "))
			}
		}
	}
}

func choiceOfTwo() []NamedClient {
	return []NamedClient{named("Northwind Air", "northwind air"), named("Northwind Oslo", "northwind oslo")}
}

func TestTheChatRemembersThePageOpenWhenAClientWasNamed(t *testing.T) {
	t.Parallel()
	next := NextFocus(Focus{}, false, Question{}, nil, &Screen{Type: ScreenCompany, ID: "comp_1a"}, &OnScreen{}, Refer{}, false)
	next.Open = screenRecord(&Screen{Type: ScreenJob, ID: "jo_2b"})
	raw := marshalFocus(next)
	assert.JSONEq(t, `{"s":{"k":"company","id":"comp_1a"},"o":{"k":"job","id":"jo_2b"}}`, string(raw))
	var back Focus
	require.NoError(t, json.Unmarshal(raw, &back))
	assert.Equal(t, next, back.valid())
	assert.Nil(t, NextFocus(next, true, Question{}, nil, nil, nil, Refer{}, false).Open, "only for the question after")
	assert.Nil(t, screenRecord(nil))
	assert.Nil(t, (&FocusRecord{Kind: ScreenJob, ID: "comp_1a"}).page(), "an id of another kind")
	assert.Nil(t, screenRecord(&Screen{Type: "candidate", ID: "cand_1a"}))
}

func TestTheLastAnswerSaysWhoseTermsWereShown(t *testing.T) {
	t.Parallel()
	c := withSaved(someClients[0], true, true)
	f := factsOf("annual leave at northwind", c)
	f.saved[c.ID] = northwindSaved
	offers, err := offersJSON(f.offers())
	require.NoError(t, err)
	before := askedBefore([]answerRow{{Status: "done", Actions: offers}})
	assert.Equal(t, askedOfClient{benefits: true, clients: []*FocusRecord{{Kind: ScreenCompany, ID: c.ID}}}, before)

	two := factsOf("rates and benefits of northwind and bluewater", c, withSaved(someClients[1], true, true))
	offers, err = offersJSON(two.offers())
	require.NoError(t, err)
	before = askedBefore([]answerRow{{Status: "done", Actions: offers}})
	assert.Equal(t, []*FocusRecord{{Kind: ScreenCompany, ID: c.ID}, {Kind: ScreenCompany, ID: someClients[1].ID}}, before.clients, "each once, though both are shown of it")

	q, answer := "what is the parking and the rate", whichClient+"? Tell me the name."
	assert.Equal(t, askedOfClient{which: true}, askedBefore([]answerRow{{Status: "done", Question: &q, Answer: &answer}}))
	model := "m"
	assert.False(t, askedBefore([]answerRow{{Status: "done", Question: &q, Answer: &answer, Model: &model}}).which, "the AI's own words are no such answer")
	assert.Zero(t, askedBefore(nil))
	note := []byte(`[{"kind":"note","label":"Candidate 1","candidateId":"cand_1","text":"x"}]`)
	assert.Zero(t, askedBefore([]answerRow{{Status: "done", Actions: note}}), "an offer for a candidate shows nothing of a client")
	assert.Equal(t, api.AssistantActionKindNote, actionsToAPI(note)[0].Kind)
}
