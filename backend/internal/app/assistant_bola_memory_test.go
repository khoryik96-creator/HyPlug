package app_test

import (
	"context"
	"net/http"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// bolaChat is one user's Bola chat in a test: each question is posted, its
// queued job claimed and answered, and what reached the AI kept.
type bolaChat struct {
	t      *testing.T
	a      *testApp
	aiConn *pgx.Conn
	token  string
}

// bolaTurn is one question: the answer as queued, and what the AI was sent.
type bolaTurn struct {
	answer   api.AssistantAnswer
	sections []api.AssistantSection
	all      string                     // every section's title and text
	lookedUp map[string]string          // what HyPlug looked up for it first (1.301.0)
	question string                     // the question as the AI saw it
	lessons  []api.AssistantLessonForAI // the agency's lessons sent with it (Bola learns, 1.244.0)
}

func (s bolaTurn) label(id string) string {
	for _, p := range s.answer.People {
		if p.CandidateId == id {
			return p.Label
		}
	}
	return ""
}

func (s bolaTurn) section(title string) string {
	for _, sec := range s.sections {
		if sec.Title == title {
			return sec.Text
		}
	}
	return ""
}

func aiSays(text string) api.AssistantAnsweredJob {
	return api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue(text), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5}
}

// send posts a chat question and leaves it queued.
func (c *bolaChat) send(body map[string]any) api.AssistantAnswer {
	c.t.Helper()
	body["subjectType"], body["subjectId"], body["kind"] = "chat", "me", "question"
	res := c.a.ask(c.token, body)
	require.Equal(c.t, http.StatusAccepted, res.Status, "%s", res.Body)
	var out api.AssistantAnswer
	res.JSON(&out)
	return out
}

// reply plays the AI worker for a queued question.
func (c *bolaChat) reply(queued api.AssistantAnswer, with api.AssistantAnsweredJob) bolaTurn {
	c.t.Helper()
	asked := aiAnswers(c.t, c.a, c.aiConn, queued.Id, with)
	var all strings.Builder
	for _, sec := range withTheQuestion(asked) {
		all.WriteString(sec.Title + "\n" + sec.Text + "\n")
	}
	turn := bolaTurn{answer: queued, sections: asked.Sections, all: all.String(), lookedUp: lookedUp(asked), question: asked.Question.MustGet()}
	if asked.Lessons != nil {
		turn.lessons = *asked.Lessons
	}
	return turn
}

func (c *bolaChat) ask(body map[string]any, answer string) bolaTurn {
	c.t.Helper()
	return c.reply(c.send(body), aiSays(answer))
}

// drop is a candidate dropped on Bola, as the web sends it.
func (c *bolaChat) drop(candidateID, answer string) bolaTurn {
	c.t.Helper()
	return c.ask(map[string]any{"question": "Summarise this candidate and match them to my open jobs", "candidateId": candidateID, "dropped": true}, answer)
}

func meantLine(label, why string) string {
	return label + ` is who "this candidate", "him" or "her" means (` + why + `).`
}

func droppedLine(label string) string {
	return label + ` is who "the one I dropped" means (` + whyDropped + `).`
}

func alsoLine(label, why string) string {
	return label + " is also read (" + why + "): if the question plainly follows on from them, answer about them, and say which candidate you mean."
}

const (
	whyDropped = "the one the recruiter dropped on Bola"
	whyChat    = "the candidate this chat is about"
	whyScreen  = "open on the recruiter's screen"
)

var anyRM = regexp.MustCompile(`\bRM\b`)

// Bola remembers (1.241.0), scenario 1: a candidate dropped on Bola is who
// "her" means in the questions after it, from no page or from another
// candidate's page; no pay ever reaches the AI; an action on "her" is kept
// with her candidate id.
func TestBolaRemembersTheCandidateDropped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}

	client := a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Finance Manager", "description": "Lead a team of five accountants."})
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant", "noticePeriod": map[string]any{"value": 1, "unit": "month"}})
	withCV(t, a, c.aiConn, c.token, dana.Id, "Dana Lim. Senior accountant: month-end close and audits. Expected salary RM 8,500.")
	res := a.request(http.MethodPut, "/v1/candidates/"+dana.Id+"/compensation", c.token, map[string]any{
		"expectedVersion": 0, "currentSalary": nil, "expectedSalary": map[string]any{"min": "8500", "currency": "MYR", "period": "month"},
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})
	cara := a.createCandidate(c.token, map[string]any{"firstName": "Cara", "lastName": "Tan", "currentTitle": "Audit Associate"})
	a.addToJob(c.token, job.Id, dana.Id)

	dropped := c.drop(dana.Id, "Dana is a strong senior accountant, expecting RM 8,500.")
	danaLabel := dropped.label(dana.Id)
	require.NotEmpty(t, danaLabel)

	// (a) From no page, "her" is the one dropped.
	her := c.ask(map[string]any{"question": "What's her notice period?"}, "One month.")
	assert.Equal(t, danaLabel, her.label(dana.Id), "the chat's labels stay")
	assert.Contains(t, her.all, danaLabel+": Candidate profile")
	assert.Contains(t, her.all, "Notice period: 1 month")
	assert.Contains(t, her.all, meantLine(danaLabel, whyDropped))

	// (b) Dropped again, then asked on Arif's page: both read, the one dropped meant.
	c.drop(dana.Id, "Done.")
	onArif := c.ask(map[string]any{"question": "What's her notice period?", "candidateId": arif.Id}, "One month.")
	arifLabel := onArif.label(arif.Id)
	require.NotEmpty(t, arifLabel)
	assert.Contains(t, onArif.all, meantLine(danaLabel, whyDropped))
	assert.Contains(t, onArif.all, alsoLine(arifLabel, whyScreen))

	// (c) Arif's page was learned; on Cara's page now, the recruiter has moved: Cara first.
	onCara := c.ask(map[string]any{"question": "Is she ready to start soon?", "candidateId": cara.Id}, "Yes.")
	caraLabel := onCara.label(cara.Id)
	require.NotEmpty(t, caraLabel)
	assert.Contains(t, onCara.all, meantLine(caraLabel, whyScreen))
	assert.Contains(t, onCara.all, alsoLine(danaLabel, whyChat))

	// (d) Her pay is looked up, in her compensation alone (1.301.0): what goes
	// with every question, her CV too, stays without an amount.
	pay := c.ask(map[string]any{"question": "And her expected salary?"}, "None saved.")
	assert.Contains(t, pay.lookedUp["candidate | who: "+caraLabel], "Their pay: nothing saved.")
	require.Len(t, pay.lookedUp, 1, "of the one meant alone")
	c.drop(dana.Id, "Done.")
	pay = c.ask(map[string]any{"question": "And her expected salary?"}, "RM 8,500.")
	require.Len(t, pay.lookedUp, 1)
	assert.Contains(t, pay.lookedUp["candidate | who: "+danaLabel], "8,500")
	for _, s := range pay.sections {
		if !strings.HasPrefix(s.Title, "Looked up: ") && s.Title != "Earlier in this chat" {
			assert.False(t, anyRM.MatchString(s.Text), "no amount in ringgit goes with every question: %s", s.Title)
		}
	}

	// (e) "Move her" is offered for her label, and kept with her id.
	move := c.send(map[string]any{"question": "Move her to Interview for the Finance Manager job"})
	moveLabel := bolaTurn{answer: move}.label(dana.Id)
	require.NotEmpty(t, moveLabel, "she is read for the move")
	stage, title := "Interview", "Finance Manager"
	with := aiSays("I can move " + moveLabel + " to Interview.")
	with.Actions = &[]api.AssistantProposal{{Kind: api.AssistantActionKindMove, Label: moveLabel, Stage: &stage, Job: &title}}
	c.reply(move, with)
	got := a.answers(c.token, "chat", "me")[0]
	require.Len(t, got.Actions, 1)
	assert.Equal(t, dana.Id, got.Actions[0].CandidateId)
	assert.Equal(t, api.AssistantActionKindMove, got.Actions[0].Kind)
}

// Scenario 2: "compare them" after two drops reads both and searches for
// nobody; "which one fits the client's job?" takes the client's only open
// job, and none when it has two.
func TestBolaComparesTheCandidatesDropped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}

	client := a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Finance Manager", "description": "Lead the finance team at the Klang warehouse."})
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant"})
	arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})

	c.drop(dana.Id, "Done.")
	c.drop(arif.Id, "Done.")
	compare := c.ask(map[string]any{"question": "Compare them"}, "Both are good.")
	danaLabel, arifLabel := compare.label(dana.Id), compare.label(arif.Id)
	require.NotEmpty(t, danaLabel)
	require.NotEmpty(t, arifLabel)
	assert.Contains(t, compare.all, danaLabel+": Candidate profile\nCurrent title: Senior Accountant")
	assert.Contains(t, compare.all, arifLabel+": Candidate profile\nCurrent title: Finance Executive")
	assert.Contains(t, compare.all, `"Them", "both" or "which one" means `)
	assert.NotContains(t, compare.all, "Possible candidates from HyPlug's own database", "about them, no search")

	which := c.ask(map[string]any{"question": "Which one fits the Northwind Trading Sdn Bhd job better?"}, "Dana.")
	assert.Contains(t, which.all, "Current title: Senior Accountant")
	assert.Contains(t, which.all, "Current title: Finance Executive")
	assert.Contains(t, which.all, "The job asked about: Job description\nLead the finance team at the Klang warehouse.", "the client's only open job")
	assert.NotContains(t, which.all, "Possible candidates from HyPlug's own database")

	a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Payroll Executive", "description": "Run payroll for 300 staff."})
	two := c.ask(map[string]any{"question": "Which one fits the Northwind Trading Sdn Bhd job better?"}, "Which job?")
	assert.NotContains(t, two.all, "The job asked about", "two open jobs: none is guessed")
	assert.Contains(t, two.all, "Current title: Senior Accountant")
	assert.Contains(t, two.all, "Current title: Finance Executive")
}

// Scenario 4: the memory is in the database, not the browser: signed in
// again, "her" is still the one dropped; GET says which answer was a drop.
func TestBolaRemembersAfterSigningInAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	user := tenant.Users[api.RoleRecruiter]
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: user.Token}
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant", "noticePeriod": map[string]any{"value": 1, "unit": "month"}})
	drop := c.drop(dana.Id, "Done.")

	fresh, err := testutil.Verifier().Mint(tenant.ID, user.ID, time.Hour)
	require.NoError(t, err)
	again := &bolaChat{t: t, a: a, aiConn: c.aiConn, token: fresh}
	her := again.ask(map[string]any{"question": "Her notice period?"}, "One month.")
	assert.Contains(t, her.all, "Notice period: 1 month", "remembered by the server alone")

	list := a.answers(fresh, "chat", "me")
	require.Len(t, list, 2)
	for _, got := range list {
		if got.Id == drop.answer.Id {
			assert.Equal(t, &api.AssistantDropped{Kind: api.AssistantDroppedKindCandidate, Id: dana.Id}, got.Dropped)
		} else {
			assert.Nil(t, got.Dropped, "a typed question was no drop")
		}
	}
}

// A follow-up asked while the drop is still being answered: the drop is in
// "Earlier in this chat" as still being answered, and she is read from it.
func TestBolaFollowsADropStillBeingAnswered(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant", "noticePeriod": map[string]any{"value": 1, "unit": "month"}})

	c.send(map[string]any{"question": "Summarise this candidate and match them to my open jobs", "candidateId": dana.Id, "dropped": true})
	her := c.ask(map[string]any{"question": "Her notice period?"}, "One month.")
	earlier := her.section("Earlier in this chat")
	assert.Contains(t, earlier, "Recruiter: Summarise this candidate and match them to my open jobs")
	assert.Contains(t, earlier, "still being answered")
	assert.Contains(t, her.all, "Notice period: 1 month", "read from the queued drop")
	assert.NotContains(t, her.all, "Dana")
}

// The ask is audited with no more than its subject; the AI never sees an id.
func TestBolaMemoryStaysOutOfTheAuditAndThePrompt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant"})
	doc := withCV(t, a, c.aiConn, c.token, dana.Id, "Dana Lim. Senior accountant.")
	client := a.createCompany(c.token, map[string]any{"name": "Bluewater Logistics"})
	job := a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": "Audit the group's accounts."})

	turns := []bolaTurn{
		c.ask(map[string]any{"question": "Summarise this CV and match this candidate to my open jobs", "candidateId": dana.Id, "documentId": doc, "dropped": true}, "Done."),
		c.ask(map[string]any{"question": "Find candidates for this job", "onScreen": map[string]any{"type": "job", "id": job.Id}, "dropped": true}, "Done."),
		c.ask(map[string]any{"question": "Does her CV fit this job?"}, "Yes."),
	}
	for _, turn := range turns {
		var changes map[string]any
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT changes FROM audit_log WHERE action = 'assistant.asked' AND entity_id = $1`, turn.answer.Id).Scan(&changes))
		assert.Equal(t, map[string]any{"subjectType": "chat", "subjectId": tenant.Users[api.RoleRecruiter].ID, "kind": "question"}, changes, "the subject alone: no focus, no ids remembered")
		for _, id := range []string{"cand_", "doc_", "jo_", `"c":`, `"x":`} {
			assert.NotContains(t, turn.all, id)
			assert.NotContains(t, turn.question, id)
		}
	}
}
