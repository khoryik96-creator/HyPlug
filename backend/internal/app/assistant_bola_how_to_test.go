package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The Help the web sends with "how do I export my candidates?": a part for
// candidates (candidates:export) and one for jobs (jobs:export).
var exportsHelp = []map[string]any{{
	"id": "exports", "title": "Export to Excel or CSV", "needs": []string{"candidates:export", "jobs:export"},
	"parts": []map[string]any{
		{"heading": "Export candidates", "needs": []string{"candidates:export"}, "points": []string{"Candidates › Export gives an Excel file of what the search finds."}},
		{"heading": "Export jobs", "needs": []string{"jobs:export"}, "points": []string{"Jobs › Export gives the jobs list."}},
	},
}}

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
	assert.Contains(t, asked.all, "- Export candidates (their role may not use this: Export candidates; no steps given)")
	assert.NotContains(t, asked.all, "Candidates › Export gives", "no steps for what their role may not do")
	assert.Contains(t, asked.all, "- Export jobs (their role may use this): Jobs › Export gives the jobs list.")
	assert.Contains(t, asked.all, "The agency's owner can change what each role may do, in Settings › Roles and access.")
	assert.NotContains(t, asked.all, "candidates:export")

	// The owner lets recruiters export candidates: what HyPlug tells the AI follows.
	perms := append(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesExport)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	allowed := bolaAsk(t, a, aiConn, recruiter, map[string]any{"question": "How do I export my candidates to Excel?", "howTo": exportsHelp})
	assert.Contains(t, allowed.all, "- Export candidates (their role may use this): Candidates › Export gives an Excel file")
	byOwner := bolaAsk(t, a, aiConn, owner, map[string]any{"question": "How do I export my candidates to Excel?", "howTo": exportsHelp})
	assert.Contains(t, byOwner.all, "They may change what each role may do themselves, in Settings › Roles and access.")

	// A topic Help hides from them: no steps at all.
	audit := []map[string]any{{"id": "team-roles", "title": "Settings, team and roles", "parts": []map[string]any{
		{"heading": "Audit log", "needs": []string{"auditlog:read"}, "points": []string{"Settings › Audit log: every change in the company, newest first."}},
	}}}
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
	assert.NotContains(t, changes, "Export gives")

	assert.Equal(t, http.StatusForbidden, a.ask(tenant.Users[api.RoleViewer].Token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question",
		"question": "How do I export?", "howTo": exportsHelp}).Status, "a viewer may not use Bola")
}

// "How do I find candidates for the Finance Manager job?" is explained, not
// run as a search; the same words without Help sent search as before.
func TestBolaHowToFindIsNotASearch(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	client := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	a.createJob(token, map[string]any{"companyId": client.Id, "title": "Finance Manager", "description": "Month-end close, MFRS reporting and SAP FICO."})
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Finance Manager", "email": "dana@example.com"})
	withCV(t, a, aiConn, token, dana.Id, "Finance manager: month-end close, MFRS reporting, SAP FICO")

	q := "How do I find candidates for the Finance Manager job?"
	search := []map[string]any{{"id": "search", "title": "Finding candidates", "parts": []map[string]any{
		{"heading": "Search", "points": []string{"The search box on Candidates finds them by name, skill or title."}}}}}
	explained := bolaAsk(t, a, aiConn, token, map[string]any{"question": q, "howTo": search})
	assert.Contains(t, explained.all, assistant.HowToTitle)
	assert.NotContains(t, explained.all, assistant.FoundTitle, "explained, not searched")
	assert.Contains(t, bolaAsk(t, a, aiConn, token, map[string]any{"question": q}).all, assistant.FoundTitle, "without Help: a search, as before")
}

// What the contract refuses: too many topics, parts or points, a point too
// long, an empty one, a permission or id that is not one, or Help sent with a
// question about a record.
func TestBolaHowToIsChecked(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	topic := func(id string, needs []string, parts ...map[string]any) map[string]any {
		return map[string]any{"id": id, "title": "Exports", "needs": needs, "parts": parts}
	}
	part := map[string]any{"heading": "Export", "points": []string{"Press Export."}}
	five := []map[string]any{part, part, part, part, part}
	nine := make([]string, 9)
	for i := range nine {
		nine[i] = "Press Export."
	}
	for name, howTo := range map[string][]map[string]any{
		"4 topics":       {topic("a", nil, part), topic("b", nil, part), topic("c", nil, part), topic("d", nil, part)},
		"5 parts":        {topic("a", nil, five...)},
		"9 points":       {topic("a", nil, map[string]any{"heading": "Export", "points": nine})},
		"601 characters": {topic("a", nil, map[string]any{"heading": "Export", "points": []string{strings.Repeat("x", 601)}})},
		"no points":      {topic("a", nil, map[string]any{"heading": "Export", "points": []string{}})},
		"no permission":  {topic("a", []string{"nope:read"}, part)},
		"a bad id":       {topic("Bad Id", nil, part)},
	} {
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "How do I export?", "howTo": howTo})
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", name, res.Body)
	}
	res := a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "question", "question": "How do I export?", "howTo": exportsHelp})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), `"field":"howTo"`)
}
