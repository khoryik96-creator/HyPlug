package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// clientele is an agency with a few clients: Northwind Trading with terms
// and benefits saved, Harmoni Health with benefits only, and Bluewater
// Logistics with nothing.
type clientele struct {
	a                             *testApp
	tenant                        testutil.Tenant
	token                         string
	northwind, harmoni, bluewater api.Company
}

func newClientele(t *testing.T, settings ...map[string]string) clientele {
	t.Helper()
	a := newTestApp(t, settings...)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	c := clientele{a: a, tenant: tenant, token: tenant.Users[api.RoleRecruiter].Token}
	c.northwind = a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	c.harmoni = a.createCompany(c.token, map[string]any{"name": "Harmoni Health"})
	c.bluewater = a.createCompany(c.token, map[string]any{"name": "Bluewater Logistics"})
	c.put(t, c.northwind, "terms", map[string]any{
		"version": 0, "salaryCurrency": "MYR", "signedOn": "2026-03-02", "notes": "Interim cover at 17%",
		"tiers": []map[string]any{oneRate("23.5", 77, 41)},
	})
	c.put(t, c.northwind, "benefits", benefitsOf("18 days", "RM 1,234 a year at panel clinics", "Season parking RM 155"))
	c.put(t, c.harmoni, "benefits", benefitsOf("25 days", "Panel clinics", ""))
	return c
}

func oneRate(percent string, guaranteeDays, paymentDays int) map[string]any {
	return map[string]any{"salaryFrom": nil, "salaryBelow": nil, "feePercent": percent, "guaranteeDays": guaranteeDays, "paymentTermsDays": paymentDays, "remarks": nil}
}

func benefitsOf(leave, medical, special string) map[string]any {
	text := func(s string) any {
		if s == "" {
			return nil
		}
		return s
	}
	return map[string]any{
		"version": 0, "grades": []string{},
		"benefits": []map[string]any{
			{"key": "annual_leave", "label": "Annual leave", "value": text(leave), "remarks": nil},
			{"key": "medical", "label": "Medical and insurance", "value": text(medical), "remarks": nil},
			{"key": "dental_optical", "label": "Dental & optical", "value": nil, "remarks": nil},
			{"key": "special", "label": "Special benefits", "value": text(special), "remarks": nil},
		},
		"preOffer": []map[string]any{{"key": "reference_check", "label": "Reference check", "applies": true, "remarks": "Two past managers"}},
	}
}

func (c clientele) put(t *testing.T, company api.Company, what string, body map[string]any) {
	t.Helper()
	res := c.a.request(http.MethodPut, "/v1/companies/"+company.Id+"/"+what, c.token, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
}

// ask asks Bola, and returns the answer as the API gave it at once. open is the page open.
func (c clientele) ask(t *testing.T, question string, open ...string) api.AssistantAnswer {
	t.Helper()
	body := map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": question}
	if len(open) == 2 {
		body["onScreen"] = map[string]any{"type": open[0], "id": open[1]}
	}
	res := c.a.ask(c.token, body)
	require.Equal(t, http.StatusAccepted, res.Status, "%s: %s", question, res.Body)
	var answer api.AssistantAnswer
	res.JSON(&answer)
	return answer
}

// shows is what is shown under an answer: "terms Northwind Trading Sdn Bhd, benefits Harmoni Health (annual_leave)".
func shows(a api.AssistantAnswer) string {
	var out []string
	for _, x := range a.Actions {
		s := strings.TrimPrefix(string(x.Kind), "client_") + " " + *x.Company
		if x.Items != nil {
			s += " (" + strings.Join(*x.Items, ", ") + ")"
		}
		if x.Full != nil && *x.Full {
			s += " in full"
		}
		out = append(out, s)
	}
	return strings.Join(out, ", ")
}

func (c clientele) answered(t *testing.T, a api.AssistantAnswer, says, shown string) {
	t.Helper()
	assert.Equal(t, api.AssistantAnswerStatusDone, a.Status, "answered at once: %s", a.Question.MustGet())
	if got, err := a.Answer.Get(); assert.NoError(t, err, a.Question.MustGet()) {
		assert.Equal(t, says, got, a.Question.MustGet())
	}
	assert.Equal(t, shown, shows(a), a.Question.MustGet())
}

// Bola answers what is saved of a client by itself (1.299.0): at once, with
// the AI off too, and never with a figure: the app shows those itself.
func TestBolaAnswersAClientsRateAndBenefitsAtOnce(t *testing.T) {
	t.Parallel()
	c := newClientele(t) // no AI is set up
	const nw = "Northwind Trading Sdn Bhd"

	a := c.ask(t, "What is the rate we signed with Northwind?")
	c.answered(t, a, "Here are the terms of business saved for "+nw+":", "terms "+nw)
	assert.Equal(t, c.northwind.Id, *a.Actions[0].CompanyId)
	c.answered(t, c.ask(t, "and what are their benefits?"), "The benefits at "+nw+", in short:", "benefits "+nw)
	c.answered(t, c.ask(t, "what about Harmoni?"), "The benefits at Harmoni Health, in short:", "benefits Harmoni Health")
	c.answered(t, c.ask(t, "how many days of annual leave do they give"), "Annual leave at Harmoni Health:", "benefits Harmoni Health (annual_leave)")
	c.answered(t, c.ask(t, "does northwind give parking?"), "Parking at "+nw+":", "benefits "+nw+" (special)")
	c.answered(t, c.ask(t, "do they cover dental"),
		"Nothing saved for "+nw+" says anything about dental & optical. The benefits at "+nw+", in short:", "benefits "+nw)
	c.answered(t, c.ask(t, "terms with harmoni health"), "No terms of business are saved for Harmoni Health yet.", "terms Harmoni Health")
	c.answered(t, c.ask(t, "rate with Nothwind"), `No client is called "Nothwind". The closest name is `+nw+". Here are the terms of business saved for "+nw+":", "terms "+nw)
	c.answered(t, c.ask(t, "rates for Northwind and Bluewater?"),
		"No terms of business are saved for Bluewater Logistics yet. Here are the terms of business saved for "+nw+":", "terms "+nw+", terms Bluewater Logistics")

	saved := c.a.answers(c.token, "chat", "me")
	require.Len(t, saved, 9, "each is kept in the chat, as any other")
	assert.Equal(t, api.AssistantAnswerStatusDone, saved[0].Status)
	assert.Equal(t, "terms "+nw+", terms Bluewater Logistics", shows(saved[0]))

	// Another tenant's chat, nor anyone else's, holds nothing of it.
	assert.Empty(t, c.a.answers(c.tenant.Users[api.RoleOwner].Token, "chat", "me"))

	ctx := context.Background()
	var jobs, expiring, audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FILTER (WHERE kind = 'assistant.ask'), count(*) FILTER (WHERE kind = 'assistant.chat_expire') FROM job WHERE tenant_id = $1`, c.tenant.ID).Scan(&jobs, &expiring))
	assert.Zero(t, jobs, "nothing goes to the AI")
	assert.Equal(t, 9, expiring, "forgotten after 30 days, as any chat answer")
	var kept, log string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(coalesce(answer, '') || actions::text || focus::text, ' ') FROM assistant_answer WHERE tenant_id = $1`, c.tenant.ID).Scan(&kept))
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*), string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND action = 'assistant.asked'`, c.tenant.ID).Scan(&audited, &log))
	assert.Equal(t, 9, audited)
	for _, figure := range []string{"23.5", "77", "41", "17%", "1,234", "155", "18 days", "25 days"} {
		assert.NotContains(t, idsAndTimes.ReplaceAllString(kept, ""), figure, "no figure stays in the chat")
		assert.NotContains(t, idsAndTimes.ReplaceAllString(log, ""), figure, "nor in the audit log")
	}

	res := c.a.ask(c.token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What should I do first today?"})
	assert.Equal(t, api.ErrorCodeASSISTANTOFF, res.Error().Error.Code, "any other question still needs the AI")
}

// Asked with no name, the client is the one whose page is open, or the one
// the chat was just about ("their"), unless another page was opened since.
func TestBolaKnowsWhichClientIsMeant(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	const nw = "Northwind Trading Sdn Bhd"
	job := c.a.createJob(c.token, map[string]any{"companyId": c.northwind.Id, "title": "Senior Auditor"})
	contact := c.a.createContact(c.token, map[string]any{"companyId": c.harmoni.Id, "firstName": "Mei", "lastName": "Tan"})

	which := "Which client do you mean? Tell me the name, or open the client's page and ask again."
	c.answered(t, c.ask(t, "what is our rate?"), which, "")
	c.answered(t, c.ask(t, "Northwind"), "Here are the terms of business saved for "+nw+":", "terms "+nw)

	c.answered(t, c.ask(t, "what's the fee for this job?", "job", job.Id), "Here are the terms of business saved for "+nw+":", "terms "+nw)
	c.answered(t, c.ask(t, "what are their benefits?", "contact", contact.Id), "The benefits at Harmoni Health, in short:", "benefits Harmoni Health")
	c.answered(t, c.ask(t, "and what rate did we agree with northwind?", "contact", contact.Id), "Here are the terms of business saved for "+nw+":", "terms "+nw)
	c.answered(t, c.ask(t, "their annual leave?", "contact", contact.Id), "Annual leave at "+nw+":", "benefits "+nw+" (annual_leave)")
	c.answered(t, c.ask(t, "and what are the benefits of this client?", "contact", contact.Id), "The benefits at Harmoni Health, in short:", "benefits Harmoni Health")
	c.answered(t, c.ask(t, "northwind's rate", "contact", contact.Id), "Here are the terms of business saved for "+nw+":", "terms "+nw)
	c.answered(t, c.ask(t, "their benefits?", "company", c.harmoni.Id), "The benefits at Harmoni Health, in short:", "benefits Harmoni Health")

	// Two of a name: the one with terms saved is meant; else Bola asks, and
	// the next message picks one.
	oslo := c.a.createCompany(c.token, map[string]any{"name": "Northwind Oslo"})
	c.answered(t, c.ask(t, "northwind rate?"), "Here are the terms of business saved for "+nw+":", "terms "+nw)
	c.put(t, oslo, "terms", map[string]any{"version": 0, "salaryCurrency": "MYR", "tiers": []map[string]any{oneRate("19", 90, 30)}, "signedOn": nil, "notes": nil})
	asked := c.ask(t, "northwind rate?")
	c.answered(t, asked, "Which client do you mean: Northwind Oslo or "+nw+"?", "")
	c.answered(t, c.ask(t, "the oslo one"), "Here are the terms of business saved for Northwind Oslo:", "terms Northwind Oslo")

	res := c.a.request(http.MethodPost, "/v1/bin", c.tenant.Users[api.RoleOwner].Token, map[string]any{"kind": "company", "id": oslo.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	c.answered(t, c.ask(t, "northwind rate?"), "Here are the terms of business saved for "+nw+":", "terms "+nw)

	c.a.createCompany(c.token, map[string]any{"name": "QX Contoh Sdn Bhd"})
	c.answered(t, c.ask(t, "what is the rate we signed with QX?"), "No terms of business are saved for QX Contoh Sdn Bhd yet.", "terms QX Contoh Sdn Bhd")
	c.answered(t, c.ask(t, "what is the rate we signed with X company"), `No client in HyPlug is called "X". Ask me with the name as it is in HyPlug, or open the client's page and ask again.`, "")
}

// What is asked next goes on with the client, or the clients, just answered
// about; a word that may as well be about a person or a job only then.
func TestBolaGoesOnWithTheClientsJustAnswered(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	const nw = "Northwind Trading Sdn Bhd"
	candidate := c.a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	more := func(question string, on ...string) { // about no client: for the AI, which is off here
		t.Helper()
		body := map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": question}
		if len(on) > 0 {
			body["candidateId"] = on[0]
		}
		res := c.a.ask(c.token, body)
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", question, res.Body)
		assert.Equal(t, api.ErrorCodeASSISTANTOFF, res.Error().Error.Code, question)
	}

	more("and the medical?")
	c.answered(t, c.ask(t, "what are the benefits with Northwind?"), "The benefits at "+nw+", in short:", "benefits "+nw)
	c.answered(t, c.ask(t, "and the medical?"), "Medical cover at "+nw+":", "benefits "+nw+" (medical)")
	c.answered(t, c.ask(t, "medical?"), "Medical cover at "+nw+":", "benefits "+nw+" (medical)")
	c.answered(t, c.ask(t, "medical?", "company", c.harmoni.Id), "Medical cover at Harmoni Health:", "benefits Harmoni Health (medical)")
	more("medical sales managers?")
	more("what is my commission?")
	more("notice period?", candidate.Id) // on a candidate's page: theirs
	more("what does the job market look like?")

	c.answered(t, c.ask(t, "benefits of Northwind and Harmoni"), "The benefits at "+nw+" and Harmoni Health, in short:", "benefits "+nw+", benefits Harmoni Health")
	c.answered(t, c.ask(t, "and the medical?"), "Medical cover at "+nw+" and Harmoni Health:", "benefits "+nw+" (medical), benefits Harmoni Health (medical)")
	c.answered(t, c.ask(t, "what are their terms?"), "No terms of business are saved for Harmoni Health yet. Here are the terms of business saved for "+nw+":", "terms "+nw+", terms Harmoni Health")
	c.answered(t, c.ask(t, "and Bluewater?"), "No terms of business are saved for Bluewater Logistics yet.", "terms Bluewater Logistics")
}

// A question that asks more goes to the AI: what goes with every question
// has no rate or amount; those come from what is looked up for it (1.301.0),
// and both are shown under its answer.
func TestBolaAnswersMoreThanTheTermsWithTheAI(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	ctx := context.Background()
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()
	var asked api.AssistantAskJob
	told := func(question string) (api.AssistantAnswer, string) {
		t.Helper()
		a := c.ask(t, question)
		require.Equal(t, api.AssistantAnswerStatusQueued, a.Status, question)
		asked = aiAnswers(t, c.a, aiConn, a.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Dear Mei, …"), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		raw, err := json.Marshal(asked)
		require.NoError(t, err)
		return c.a.answers(c.token, "chat", "me")[0], string(raw)
	}

	a, sent := told("Draft an email to Northwind about our rate and explain their benefits to a new colleague")
	assert.Equal(t, "terms Northwind Trading Sdn Bhd, benefits Northwind Trading Sdn Bhd", shows(a), "shown under the AI's answer")
	assert.Equal(t, "Dear Mei, …", a.Answer.MustGet())
	assert.Contains(t, sent, "Northwind Trading Sdn Bhd, terms of business: saved, shown below your answer.")
	assert.Contains(t, sent, "- Annual leave: 18 days")
	assert.Contains(t, sent, "- Reference check: Applies Two past managers")
	with, err := json.Marshal(withTheQuestion(asked))
	require.NoError(t, err)
	for _, figure := range []string{"23.5", "77", "17%", "1,234", "155"} {
		assert.NotContains(t, idsAndTimes.ReplaceAllString(string(with), ""), figure, "no rate or amount goes with the question itself")
		assert.Contains(t, sent, figure, "it is looked up")
	}

	a, _ = told("Draft an email to Northwind, Harmoni and Bluewater about our rate and explain their benefits")
	assert.Equal(t, "terms Northwind Trading Sdn Bhd, benefits Northwind Trading Sdn Bhd, terms Harmoni Health, benefits Harmoni Health, terms Bluewater Logistics, benefits Bluewater Logistics",
		shows(a), "every card the AI is told of")

	a, sent = told("Which rate did we sign with Foobar Aerospace?")
	assert.Empty(t, a.Actions)
	assert.Contains(t, sent, `No client in HyPlug is called \"Foobar Aerospace\"`)
	a, sent = told("Is 18% with 3 months guarantee a normal fee?")
	assert.Empty(t, a.Actions)
	assert.NotContains(t, sent, "terms and benefits asked about", "about no client")
	a, sent = told("Find medical sales managers with hybrid roles")
	assert.Empty(t, a.Actions, "a search is no question about a client's benefits")
	assert.NotContains(t, sent, "terms and benefits asked about")

	c.answered(t, c.ask(t, "what's northwind's rate"), "Here are the terms of business saved for Northwind Trading Sdn Bhd:", "terms Northwind Trading Sdn Bhd")
	var status api.AssistantStatus
	c.a.request(http.MethodGet, "/v1/assistant", c.token, nil).JSON(&status)
	assert.EqualValues(t, 75, status.UsedTokens, "HyPlug's own answers use none of the allowance")
}

// A candidate named in such a question stays unnamed to the AI: their name is
// never said to be no client's, and what was asked while the AI was off, when
// nobody read who is named in it, is no earlier turn of the chat later.
func TestBolaNamesNoCandidateToTheAIBesideAClient(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	ctx := context.Background()
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()
	c.a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	told := func(question string, tokens int) string {
		t.Helper()
		a := c.ask(t, question)
		require.Equal(t, api.AssistantAnswerStatusQueued, a.Status, question)
		raw, err := json.Marshal(aiAnswers(t, c.a, aiConn, a.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Noted."), Model: nullable.NewNullableWithValue("m"), InputTokens: tokens, OutputTokens: 5}))
		require.NoError(t, err)
		return string(raw)
	}
	sent := told("what benefits does Dana Lim get?", 10)
	assert.Contains(t, sent, "what benefits does Candidate 1 get?")
	assert.NotContains(t, sent, "Dana")

	told("What should I do first today?", 5000) // the month's allowance is used up
	const alone = "Without the AI (it is off, or its allowance is used up) I can only show what is saved. "
	c.answered(t, c.ask(t, "is Northwind's annual leave enough for Hana Aziz?"), alone+"Annual leave at Northwind Trading Sdn Bhd:", "benefits Northwind Trading Sdn Bhd (annual_leave)")
	c.answered(t, c.ask(t, "what is the rate with Hana Aziz?"), `No client in HyPlug is called "Hana Aziz". Ask me with the name as it is in HyPlug, or open the client's page and ask again.`, "")
	c.answered(t, c.ask(t, "northwind's rate"), "Here are the terms of business saved for Northwind Trading Sdn Bhd:", "terms Northwind Trading Sdn Bhd")

	_, err = testutil.Current.Admin.Exec(ctx, `DELETE FROM ai_use WHERE tenant_id = $1`, c.tenant.ID) // the next month
	require.NoError(t, err)
	sent = told("Who is free this week?", 10)
	assert.Contains(t, sent, "northwind's rate", "an earlier turn, as any other")
	assert.NotContains(t, sent, "Hana")
}

// Someone whose role may not see companies is not shown a client's terms or
// benefits, nor told that they are saved.
func TestBolaShowsAClientsTermsOnlyToWhoMaySeeCompanies(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	owner := c.tenant.Users[api.RoleOwner].Token
	c.ask(t, "northwind's rate") // before: shown
	c.a.setRole(owner, "recruiter", map[string]any{
		"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCompaniesRead), "candidateScope": "all", "jobCandidates": true,
	}, http.StatusOK)
	c.answered(t, c.ask(t, "what is the fee?"), "Your role does not include seeing companies, so I cannot show you a client's terms or benefits.", "")
	res := c.a.ask(c.token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What rate did we sign with Northwind?"})
	assert.Equal(t, api.ErrorCodeASSISTANTOFF, res.Error().Error.Code, "not looked up: %s", res.Body)
}
