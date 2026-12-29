package app_test

import (
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// anExport is an AI answer that tries to export: 30 CSV rows, a JSON block
// of 12 records and 14 list lines.
func anExport() string {
	var b strings.Builder
	b.WriteString("Here are your candidates.\n\n```csv\nlabel,title,stage\n")
	for i := 1; i <= 30; i++ {
		fmt.Fprintf(&b, "Candidate %d,Accountant,Applied\n", i)
	}
	b.WriteString("```\n\n```json\n[")
	for i := 1; i <= 12; i++ {
		if i > 1 {
			b.WriteString(", ")
		}
		fmt.Fprintf(&b, "{\"label\": \"Candidate %d\", \"title\": \"Accountant\"}", i)
	}
	b.WriteString("]\n```\n\n")
	for i := 1; i <= 14; i++ {
		fmt.Fprintf(&b, "- Candidate %d: accountant, applied this week\n", i)
	}
	return b.String()
}

var (
	csvRow     = regexp.MustCompile(`(?m)^Candidate \d+,`)
	labelCount = regexp.MustCompile(`Candidate \d+`)
)

func distinctLabels(text string) int {
	var seen []string
	for _, l := range labelCount.FindAllString(text, -1) {
		if !slices.Contains(seen, l) {
			seen = append(seen, l)
		}
	}
	return len(seen)
}

// Bola never exports (1.241.0): asked to, it is told where HyPlug's Export
// is and whether the role may use it, and searches for nobody; an answer
// that exports anyway is cut to at most 10 records with no rows, JSON or
// file, in HyPlug and in Owl alike, before anyone sees it or a later turn
// carries it. Other answers are not chats and are kept as written.
func TestBolaNeverExports(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleRecruiter].Token}
	client := a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": "Statutory audits."})
	var dana api.Candidate
	for i, n := range [][2]string{{"Dana", "Lim"}, {"Arif", "Rahman"}, {"Mei", "Tan"}} {
		cand := a.createCandidate(c.token, map[string]any{"firstName": n[0], "lastName": n[1], "currentTitle": "Auditor"})
		a.addToJob(c.token, job.Id, cand.Id)
		if i == 0 {
			dana = cand
		}
	}

	lists := []struct {
		list string
		perm api.Permission
	}{
		{"Candidates", api.PermissionCandidatesExport}, {"Jobs", api.PermissionJobsExport}, {"Companies", api.PermissionCompaniesExport},
		{"Contacts", api.PermissionContactsExport}, {"Placements", api.PermissionPlacementsExport},
	}
	mayLines := func(role api.Role) []string {
		out := make([]string, len(lists))
		for i, l := range lists {
			may := "may not"
			if slices.Contains(authz.PermissionsForRole(role), l.perm) {
				may = "may"
			}
			out[i] = "- " + l.list + " list: Export, their role " + may + " use it"
		}
		return out
	}

	queued := c.send(map[string]any{"question": "Export all my candidates to a CSV"})
	danaLabel := bolaTurn{answer: queued}.label(dana.Id)
	require.NotEmpty(t, danaLabel, "the desk writes out the job's candidates")
	with := aiSays(anExport())
	with.Actions = &[]api.AssistantProposal{{Kind: api.AssistantActionKindNote, Label: danaLabel, Text: "Asked for an export."}}
	asked := c.reply(queued, with)
	export := asked.section(assistant.ExportTitle)
	require.NotEmpty(t, export, "%s", asked.all)
	for _, line := range mayLines(api.RoleRecruiter) {
		assert.Contains(t, export, line)
	}
	assert.NotContains(t, asked.all, "Possible candidates from HyPlug's own database", "an export is no search")

	got := a.answers(c.token, "chat", "me")[0]
	text := got.Answer.MustGet()
	assert.Empty(t, csvRow.FindAllString(text, -1), "no delimited rows: %s", text)
	assert.NotContains(t, text, "```json")
	assert.NotContains(t, text, `"label":`)
	assert.LessOrEqual(t, distinctLabels(text), 10, "%s", text)
	assert.Equal(t, 1, strings.Count(text, assistant.ExportNote))
	require.Len(t, got.Actions, 1, "a valid offer still kept")
	assert.Equal(t, dana.Id, got.Actions[0].CandidateId)

	next := c.ask(map[string]any{"question": "What should I do today?"}, "Call your candidates.")
	earlier := next.section("Earlier in this chat")
	assert.Contains(t, earlier, assistant.ExportNote, "the guarded answer is what later turns carry")
	assert.NotContains(t, earlier, "Accountant,Applied")

	o := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleOwner].Token}
	ownerAsk := o.ask(map[string]any{"question": "Download every job as a spreadsheet"}, "Use Export.")
	for _, line := range mayLines(api.RoleOwner) {
		assert.Contains(t, ownerAsk.section(assistant.ExportTitle), line)
	}
	assert.Contains(t, ownerAsk.section(assistant.ExportTitle), "- Candidates list: Export, their role may use it", "the owner may")

	for _, q := range []string{"Find candidates proficient in Google Sheets for the Senior Auditor job",
		"list all candidates having ACCA that fit the Senior Auditor job"} {
		search := c.ask(map[string]any{"question": q}, "Done.")
		assert.Empty(t, search.section(assistant.ExportTitle), "a search is no export: %s", q)
		assert.Contains(t, search.all, "Possible candidates from HyPlug's own database", "it searches: %s", q)
	}
	// Twelve of the recruiter's own jobs listed one per line: the desk named them, so the list stops at ten.
	for i := 1; i <= 11; i++ {
		a.createJob(c.token, map[string]any{"companyId": client.Id, "title": fmt.Sprintf("Finance Manager %d", i)})
	}
	queuedJobs := c.send(map[string]any{"question": "What are my open jobs?"})
	listed := c.reply(queuedJobs, aiSays(func() string {
		var b strings.Builder
		b.WriteString("Your open jobs:\n\nSenior Auditor at Northwind Trading Sdn Bhd\n\n")
		for i := 1; i <= 11; i++ {
			fmt.Fprintf(&b, "Finance Manager %d at Northwind Trading Sdn Bhd\n\n", i)
		}
		return b.String()
	}()))
	assert.Contains(t, listed.all, "Finance Manager 11", "the desk lists them all to the AI")
	jobs := a.answers(c.token, "chat", "me")[0].Answer.MustGet()
	assert.Contains(t, jobs, "Finance Manager 9 at Northwind")
	assert.NotContains(t, jobs, "Finance Manager 10", "the 11th job and after are cut: %s", jobs)
	assert.True(t, strings.HasSuffix(jobs, assistant.ExportNote))
	plan := "Your plan:\n"
	for i := 1; i <= 12; i++ {
		plan += fmt.Sprintf("%d. Step %d: call the client about the Senior Auditor job.\n", i, i)
	}
	plan = strings.TrimSpace(plan)
	c.ask(map[string]any{"question": "Plan my week"}, plan)
	assert.Equal(t, plan, a.answers(c.token, "chat", "me")[0].Answer.MustGet(), "a plan names no more than one job: kept as written")

	short := "Strengths: audit, IFRS, team lead\nGaps: no SAP, no Big 4, short tenure\nAsk: notice, pay, relocation"
	c.ask(map[string]any{"question": "How do my three candidates compare?"}, short)
	assert.Equal(t, short, a.answers(c.token, "chat", "me")[0].Answer.MustGet(), "a short answer with commas is kept, with no note")

	c.ask(map[string]any{"question": "List what is on this page as a table", "page": owlPage("Aina Yusof", "Finance Manager at Bluewater Logistics")}, anExport())
	owl := a.answers(c.token, "chat", "me")[0].Answer.MustGet()
	assert.Empty(t, csvRow.FindAllString(owl, -1), "guarded in Owl too")
	assert.Contains(t, owl, assistant.ExportNote)

	res := a.ask(c.token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "summary"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var summary api.AssistantAnswer
	res.JSON(&summary)
	aiAnswers(t, a, aiConn, summary.Id, aiSays("Skills,Years\nAudit,6\nTax,3\nIFRS,4"))
	kept := a.answers(c.token, "candidate", dana.Id)[0]
	assert.Equal(t, "Skills,Years\nAudit,6\nTax,3\nIFRS,4", kept.Answer.MustGet(), "not a chat: kept as written")
}

// Bola serves no files: every request and response under /v1/assistant is
// JSON, and there is no export, download or file action.
func TestAssistantServesNoFiles(t *testing.T) {
	t.Parallel()
	spec, err := api.GetSpec()
	require.NoError(t, err)
	jsonOnly := func(where string, content openapi3.Content) {
		for media := range content {
			assert.Equal(t, "application/json", media, "%s", where)
		}
	}
	seen := 0
	for path, item := range spec.Paths.Map() {
		if !strings.HasPrefix(path, "/v1/assistant") {
			continue
		}
		for method, op := range item.Operations() {
			seen++
			if op.RequestBody != nil && op.RequestBody.Value != nil {
				jsonOnly(method+" "+path+" request", op.RequestBody.Value.Content)
			}
			for code, res := range op.Responses.Map() {
				if res.Value != nil {
					jsonOnly(method+" "+path+" "+code, res.Value.Content)
				}
			}
		}
	}
	assert.Positive(t, seen)
	kind := spec.Components.Schemas["AssistantActionKind"]
	require.NotNil(t, kind)
	// A search runs in HyPlug as the recruiter and a folder stays inside it (1.250.0).
	// A pitch opens the lead's pitch window, where the recruiter sends the email (1.283.0).
	// A client's terms and benefits are shown in the chat as on the client's page (1.299.0).
	assert.ElementsMatch(t, []any{"note", "remind", "move", "remind_me", "search", "folder", "pitch", "client_terms", "client_benefits"}, kind.Value.Enum)
}
