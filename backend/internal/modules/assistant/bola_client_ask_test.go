package assistant

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/findquery"
)

func named(name, core string) NamedClient {
	return NamedClient{ID: "comp_" + core, Name: name, Core: core}
}

var someClients = []NamedClient{
	named("Northwind Trading Sdn Bhd", "northwind trading"),
	named("Bluewater Logistics", "bluewater logistics"),
	named("Medical Supplies Sdn Bhd", "medical supplies"),
	named("Rate Consulting", "rate consulting"),
	named("Global Contoh Berhad", "global contoh"),
}

// clientAskIn is what a question asks, as one line: what, the items, whose, and the words left over.
func clientAskIn(q string, of ...NamedClient) string {
	if len(of) == 0 {
		of = someClients
	}
	said := findquery.Words(q)
	spans, taken := ClientsNamed(said, of)
	a := AskOfClient(said, taken)
	var out []string
	if a.Terms {
		out = append(out, "terms")
	}
	if a.Benefits {
		out = append(out, "benefits")
	}
	if asks := append(a.Items, a.Things...); len(asks) > 0 {
		out = append(out, "("+strings.Join(asks, ", ")+")")
	}
	if a.Points {
		out = append(out, "points")
	}
	if a.Here {
		out = append(out, "here")
	}
	for _, s := range spans {
		var names []string
		for _, c := range s.of {
			names = append(names, c.Name)
		}
		out = append(out, "of "+strings.Join(names, " or "))
	}
	if len(a.Rest) > 0 {
		out = append(out, "+ "+strings.Join(a.Rest, " "))
	}
	return strings.Join(out, " ")
}

func TestAskOfClientKnowsHowRecruitersAsk(t *testing.T) {
	t.Parallel()
	const nw = " of Northwind Trading Sdn Bhd"
	for q, want := range map[string]string{
		// The rate: every word understood, so HyPlug answers at once.
		"what is the rate we signed with Northwind":                     "terms" + nw,
		"What's our rate with Northwind Trading Sdn Bhd?":               "terms" + nw,
		"whats northwind's rate":                                        "terms" + nw,
		"northwind rate":                                                "terms" + nw,
		"rate for northwind trading pls":                                "terms" + nw,
		"how much do we charge Northwind?":                              "terms" + nw,
		"what % do we charge northwind":                                 "terms" + nw,
		"what percentage did we agree with Northwind?":                  "terms" + nw,
		"What are the terms of business with Northwind?":                "terms" + nw,
		"what are the payment terms for Northwind":                      "terms" + nw,
		"how long is the guarantee period for northwind":                "terms" + nw,
		"how many days guarantee did we give Northwind?":                "terms" + nw,
		"what did we sign with Northwind?":                              "terms" + nw,
		"northwind contract":                                            "terms" + nw,
		"Hey Bola, can you tell me the fee we agreed with Northwind?":   "terms" + nw,
		"when did we sign the agreement with northwind":                 "terms" + nw,
		"what commission do we get from Northwind?":                     "terms" + nw,
		"kadar northwind berapa":                                        "terms" + nw,
		"rates for Northwind and Bluewater":                             "terms" + nw + " of Bluewater Logistics",
		"what is their rate?":                                           "terms points",
		"what is the fee for this client":                               "terms here",
		"what's the fee for this one?":                                  "terms here",
		"can you remind me what the rate is with Northwind":             "terms" + nw,
		"what's the rate for this job?":                                 "terms here",
		"what is the rate?":                                             "terms",
		"what's the rate and the benefits with Northwind?":              "terms benefits" + nw,
		"what are the fees for Global Contoh":                           "terms of Global Contoh Berhad",
		"what are the terms for rate consulting":                        "terms of Rate Consulting",
		"What’s Café Northwind’s fee?":                                  "terms" + nw + " + cafe",
		"what is the rate we signed with northwind logistics for perm?": "terms" + nw + " + logistics",
		// Benefits.
		"what are the benefits with Northwind":                            "benefits" + nw,
		"What benefits does Northwind give their staff?":                  "benefits" + nw,
		"what do they offer their staff?":                                 "benefits points",
		"northwind benefits":                                              "benefits" + nw,
		"benefits of northwind":                                           "benefits" + nw,
		"give me a summary of Northwind's benefits":                       "benefits" + nw,
		"how many days of annual leave does Northwind give?":              "benefits (annual_leave)" + nw,
		"how many days leave northwind give":                              "benefits (annual_leave)" + nw,
		"AL for Northwind?":                                               "benefits (annual_leave)" + nw,
		"does Northwind have dental?":                                     "benefits (dental_optical)" + nw,
		"dental and optical at northwind":                                 "benefits (dental_optical)" + nw,
		"what is the medical coverage at Northwind?":                      "benefits (medical)" + nw,
		"what's the bonus at Northwind":                                   "benefits (fixed_bonus, performance_bonus, other_bonus)" + nw,
		"is Northwind hybrid or onsite?":                                  "benefits (work_mode)" + nw,
		"does northwind allow wfh":                                        "benefits (work_mode)" + nw,
		"what are the working hours at Northwind?":                        "benefits (working_hours)" + nw,
		"does Northwind give parking or a meal allowance?":                "benefits (parking, meal, allowance)" + nw,
		"does Northwind do background checks?":                            "benefits (background_check)" + nw,
		"what is the pre-offer process at Northwind?":                     "benefits (pre_offer)" + nw,
		"sick leave and maternity at Northwind":                           "benefits (sick leave, maternity)" + nw,
		"other leave at northwind":                                        "benefits (other_leave)" + nw,
		"cuti tahunan northwind berapa hari":                              "benefits (annual_leave)" + nw + " + hari",
		"what are the benefits here?":                                     "benefits here",
		"and their benefits?":                                             "benefits points",
		"what is the medical cover at Medical Supplies?":                  "benefits (medical) of Medical Supplies Sdn Bhd",
		"what commission do the sales people at Northwind get?":           "benefits (commission)" + nw + " + sales people",
		"which client gives the best medical insurance?":                  "benefits (medical) + best",
		"what are the benefits of magnesium":                              "benefits + magnesium",
		"write a message to a candidate about the benefits at Northwind":  "benefits" + nw + " + write message candidate",
		"what about Bluewater?":                                           "of Bluewater Logistics",
		"Northwind Trading":                                               strings.TrimSpace(nw),
		"what is the guarantee letter for Northwind's hospital admission": "benefits (medical)" + nw + " + hospital admission",
	} {
		assert.Equal(t, want, clientAskIn(q), q)
	}
}

func TestAskOfClientLeavesOtherQuestionsAlone(t *testing.T) {
	t.Parallel()
	for _, q := range []string{
		"what is our fill rate with Northwind?",
		"what's the success rate at Bluewater",
		"how would you rate this candidate",
		"rate this candidate for the auditor job at Northwind",
		"rate her cv",
		"who is in charge at Northwind",
		"in terms of experience who is better",
		"why did she leave Northwind?",
		"when will Arif leave northwind",
		"what jobs did we do for Northwind?",
		"find finance managers in KL",
		"what fees did we earn from Northwind this year?",
		"how much fee is outstanding from Northwind",
		"notice period?",
		"what is new in HyPlug",
		"what's her expected salary",
		"what did she sign",
		"remind me to send Northwind our terms",
		"add a note to Northwind that they want longer payment terms",
	} {
		said := findquery.Words(q)
		_, taken := ClientsNamed(said, someClients)
		assert.False(t, AskOfClient(said, taken).Any(), q)
	}
}

func TestOutrightAsksShowUnderTheAIsAnswerToo(t *testing.T) {
	t.Parallel()
	outright := func(q string) bool { return AskOfClient(findquery.Words(q), nil).Outright }
	for _, q := range []string{"what fee do we charge them for a contractor", "explain the benefits to a candidate", "annual leave for a manager", "compare the payment terms"} {
		assert.True(t, outright(q), q)
	}
	for _, q := range []string{"find medical sales managers", "is she ok with hybrid work", "remote jobs for him", "candidates with insurance experience"} {
		assert.False(t, outright(q), q)
	}
}

func TestClientsNamedTellsNamesApart(t *testing.T) {
	t.Parallel()
	air := named("Northwind Air", "northwind air")
	trading := named("Northwind Trading Sdn Bhd", "northwind trading")
	oslo := named("Northwind Trading Oslo", "northwind trading oslo")
	alone := named("Northwind Berhad", "northwind")
	of := func(q string, found ...NamedClient) []string {
		spans, _ := ClientsNamed(findquery.Words(q), found)
		var out []string
		for _, s := range spans {
			var names []string
			for _, c := range s.of {
				names = append(names, c.Name)
			}
			out = append(out, strings.Join(names, " or "))
		}
		return out
	}
	assert.Equal(t, []string{"Northwind Air or Northwind Trading Sdn Bhd"}, of("northwind rate", air, trading), "it cannot be told which")
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, of("northwind trading rate", air, trading, oslo, alone), "the whole name")
	assert.Equal(t, []string{"Northwind Trading Oslo"}, of("northwind trading oslo rate", air, trading, oslo, alone), "the longest name")
	assert.Equal(t, []string{"Northwind Berhad"}, of("northwind rate", air, trading, alone), "one called just that")
	assert.Equal(t, []string{"Northwind Air", "Northwind Trading Sdn Bhd"}, of("northwind air and northwind trading", air, trading), "two of them, each named")
	assert.Empty(t, of("what are the benefits at a global company", named("Global Contoh Berhad", "global contoh")), "a common first word names no one")
	assert.Empty(t, of("their medical insurance", named("Medical Supplies", "medical supplies")), "a word of the question names no one")
	assert.Equal(t, []string{"DHX"}, of("dhx fee", named("DHX", "dhx")), "short names count whole")

	saved := trading
	saved.HasTerms = true
	span := clientSpan{of: []NamedClient{air, saved}}
	assert.Equal(t, []NamedClient{saved}, span.oneOf(ClientAsk{Terms: true}), "the one with terms saved is meant")
	assert.Len(t, span.oneOf(ClientAsk{Benefits: true}), 2, "neither has benefits saved: it cannot be told")
	twin := trading
	twin.ID = "comp_twin"
	assert.Equal(t, []NamedClient{trading}, clientSpan{of: []NamedClient{trading, twin}}.oneOf(ClientAsk{Terms: true}), "the same company twice: asking which would name it twice")
}
