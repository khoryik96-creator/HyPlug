package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The Help the web names with "how do I export my candidates?": the export
// topic's parts for candidates (candidates:export…) and for jobs and
// placements (jobs:export, placements:export). HyPlug reads their words and
// needs from its own copy of the Help.
var exportsHelp = []map[string]any{{"id": "exports", "parts": []int{1, 2}}}

// How-to questions (1.242.0): the Help sent with them reaches the AI tagged
// with what the asker's role may use, as the company set it in Roles and
// access, with no steps for what it may not; with Owl's page too; never a
// search for "how do I find…"; only the topics' ids in the audit.
func TestBolaAnswersHowToFromHelpByRole(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleViewer)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token

	// The recruiter's role as HyPlug ships it: jobs, not candidates.
	asked := bolaAsk(t, a, aiConn, recruiter, map[string]any{"question": "How do I export my candidates to Excel?", "howTo": exportsHelp})
	assert.Contains(t, asked.all, assistant.HowToTitle)
	assert.Contains(t, asked.all, "- Candidates, companies and contacts (their role may not use this: Export candidates; ")
	assert.NotContains(t, asked.all, "On the Candidates, Companies or Contacts list", "no steps for what their role may not do")
	assert.Contains(t, asked.all, "- Jobs and placements (their role may: Export the job list; may not: Export placements")
	assert.Contains(t, asked.all, "On the Jobs or Placements list, search or filter")
	assert.Contains(t, asked.all, "The agency's owner can change what each role may do, in Settings › Roles and access.")
	assert.NotContains(t, asked.all, "candidates:export")

	// The owner lets recruiters export candidates: what HyPlug tells the AI follows.
	perms := append(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesExport)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	allowed := bolaAsk(t, a, aiConn, recruiter, map[string]any{"question": "How do I export my candidates to Excel?", "howTo": exportsHelp})
	assert.Contains(t, allowed.all, "- Candidates, companies and contacts (their role may: Export candidates; may not: ")
	assert.Contains(t, allowed.all, "On the Candidates, Companies or Contacts list")
	byOwner := bolaAsk(t, a, aiConn, owner, map[string]any{"question": "How do I export my candidates to Excel?", "howTo": exportsHelp})
	assert.Contains(t, byOwner.all, "They may change what each role may do themselves, in Settings › Roles and access.")

	// A topic Help hides from them: no steps at all.
	audit := []map[string]any{{"id": "team-roles", "parts": []int{5}}}
	hidden := bolaAsk(t, a, aiConn, recruiter, map[string]any{"question": "Where is the audit log?", "howTo": audit})
	assert.Contains(t, hidden.all, "- Audit log (their role may not use this: ")
	assert.NotContains(t, hidden.all, "every change in the company")

	assert.NotContains(t, bolaAsk(t, a, aiConn, recruiter, map[string]any{"question": "Who needs a call today?"}).all, assistant.HowToTitle, "none sent: none read")

	// Owl beside a page gets it too (What's new it never does).
	beside := bolaAsk(t, a, aiConn, recruiter, map[string]any{"question": "How do I export my candidates?", "howTo": exportsHelp,
		"page": map[string]any{"url": "https://www.linkedin.com/in/dana-lim/", "text": "Dana Lim, Finance Manager at Northwind Trading Sdn Bhd."}})
	assert.Contains(t, beside.all, assistant.HowToTitle)
	assert.Contains(t, beside.all, "The page the recruiter has open")

	// The audit has the topics' ids, never their words.
	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'assistant.asked'
		AND entity_id = $2`, tenant.ID, asked.answer.Id).Scan(&changes))
	assert.Contains(t, changes, `"howTo": ["exports"]`)
	assert.NotContains(t, changes, "Export, then choose")

	assert.Equal(t, http.StatusForbidden, a.ask(tenant.Users[api.RoleViewer].Token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question",
		"question": "How do I export?", "howTo": exportsHelp}).Status, "a viewer may not use Bola")
}

// sentWith is the Help the browser's own matcher sends with a question
// (testdata/bola_how_to.json, written by task gen and checked by
// web/src/help/howToFixture.test.ts).
func sentWith(t *testing.T, question string) any {
	t.Helper()
	raw, err := os.ReadFile("testdata/bola_how_to.json")
	require.NoError(t, err)
	var sent map[string]any
	require.NoError(t, json.Unmarshal(raw, &sent))
	howTo, ok := sent[question]
	require.True(t, ok, "%q is not in testdata/bola_how_to.json: add it to howToFixture.test.ts and run task gen", question)
	return howTo
}

// A question that asks how to find and names what (a skill, a job, a place)
// is searched, with the Help the browser sends as well; "how do I find
// candidates?" with Help is only explained; with none sent, it searches as before.
func TestBolaHowToFindIsNotASearch(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	client := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	a.createJob(token, map[string]any{"companyId": client.Id, "title": "Finance Manager", "description": "Month-end close, MFRS reporting and SAP FICO."})
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Finance Manager", "email": "dana@example.com"})
	withCV(t, a, aiConn, token, dana.Id, "Finance manager: month-end close, MFRS reporting, SAP FICO")

	for _, q := range []string{"where can I find a Python developer?", "how can I find someone who knows SAP FICO?",
		"How do i find candidates who know SAP for Northwind", "how do I find accountants in KL",
		"How do I find candidates for the Finance Manager job?", "how to find candidates for the Finance Manager job",
		"how do I see candidates for the Finance Manager job?"} {
		asked := bolaAsk(t, a, aiConn, token, map[string]any{"question": q, "howTo": sentWith(t, q)})
		assert.Contains(t, asked.all, assistant.FoundTitle, "%s: searched", q)
		assert.Contains(t, asked.all, assistant.HowToTitle, "%s: and how to search, from Help", q)
	}
	finance := bolaAsk(t, a, aiConn, token, map[string]any{"question": "How do I find candidates for the Finance Manager job?",
		"howTo": sentWith(t, "How do I find candidates for the Finance Manager job?")})
	assert.Contains(t, finance.all, "## Search for candidates", "the search topic, not team and roles")
	assert.NotContains(t, finance.all, "## Settings, team and roles")
	assert.Contains(t, finance.all, "- Candidate 1: Finance Manager", "the job's candidates found")

	bare := "how do I find candidates?"
	explained := bolaAsk(t, a, aiConn, token, map[string]any{"question": bare, "howTo": sentWith(t, bare)})
	assert.Contains(t, explained.all, assistant.HowToTitle)
	assert.NotContains(t, explained.all, assistant.FoundTitle, "nothing named to find: explained, not searched")
	assert.Contains(t, bolaAsk(t, a, aiConn, token, map[string]any{"question": bare}).all, assistant.FoundTitle, "no Help sent: searched as before")
	for _, q := range []string{"can I see candidates for the Finance Manager job?", "find candidates for the Finance Manager job"} {
		assert.Contains(t, bolaAsk(t, a, aiConn, token, map[string]any{"question": q}).all, assistant.FoundTitle, "%s: a search", q)
	}
}

// The request names Help by id and part number only: its own words, or a
// part said to need nothing, are refused, so they never reach the AI.
func TestBolaHowToTextComesFromHyPlugNotTheRequest(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	for name, howTo := range map[string][]map[string]any{
		"its own title":  {{"id": "exports", "title": "Dana Lim expected RM 8,765", "parts": []int{1}}},
		"its own needs":  {{"id": "exports", "needs": []string{}, "parts": []int{1}}},
		"its own points": {{"id": "exports", "parts": []map[string]any{{"heading": "Export candidates", "needs": []string{"jobs:export"}, "points": []string{"Fee RM 12,000"}}}}},
	} {
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "How do I export my candidates?", "howTo": howTo})
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", name, res.Body)
	}
	// Unknown topics and parts are left out; the rest is HyPlug's own words, tagged by the role.
	asked := bolaAsk(t, a, aiConn, token, map[string]any{"question": "How do I export my candidates?",
		"howTo": []map[string]any{{"id": "no-such-topic", "parts": []int{0}}, {"id": "exports", "parts": []int{1, 39, 1}}}})
	assert.Contains(t, asked.all, "- Candidates, companies and contacts (their role may not use this: ")
	assert.NotContains(t, asked.all, "no-such-topic")
	assert.Equal(t, 1, strings.Count(asked.all, "- Candidates, companies and contacts"), "a part named twice is read once")
	none := bolaAsk(t, a, aiConn, token, map[string]any{"question": "How do I export my candidates?", "howTo": []map[string]any{{"id": "exports", "parts": []int{39}}}})
	assert.NotContains(t, none.all, assistant.HowToTitle, "no part left: no section")
}

// What the contract refuses: too many topics or parts, a part number that
// is not one, an id that is not one, or Help named with a question about a
// record.
func TestBolaHowToIsChecked(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	topic := func(id string, parts ...int) map[string]any { return map[string]any{"id": id, "parts": parts} }
	for name, howTo := range map[string][]map[string]any{
		"4 topics":    {topic("a", 0), topic("b", 0), topic("c", 0), topic("d", 0)},
		"5 parts":     {topic("a", 0, 1, 2, 3, 4)},
		"no parts":    {topic("a")},
		"part -1":     {topic("a", -1)},
		"part 40":     {topic("a", 40)},
		"a bad id":    {topic("Bad Id", 0)},
		"a part name": {{"id": "a", "parts": []string{"Export"}}},
	} {
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "How do I export?", "howTo": howTo})
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", name, res.Body)
	}
	res := a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "question", "question": "How do I export?", "howTo": exportsHelp})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), `"field":"howTo"`)
}

// Bola never exports (1.241.0), also when asked how to: "how do I export my
// candidates?" comes with Help's Export steps, and an answer that makes a
// file anyway is cut before anyone sees it.
func TestBolaHowToExportStillMakesNoFile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token}
	queued := c.send(map[string]any{"question": "How do I export my candidates to a CSV?", "howTo": exportsHelp})
	asked := c.reply(queued, aiSays(anExport()))
	assert.Contains(t, asked.all, assistant.HowToTitle)
	assert.Contains(t, asked.all, "- Jobs and placements (their role may: Export the job list; may not: Export placements")
	text := a.answers(c.token, "chat", "me")[0].Answer.MustGet()
	assert.Empty(t, csvRow.FindAllString(text, -1), "no delimited rows: %s", text)
	assert.NotContains(t, text, "```json")
	assert.LessOrEqual(t, distinctLabels(text), 10, "%s", text)
	assert.Contains(t, text, assistant.ExportNote)
}
