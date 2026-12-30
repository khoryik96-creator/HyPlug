package app_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// add adds a client with terms of business of its own, or without (percent "").
func (c clientele) add(t *testing.T, name, percent string) api.Company {
	t.Helper()
	company := c.a.createCompany(c.token, map[string]any{"name": name})
	if percent != "" {
		c.put(t, company, "terms", map[string]any{"version": 0, "salaryCurrency": "MYR", "tiers": []map[string]any{oneRate(percent, 90, 30)}, "signedOn": nil, "notes": nil})
	}
	return company
}

// Two companies of one client often have the same name but for the legal
// form or the country, each with terms of its own: the one named is shown,
// and else Bola asks which.
func TestBolaTellsClientsApartByTheirWholeName(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	c.add(t, "Contoh Sdn Bhd", "20")
	c.add(t, "Contoh Pte Ltd", "25")
	c.add(t, "Suria (Malaysia) Sdn Bhd", "18")
	c.add(t, "Suria (Singapore) Sdn Bhd", "22")
	termsOf := func(question, name string) {
		t.Helper()
		c.answered(t, c.ask(t, question), "Here are the terms of business saved for "+name+":", "terms "+name)
	}
	termsOf("what is the rate with Contoh Sdn Bhd?", "Contoh Sdn Bhd")
	termsOf("and Contoh Pte Ltd?", "Contoh Pte Ltd")
	termsOf("rate with Suria (Malaysia)", "Suria (Malaysia) Sdn Bhd")
	termsOf("and Suria Singapore?", "Suria (Singapore) Sdn Bhd")

	c.answered(t, c.ask(t, "what is the rate with Contoh?"), "Which client do you mean: Contoh Pte Ltd or Contoh Sdn Bhd?", "")
	termsOf("the sdn bhd one", "Contoh Sdn Bhd")
	c.answered(t, c.ask(t, "rates for Contoh and Suria"), "Which client do you mean: Contoh Pte Ltd, Contoh Sdn Bhd, Suria (Singapore) Sdn Bhd or Suria (Malaysia) Sdn Bhd?", "")
	termsOf("malaysia", "Suria (Malaysia) Sdn Bhd")

	c.add(t, "Baker Contoh LLP", "21")
	termsOf("rate with Baker Contoh LLP", "Baker Contoh LLP")
}

// What was asked at first is answered once the client is known, however many
// messages that takes, and of the next client too.
func TestBolaKeepsWhatWasAskedWhileItAsksWhichClient(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	const nw = "Northwind Trading Sdn Bhd"
	c.add(t, "Northwind Marine", "19")
	c.add(t, "Marine Bintang", "") // begins with the word that picks another
	const which = "Which client do you mean: Northwind Marine or " + nw + "?"

	c.answered(t, c.ask(t, "what is our rate?"), "Which client do you mean? Tell me the name, or open the client's page and ask again.", "")
	c.answered(t, c.ask(t, "Northwind"), which, "")
	c.answered(t, c.ask(t, "marine"), "Here are the terms of business saved for Northwind Marine:", "terms Northwind Marine")

	c.answered(t, c.ask(t, "what is the rate with Harmoni?"), "No terms of business are saved for Harmoni Health yet.", "terms Harmoni Health")
	c.answered(t, c.ask(t, "and Northwind?"), which, "")
	c.answered(t, c.ask(t, "the second one"), "Here are the terms of business saved for "+nw+":", "terms "+nw)

	c.answered(t, c.ask(t, "what are the fees for all our clients?"), "Only the AI compares all your clients' terms, and it is off, or its allowance is used up. Tell me whose you want to see, up to three clients at a time. The Companies page shows each client's fee.", "")
	c.answered(t, c.ask(t, "Nothwind Trading"), `No client is called "Nothwind Trading". The closest name is `+nw+". Here are the terms of business saved for "+nw+":", "terms "+nw)

	// Asked by a misspelt name, and picked by a word that is a benefit elsewhere.
	c.add(t, "Rimbun Digital", "")
	c.add(t, "Rimbun Transport", "")
	c.answered(t, c.ask(t, "benefits at rimbnu"), "Which client do you mean: Rimbun Digital or Rimbun Transport?", "")
	c.answered(t, c.ask(t, "transport"), "No benefits are saved for Rimbun Transport yet.", "benefits Rimbun Transport")
	c.answered(t, c.ask(t, "and Harmoni?"), "The benefits at Harmoni Health, in short:", "benefits Harmoni Health")
}

// The next client is asked the same thing in the words it was asked with: the
// row that answered it may be the agency's own, called otherwise elsewhere.
func TestBolaAsksTheNextClientTheSameThing(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	const nw = "Northwind Trading Sdn Bhd"
	own := benefitsOf("16 days", "", "")
	own["benefits"] = append(own["benefits"].([]map[string]any), map[string]any{"key": "parking_spot", "label": "Parking", "value": "One bay each", "remarks": nil}) //nolint:forcetypeassert // benefitsOf's own
	c.put(t, c.bluewater, "benefits", own)

	c.answered(t, c.ask(t, "does Bluewater give parking?"), "Parking at Bluewater Logistics:", "benefits Bluewater Logistics (parking_spot)")
	c.answered(t, c.ask(t, "and Northwind?"), "Parking at "+nw+":", "benefits "+nw+" (special)")
	c.answered(t, c.ask(t, "and Harmoni?"), "Nothing saved for Harmoni Health says anything about parking. The benefits at Harmoni Health, in short:", "benefits Harmoni Health")
	c.answered(t, c.ask(t, "what about Bluewater?"), "Parking at Bluewater Logistics:", "benefits Bluewater Logistics (parking_spot)")
}

// A client's name that looks like a benefit ("Alliance", "Medica") is a
// name: never answered with the terms of the client whose page is open.
func TestBolaTakesNoClientsNameForABenefit(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	c.add(t, "Global Alliance Sdn Bhd", "24")
	const ga = "Global Alliance Sdn Bhd"
	c.answered(t, c.ask(t, "what is the rate with Alliance?", "company", c.northwind.Id),
		`No client is called "Alliance". The closest name is `+ga+". Here are the terms of business saved for "+ga+":", "terms "+ga)
	for _, name := range []string{"Medica", "Medicap"} {
		a := c.ask(t, "what is the rate with "+name+"?", "company", c.northwind.Id)
		c.answered(t, a, `No client in HyPlug is called "`+name+`". Ask me with the name as it is in HyPlug, or open the client's page and ask again.`, "")
		assert.Empty(t, a.Actions)
	}
}

// All that belongs under one answer is kept with it, the most there can be:
// five offers of the AI's, five companies to pitch the candidate to, and the
// terms and the benefits of three clients.
func TestBolaKeepsAllThatIsShownUnderOneAnswer(t *testing.T) {
	t.Parallel()
	d := newPitchDesk(t, bolaOn)
	conn, rec := aiConnFor(t), d.rec.Token
	c := clientele{a: d.testApp, token: rec}
	for _, name := range []string{"Harmoni Health", "Cahaya Pharma", "Rimbun Digital"} {
		c.put(t, c.add(t, name, "20"), "benefits", benefitsOf("18 days", "Panel clinics", ""))
	}
	aina := d.person(rec, "Aina", "Yusof", "Senior Recruiter", "Contoh Berhad")
	for _, name := range []string{"Northwind Trading", "Maju Foods", "Bluewater Logistics", "Pelangi Retail", "Suria Elektronik", "Contoh Logistik"} {
		d.lead(name, "Recruiter")
	}
	d.readPeople(conn)
	d.whomTo(conn, rec, "Who can I pitch Aina to?", nil) // the first question has the ads read
	require.NotZero(t, d.readAds())

	res := d.ask(rec, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "candidateId": aina.Id,
		"question": "Who can I pitch her to, and what are our rates and the benefits of Harmoni, Cahaya and Rimbun?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)
	kinds := func(a api.AssistantAnswer) map[api.AssistantActionKind]int {
		out := map[api.AssistantActionKind]int{}
		for _, x := range a.Actions {
			out[x.Kind]++
		}
		return out
	}
	byHyPlug := map[api.AssistantActionKind]int{api.AssistantActionKindPitch: 5, api.AssistantActionKindClientTerms: 3, api.AssistantActionKindClientBenefits: 3}
	require.Equal(t, byHyPlug, kinds(asked))

	due, offers := openapi_types.Date{Time: time.Now().AddDate(0, 0, 3)}, make([]api.AssistantProposal, 6)
	for i := range offers {
		offers[i] = api.AssistantProposal{Kind: api.AssistantActionKindRemindMe, Text: fmt.Sprintf("Call client %d", i+1), Due: &due}
	}
	aiAnswers(t, d.testApp, conn, asked.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Harmoni first."), Model: nullable.NewNullableWithValue("m"), Actions: &offers})
	got := d.answers(rec, "chat", "me")[0]
	assert.Equal(t, api.AssistantAnswerStatusDone, got.Status)
	byHyPlug[api.AssistantActionKindRemindMe] = 5
	assert.Equal(t, byHyPlug, kinds(got))
	assert.Len(t, got.Actions, 16)
}
