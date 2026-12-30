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
	said := askWords(q)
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
	if a.Full {
		out = append(out, "in full")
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
		"does Northwind give parking or a meal allowance?":                "benefits (parking, meal allowance)" + nw,
		"does Northwind do background checks?":                            "benefits (background_check)" + nw,
		"what is the pre-offer process at Northwind?":                     "benefits (pre_offer)" + nw,
		"sick leave and maternity at Northwind":                           "benefits (sick leave, maternity)" + nw,
		"other leave at northwind":                                        "benefits (other_leave)" + nw,
		"cuti tahunan northwind berapa hari":                              "benefits (annual_leave)" + nw,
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

// howAnswered is who answers a question about clients that have terms and
// benefits saved: "terms" or "benefits" (HyPlug, at once), "ai+" (the AI, with
// them under its answer) or "ai" (the AI alone).
func howAnswered(q string) string {
	said := askWords(q)
	spans, taken := ClientsNamed(said, someClients)
	f := &clientFacts{question: q, said: said, ask: AskOfClient(said, taken), saved: map[string]ClientSaved{}}
	for _, s := range spans {
		c := withSaved(s.of[0], true, true)
		f.of, f.saved[c.ID] = append(f.of, c), northwindSaved
	}
	if len(f.of) == 0 || !f.ask.Any() || !f.ask.Clear() || f.sure() == nil {
		return "ai"
	}
	switch {
	case !f.settled(false):
		return "ai+"
	case f.ask.Terms && f.ask.Benefits:
		return "both"
	case f.ask.Terms:
		return "terms"
	}
	return "benefits"
}

func TestQuestionsAreUnderstoodHoweverTheyAreTyped(t *testing.T) {
	t.Parallel()
	//nolint:misspell // Slips as a recruiter types them.
	for want, questions := range map[string][]string{
		"terms": {
			"wat is teh rate we signed wit northwind", "gaurantee period for northwind", "percantage with northwind", "trems with northwind", "northwind rtae", "northwind agrement",
			"how much are we charging northwind for perm roles", "fee for northwind if salary above 10k?", "what's the fee on a 10k salary for northwind", "does northwind have a replacement guarantee",
			"how long does northwind have to pay us", "when does northwind pay", "how many days credit for northwind", "is northwind 20 percent or 25 percent", "are we on 20% with northwind",
			"we agreed 20% with northwind right?", "do we have a signed agreement with northwind", "is there a TOB with northwind", "pull up the terms for northwind", "northwind punya rate berapa",
			"berapa fee untuk northwind", "what rate should i quote northwind", "what's our deal with northwind", "compare rates northwind bluewater", "is northwind's fee higher than bluewater's",
			"what's the difference between our rates with northwind and bluewater", "how much does northwind pay us", "northwind contract",
		},
		"benefits": {
			"what are the beenftis with northwind", "northwind benifits", "whats the benfits at northwind", "is northwind hybird", "does northwind have insurence", "northwind anual leave", "northwind allowence",
			"what does northwind offer in terms of benefits", "compensation and benefits at northwind", "northwind benefits package", "northwind MC days", "do northwind staff get free parking",
			"what grade gets car allowance at northwind", "how many days a week in the office for northwind", "wfh policy for northwind", "what time does northwind start work", "does northwind work on saturdays",
			"5 day week at northwind?", "does northwind cover spouse and children", "does northwind's insurance cover family", "is spouse covered at northwind", "what documents does northwind need before offer",
			"notice period at northwind", "probation period at northwind", "epf contribution at northwind", "travel allowance at northwind", "how much is the medical claim limit at northwind", "does northwind pay overtime",
			"how many days paid leave at northwind", "is it 13% epf at northwind",
		},
		"both": {"rate and benefits for northwind", "what do we charge northwind and what are their benefits"},
		"ai+": {
			"summarise the benefits at northwind for a candidate", "difference between northwind and bluewater benefits", "email northwind our terms", "update northwind's rate to 22%", "change northwind's terms",
			"if i place her at RM8000 at northwind what's our fee", "why is northwind's fee so low", "when does the guarantee for dana at northwind end", "what should i tell dana about the leave at northwind",
			"northwind medical for managers", "remind me what northwind's rate is tomorrow",
		},
		"ai": {
			"change northwind address", "teams link for northwind meeting", "dates for northwind interviews", "northwind packing jobs", "northwind rental department", "what's the phone number of northwind",
			"phone interview with northwind", "northwind family business", "call northwind in 2 hours", "aws engineers for northwind", "send al amin's cv to northwind", "can you guarantee northwind a shortlist",
			"take charge of northwind", "northwind said 80% match for dana", "what's the deal with northwind", "contract staff at northwind", "signed offer from northwind", "did dana sign the offer from northwind",
			"when does northwind pay salaries", "what's the payment status of northwind", "how is our payment from northwind", "has northwind paid us", "percentage of candidates placed at northwind",
			"how many placements at northwind", "what do we know about northwind", "tell me about northwind", "how do you rate northwind", "rate of pay at northwind", "interest rate northwind",
			"who is the replacement for dana at northwind", "leave a note for northwind", "reminder to send northwind the tob", "log that northwind pays 20%", "candidates from northwind with hybrid preference",
			"who is the training manager at northwind", "northwind salary range", "what's the salary range for the auditor job at northwind", "northwind search terms",
		},
	} {
		for _, q := range questions {
			assert.Equal(t, want, howAnswered(q), q)
		}
	}
}

// A word a slip or two away from "medical" is left as it was typed when it is
// a word of its own, or stands where a client's name does.
func TestANameIsNoSlipOfTyping(t *testing.T) {
	t.Parallel()
	const nw = " of Northwind Trading Sdn Bhd"
	//nolint:misspell // Slips as a recruiter types them.
	for q, want := range map[string]string{
		"what is the rate with Alliance?":            "terms + alliance",
		"Alliance rate":                              "terms + alliance",
		"and Medica?":                                "+ medica",
		"rate for Medicap":                           "terms + medicap",
		"Medicap's rate":                             "terms + medicap",
		"what are the benefits at Medicap":           "benefits + medicap",
		"what do they offer, for instance parking?":  "benefits (parking) points",
		"rate with Baker Contoh LLP":                 "terms + baker contoh",
		"our rate and their benifits":                "terms benefits points",
		"what is the medcal limit":                   "benefits (medical)",
		"annul leave at northwind":                   "benefits (annual_leave)" + nw,
		"what are the befits of northwind":           "benefits" + nw,
		"what is the amount of allowence":            "benefits (allowance)",
		"what does northwind pay for insurence":      "benefits (medical)" + nw,
		"does northwind's package come with dentall": "benefits (dental_optical)" + nw + " + come",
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
		"what is new in HyPlug",
		"what's her expected salary",
		"what did she sign",
		"is this fee normal?",
		"explain these benefits",
		"who is on leave today",
		"remind me to send Northwind our terms",
		"add a note to Northwind that they want longer payment terms",
	} {
		said := askWords(q)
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
	for _, q := range []string{"find medical sales managers", "is she ok with hybrid work", "remote jobs for him", "candidates with insurance experience", "notice period?"} {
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
	qx, million, plain := named("QX Contoh Sdn Bhd", "qx contoh"), named("5M Contoh Berhad", "5m contoh"), named("2 Contoh Sdn Bhd", "2 contoh")
	for q, want := range map[string]string{ // a name's first word of one or two letters
		"what is the rate we signed with QX?": "QX Contoh Sdn Bhd", "QX's benefits": "QX Contoh Sdn Bhd", "qx rate": "QX Contoh Sdn Bhd", "fee for the client QX": "QX Contoh Sdn Bhd",
		"show me qx terms": "QX Contoh Sdn Bhd", "what rate did we sign with 5M": "5M Contoh Berhad", "5M's fee": "5M Contoh Berhad", "fee for a 5m salary": "", "fee for 2 placements": "",
	} {
		assert.Equal(t, want, strings.Join(of(q, qx, million, plain), ", "), q)
	}
	assert.Empty(t, of("fee for IT", named("IT Contoh Sdn Bhd", "it contoh")), "a short word of its own names no one")

	saved := trading
	saved.HasTerms = true
	span := clientSpan{of: []NamedClient{air, saved}}
	assert.Equal(t, []NamedClient{saved}, span.oneOf(ClientAsk{Terms: true}), "the one with terms saved is meant")
	assert.Len(t, span.oneOf(ClientAsk{Benefits: true}), 2, "neither has benefits saved: it cannot be told")
	twin := trading
	twin.ID = "comp_twin"
	assert.Equal(t, []NamedClient{trading}, clientSpan{of: []NamedClient{trading, twin}}.oneOf(ClientAsk{Terms: true}), "the same company twice: asking which would name it twice")
}

// Clients whose names are alike but for the legal form, or what stands in
// brackets, are others: each may have terms of its own.
func TestClientsAreToldApartByTheirWholeName(t *testing.T) {
	t.Parallel()
	const either = "Contoh Sdn Bhd or Contoh Pte Ltd"
	all := []NamedClient{
		named("Contoh Sdn Bhd", "contoh"), named("Contoh Pte Ltd", "contoh"), named("Suria (Malaysia) Sdn Bhd", "suria"), named("Suria (Singapore) Pte Ltd", "suria"), named("Suria Sdn Bhd", "suria"),
		named("PT Rimbun Abadi", "rimbun abadi"), named("Rimbun Abadi LLP", "rimbun abadi"), named("Maju (S) Pte Ltd", "maju"), named("Maju (M) Sdn Bhd", "maju"),
		named("Bintang (Medical) Sdn Bhd", "bintang"), named("Kasih for All Berhad", "kasih for all"),
	}
	for q, want := range map[string]string{
		"rate with Contoh":                     "terms of " + either,
		"what is our rate with Contoh Pte Ltd": "terms of Contoh Pte Ltd",
		"contoh sdn. bhd. rate":                "terms of Contoh Sdn Bhd",
		"rate with Suria (Singapore)":          "terms of Suria (Singapore) Pte Ltd",
		"Suria Malaysia's rate":                "terms of Suria (Malaysia) Sdn Bhd",
		"rate with Suria Sdn Bhd":              "terms of Suria Sdn Bhd",
		"rate with PT Rimbun Abadi":            "terms of PT Rimbun Abadi",
		"rate with rimbun abadi llp":           "terms of Rimbun Abadi LLP",
		"maju's rate":                          "terms of Maju (S) Pte Ltd or Maju (M) Sdn Bhd",
		"maju m sdn bhd rate":                  "terms of Maju (M) Sdn Bhd",
		"does bintang give medical":            "benefits (medical) of Bintang (Medical) Sdn Bhd",
		"rate with contoh and suria malaysia":  "terms of " + either + " of Suria (Malaysia) Sdn Bhd",
		"contoh rate for perm":                 "terms of " + either,
		"rate with kasih for all of them":      "terms points of Kasih for All Berhad",
	} {
		assert.Equal(t, want, clientAskIn(q, all...), q)
	}

	terms := func(c NamedClient) NamedClient { return withSaved(c, true, false) }
	short, long := named("Northwind Trading", "northwind trading"), named("Northwind Trading Sdn Bhd", "northwind trading")
	meant := func(q string, of ...NamedClient) []NamedClient {
		spans, _ := ClientsNamed(findquery.Words(q), of)
		return spans[0].oneOf(ClientAsk{Terms: true})
	}
	assert.Equal(t, []NamedClient{terms(short)}, meant("northwind trading rate", terms(long), terms(short)), "its whole name")
	assert.Equal(t, []NamedClient{terms(long)}, meant("northwind trading rate", terms(long), short), "the one with terms saved")
	assert.Len(t, meant("northwind rate", terms(long), terms(short)), 2, "it cannot be told")
}
