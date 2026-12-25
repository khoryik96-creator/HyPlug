package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola beside the CV editor (1.268.0): whatever the question says, the CV
// open in the editor is read (as last saved), with its candidate and their
// original CV, without name, contact details or money; never someone else's,
// and "find the mistakes" searches for nobody.
func TestBolaBesideTheCvEditorReadsTheCvBeingEdited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token

	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Payroll Executive", "phone": "012-345 6789"})
	withCV(t, a, aiConn, token, mei.Id, "Payroll executive: EPF, SOCSO and PCB submissions for 400 staff.")
	ours := a.uploadCV(token, tenant.ID, mei.Id, "formatted", "Mei formatted.docx", simpleDocx(t, "MEI TAN"),
		"MEI TAN | 012-345 6789\nProfile summary: Payroll specialist with a hands on aproach, who cut costs by RM 250,000.")
	arif := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Data Engineer"})
	withCV(t, a, aiConn, token, arif.Id, "Data engineer: Spark pipelines on Databricks.")
	his := a.uploadCV(token, tenant.ID, arif.Id, "formatted", "Arif formatted.docx", simpleDocx(t, "ARIF"), "ARIF RAHMAN\nProfile summary: Builds lakehouses.")

	// The chat was about Arif, dropped on Bola: in the editor of Mei's CV it is about hers all the same.
	bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCandidate, "candidateId": arif.Id, "dropped": true})
	seen := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Make the summary shorter", "candidateId": mei.Id, "editingCvId": ours})
	label := seen.label(mei.Id)
	require.NotEmpty(t, label)
	assert.Contains(t, seen.all, assistant.EditingTitle+"\n"+label+"'s formatted CV, open in HyPlug's CV editor")
	assert.Contains(t, seen.all, "Payroll specialist with a hands on aproach, who cut costs by [amount removed]", "as last saved")
	assert.Contains(t, seen.all, "EPF, SOCSO and PCB submissions", "and the original CV, to write from")
	assert.NotContains(t, seen.all, "Spark pipelines", "not the one dropped before")
	for _, gone := range []string{"MEI TAN", "Mei", "345 6789", "250,000"} {
		assert.NotContains(t, seen.all, gone)
	}

	mistakes := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Find the mistakes in this CV", "candidateId": mei.Id, "editingCvId": ours})
	assert.Contains(t, mistakes.all, "hands on aproach")
	assert.NotContains(t, mistakes.all, "Possible candidates", "no search for people")

	// Another candidate named is read too, the one being edited first.
	both := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Write it in the style of Arif Rahman's CV", "candidateId": mei.Id, "editingCvId": ours})
	assert.Contains(t, both.all, "Read for this question: "+label+", "+both.label(arif.Id))
	assert.Contains(t, both.all, "Spark pipelines")

	// Only a formatted CV of that candidate.
	for name, id := range map[string]string{"another candidate's": his, "none there is": "doc_01jbz6w0m0k8q9x2r3s4t5v6w7"} {
		s := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Make the summary shorter", "candidateId": mei.Id, "editingCvId": id})
		assert.NotContains(t, s.all, assistant.EditingTitle, name)
		assert.NotContains(t, s.all, "lakehouses", name)
		assert.Contains(t, s.all, "EPF, SOCSO and PCB submissions", "she is still read: %s", name)
	}

	// Back on her page, "her CV" is the original again: the one edited is not remembered in its place.
	later := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Summarise her CV", "candidateId": mei.Id})
	assert.Contains(t, later.all, "EPF, SOCSO and PCB submissions")
	assert.NotContains(t, later.all, assistant.EditingTitle)
}

// The CV's own words ask for nothing (1.270.1): "work history", "project
// status" and "emailed clients" bring no notes, contact or client's record;
// the recruiter's own words for their call notes do.
func TestBolaBesideTheCvEditorIsNotSentAskingByTheCvsWords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Payroll Executive"})
	a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": mei.Id, "kind": "call", "body": "Leaving because the team moved to Penang."})
	ours := a.uploadCV(token, tenant.ID, mei.Id, "formatted", "Mei formatted.docx", simpleDocx(t, "MEI TAN"), "Profile summary: Payroll specialist.")

	for _, q := range []string{
		"Shorten the work history",
		"Shorten this: Reported project status weekly, called and emailed clients, took meeting notes and feedback.",
		"Make these bullets\n- Payroll for Northwind Trading Sdn Bhd\n- Exported all my records to Excel, what's the latest on progress",
	} {
		seen := bolaAsk(t, a, aiConn, token, map[string]any{"question": q, "candidateId": mei.Id, "editingCvId": ours})
		assert.Contains(t, seen.all, assistant.EditingTitle, q)
		for _, gone := range []string{assistant.CatchUpTitle, "Penang", assistant.ExportTitle, "Northwind Trading"} {
			assert.NotContains(t, seen.all, gone, q)
		}
	}
	for _, q := range []string{"Write the reason for leaving from my call notes", "What did she say about leaving? Add it", "Use the screening notes: reason for leaving"} {
		seen := bolaAsk(t, a, aiConn, token, map[string]any{"question": q, "candidateId": mei.Id, "editingCvId": ours})
		assert.Contains(t, seen.all, "Penang", q)
	}
	away := bolaAsk(t, a, aiConn, token, map[string]any{"question": "What's the latest on her?", "candidateId": mei.Id})
	assert.Contains(t, away.all, assistant.CatchUpTitle, "away from the editor, as ever")
}

// A part of a CV pasted into the question fits (up to 4,000 characters), and
// editingCvId goes only with whose CV it is, in a chat.
func TestBolaBesideTheCvEditorTakesAPastedPart(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	ours := a.uploadCV(token, tenant.ID, mei.Id, "formatted", "Mei formatted.docx", simpleDocx(t, "MEI TAN"), "Profile summary: Payroll specialist.")

	long := "Shorten this: " + strings.Repeat("Ran payroll. ", 306)
	require.Len(t, long, 3992)
	seen := bolaAsk(t, a, aiConn, token, map[string]any{"question": long + "The end.", "candidateId": mei.Id, "editingCvId": ours})
	assert.True(t, strings.HasSuffix(seen.question, "The end."), "all of it reaches the AI")

	chat := func(with map[string]any) map[string]any {
		body := map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Shorter", "candidateId": mei.Id, "editingCvId": ours}
		for k, v := range with {
			body[k] = v
		}
		return body
	}
	alone := chat(nil)
	delete(alone, "candidateId")
	for name, body := range map[string]map[string]any{
		"too long":                       chat(map[string]any{"question": strings.Repeat("x", 4001)}),
		"without whose it is":            alone,
		"with something dropped":         chat(map[string]any{"dropped": true}),
		"with a CV read in its place":    chat(map[string]any{"documentId": ours}),
		"beside a page of the companion": chat(map[string]any{"page": map[string]any{"url": "https://example.com", "text": "A page"}}),
		"not a chat":                     {"subjectType": "candidate", "subjectId": mei.Id, "kind": "question", "question": "Shorter", "editingCvId": ours},
	} {
		res := a.ask(token, body)
		require.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeVALIDATIONFAILED, res.Error().Error.Code, name)
	}
}
