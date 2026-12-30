package app_test

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// lookedUpFirst runs what HyPlug looks up for a question before the AI is
// asked, when it does.
func lookedUpFirst(t *testing.T, a *testApp, answerID string) {
	t.Helper()
	var tenant string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT coalesce(max(tenant_id), '') FROM job
		WHERE kind = 'assistant.look_up' AND status = 'pending' AND payload->'ask'->>'answerId' = $1`, answerID).Scan(&tenant))
	if tenant != "" {
		runCoreJobsUntilIdle(t, a, tenant)
	}
}

// aiLooksUp plays the Python worker: the AI asks for these look-ups instead
// of answering, and HyPlug makes them. It returns what the AI was told so far.
func aiLooksUp(t *testing.T, a *testApp, conn *pgx.Conn, answerID string, lines ...string) api.AssistantAskJob {
	t.Helper()
	lookedUpFirst(t, a, answerID)
	job := claimAIJobWhere(t, conn, "answerId", answerID)
	require.Equal(t, string(api.JobKindAssistantAsk), job.Kind)
	var asked api.AssistantAskJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	back := asked
	back.Ai = nil
	answerAIJob(t, a, conn, job, api.JobKindAssistantLookUp, api.AssistantLookUpJob{Ask: back, Lines: lines, InputTokens: 100, OutputTokens: 20})
	return asked
}

// lookedUp is what was looked up for a question, by the look-up as asked for.
func lookedUp(asked api.AssistantAskJob) map[string]string {
	out := map[string]string{}
	for _, s := range asked.Sections {
		if line, ok := strings.CutPrefix(s.Title, "Looked up: "); ok {
			out[line] = s.Text
		}
	}
	return out
}

// withTheQuestion are the sections that go with a question by themselves: not
// the list of what can be looked up, nor what was.
func withTheQuestion(asked api.AssistantAskJob) []api.AssistantSection {
	return slices.DeleteFunc(slices.Clone(asked.Sections), func(s api.AssistantSection) bool {
		return s.Title == "What you can look up in HyPlug" || strings.HasPrefix(s.Title, "Looked up: ")
	})
}

func done(answer string) api.AssistantAnsweredJob {
	return api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue(answer), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5}
}

// "How many contacts do we have at Northwind?": HyPlug counts them and
// gives the AI each as a label with their job title, never a name, phone or
// email; the recruiter reads the names.
func TestBolaKnowsTheContactsAtAClient(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	aiConn := aiConnFor(t)
	mei := c.a.createContact(c.token, map[string]any{"companyId": c.northwind.Id, "firstName": "Mei", "lastName": "Tan", "title": "HR Manager", "email": "mei.tan@northwind.test", "phone": "+60 12-345 6789"})
	c.a.createContact(c.token, map[string]any{"companyId": c.northwind.Id, "firstName": "Arif", "lastName": "Rahman", "title": "Finance Director"})
	c.a.createContact(c.token, map[string]any{"companyId": c.harmoni.Id, "firstName": "Bea", "lastName": "Lim", "title": "Matron"})

	a := c.ask(t, "tell me about the number of contacts we have in northwind")
	require.Equal(t, api.AssistantAnswerStatusQueued, a.Status)
	asked := aiAnswers(t, c.a, aiConn, a.Id, done("2 contacts: Contact 1, the Finance Director, and Contact 2, the HR Manager."))
	found := lookedUp(asked)["contacts | company: Northwind Trading Sdn Bhd"]
	require.NotEmpty(t, found, "%+v", asked.Sections)
	assert.Contains(t, found, "Contacts at Northwind Trading Sdn Bhd in HyPlug: 2 (2 active).")
	assert.Contains(t, found, "HR Manager; active; email and phone saved")
	assert.Contains(t, found, "Finance Director; active; no phone or email saved")
	assert.NotContains(t, found, "Matron")
	raw, err := json.Marshal(asked)
	require.NoError(t, err)
	for _, private := range []string{"Mei", "Arif", "mei.tan", "345 6789", "Rahman"} {
		assert.NotContains(t, string(raw), private)
	}

	got := c.a.answers(c.token, "chat", "me")[0]
	require.Len(t, got.People, 2)
	names := map[string]string{}
	for _, p := range got.People {
		names[p.Label] = p.Name.GetOrEmpty()
	}
	assert.Equal(t, map[string]string{"Contact 1": "Arif Rahman", "Contact 2": "Mei Tan"}, names)
	assert.Contains(t, []string{got.People[0].CandidateId, got.People[1].CandidateId}, mei.Id)
}

// The AI asks for more itself: twice at most, each thing once, and its own
// words for a look-up are understood.
func TestBolaLooksUpWhatTheAIAsksFor(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	aiConn := aiConnFor(t)
	c.a.createJob(c.token, map[string]any{"companyId": c.northwind.Id, "title": "Warehouse Supervisor"})

	a := c.ask(t, "anything I should know before I ring them?")
	first := aiLooksUp(t, c.a, aiConn, a.Id, "client | company: northwind", "jobs | client: Northwind Trading | status: open", "weather | in: Penang")
	require.NotNil(t, first.LookUps)
	assert.Equal(t, 2, *first.LookUps)
	list := section(first, "What you can look up in HyPlug")
	assert.Contains(t, list, "\nterms | company: NAME = ")
	assert.Contains(t, list, "Not shown to the recruiter's role", "a recruiter does not see everything")

	second := aiLooksUp(t, c.a, aiConn, a.Id, "terms | company: Northwind Trading Sdn Bhd")
	assert.Equal(t, 1, *second.LookUps)
	found := lookedUp(second)
	assert.Contains(t, found["client | company: northwind"], "Jobs in HyPlug: 1 (1 open)")
	assert.Contains(t, found["client | company: northwind"], "Saved of them: terms of business and benefits")
	assert.Contains(t, found["jobs | client: Northwind Trading | status: open"], "- Warehouse Supervisor: open; Openings: 1")
	assert.Contains(t, found["weather | in: Penang"], "There is no such look-up.")

	third := aiAnswers(t, c.a, aiConn, a.Id, done("One open job; the fee is 23.5%."))
	assert.Equal(t, 0, *third.LookUps)
	terms := lookedUp(third)["terms | company: Northwind Trading Sdn Bhd"]
	assert.Contains(t, terms, "Terms of business with Northwind Trading Sdn Bhd, signed on 2 Mar 2026")
	assert.Contains(t, terms, "Fee: 23.5%; Guarantee: 77 days; Payment: 41 days after the invoice")
	assert.Contains(t, terms, "Interim cover at 17%")
	assert.Equal(t, "One open job; the fee is 23.5%.", c.a.answers(c.token, "chat", "me")[0].Answer.MustGet())
}

func section(asked api.AssistantAskJob, title string) string {
	for _, s := range asked.Sections {
		if s.Title == title {
			return s.Text
		}
	}
	return ""
}

// A look-up that runs twice (its worker was stopped at the end) asks the AI
// once; one for someone who has left since reads nothing for them.
func TestALookUpRunsOnceAndOnlyForSomeoneWhoMaySignIn(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	aiConn := aiConnFor(t)
	ctx := context.Background()
	c.a.createContact(c.token, map[string]any{"companyId": c.northwind.Id, "firstName": "Mei", "lastName": "Tan", "title": "HR Manager"})
	lookUp := c.a.modules.OutsideJobHandlers()[api.JobKindAssistantLookUp]
	require.NotNil(t, lookUp)
	first := func(answerID string) (raw []byte) {
		t.Helper()
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT payload FROM job WHERE kind = 'assistant.look_up' AND payload->'ask'->>'answerId' = $1`, answerID).Scan(&raw))
		return raw
	}
	asked := func(answerID string) (n int) {
		t.Helper()
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM job WHERE kind = 'assistant.ask' AND payload->>'answerId' = $1`, answerID).Scan(&n))
		return n
	}

	a := c.ask(t, "who are our contacts at northwind?")
	assert.Zero(t, asked(a.Id), "looked up first: the AI is asked once, with what was found")
	job := jobqueue.Job{TenantID: c.tenant.ID, Payload: first(a.Id)}
	require.NoError(t, lookUp(ctx, job))
	require.NoError(t, lookUp(ctx, job))
	assert.Equal(t, 1, asked(a.Id))
	var kinds string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE action = 'assistant.looked_up' AND entity_id = $1`, a.Id).Scan(&kinds))
	assert.JSONEq(t, `{"kinds":["contacts"]}`, kinds, "which kind, never of whom")
	seen := aiAnswers(t, c.a, aiConn, a.Id, done("Contact 1."))
	assert.Contains(t, lookedUp(seen)["contacts | company: Northwind Trading Sdn Bhd"], "HR Manager")

	a = c.ask(t, "who are our contacts at northwind?")
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE app_user SET active = false WHERE id = $1`, c.tenant.Users[api.RoleRecruiter].ID)
	require.NoError(t, err)
	require.NoError(t, lookUp(ctx, jobqueue.Job{TenantID: c.tenant.ID, Payload: first(a.Id)}))
	var raw string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT payload::text FROM job WHERE kind = 'assistant.ask' AND payload->>'answerId' = $1`, a.Id).Scan(&raw))
	assert.NotContains(t, raw, "Looked up: ")
	assert.NotContains(t, raw, "HR Manager")
}
