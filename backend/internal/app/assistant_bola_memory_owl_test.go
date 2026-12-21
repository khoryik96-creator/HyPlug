package app_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// owlPage is a profile open in the LinkedIn companion (made up).
func owlPage(person, headline string) map[string]any {
	return map[string]any{"url": "https://www.linkedin.com/in/someone-123/", "title": person + " | LinkedIn", "person": person,
		"text": person + "\n" + headline + "\nKuala Lumpur, Malaysia"}
}

// Scenario 6: Owl shares the chat's memory. With a page open, only "the one
// I dropped" or a label typed reads a HyPlug candidate ("she" is the page's
// person); without a page, "her" is the one dropped; HyPlug's next question
// still remembers her.
func TestOwlRemembersTheCandidateDroppedInHyPlug(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant", "noticePeriod": map[string]any{"value": 1, "unit": "month"}})
	arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})
	c.ask(map[string]any{"question": "Tell me about Arif Rahman"}, "Fine.")
	c.drop(dana.Id, "Done.")
	page := owlPage("Aina Yusof", "Finance Manager at Bluewater Logistics")

	fit := c.ask(map[string]any{"question": "Is the one I dropped a fit for this role?", "page": page}, "Yes.")
	danaLabel := fit.label(dana.Id)
	require.NotEmpty(t, danaLabel)
	assert.Contains(t, fit.all, danaLabel+": Candidate profile\nCurrent title: Senior Accountant")
	assert.Contains(t, fit.all, droppedLine(danaLabel))
	assert.NotContains(t, fit.all, meantLine(danaLabel, whyDropped), "with a page, \"her\" is the page's person, never the one dropped")
	assert.Contains(t, fit.all, "Finance Manager at Bluewater Logistics", "the page is still read")
	assert.Empty(t, fit.section(assistant.DeskTitle), "no desk with a page, so no offers")
	assert.NotContains(t, fit.all, "Aina")
	assert.NotContains(t, fit.all, "Dana")

	better := c.ask(map[string]any{"question": "Is the one I dropped a better fit than her?", "page": page}, "Yes.")
	assert.Contains(t, better.all, droppedLine(danaLabel), "the one dropped is named as that")
	assert.NotContains(t, better.all, `is who "this candidate", "him" or "her" means`, "and \"her\" is left to the page's person")

	she := c.ask(map[string]any{"question": "Is she senior enough?", "page": page}, "Yes.")
	assert.NotContains(t, she.all, readHeading, "with a page, \"she\" is the page's person")

	require.NotEmpty(t, fit.label(arif.Id), "the chat's labels stay")
	byLabel := c.ask(map[string]any{"question": "Has " + danaLabel + " more years than her?", "page": page}, "Yes.")
	assert.Contains(t, byLabel.all, danaLabel+": Candidate profile\nCurrent title: Senior Accountant", "a label typed with a page reads them")
	assert.NotContains(t, byLabel.all, "Finance Executive", "\"her\" with a page is the page's person, no one remembered")

	noPage := c.ask(map[string]any{"question": "Her notice period?"}, "One month.")
	assert.Contains(t, noPage.all, "Notice period: 1 month", "without a page, the one dropped")

	hyplug := c.ask(map[string]any{"question": "What's her current title?"}, "Senior Accountant.")
	assert.Contains(t, hyplug.all, "Current title: Senior Accountant", "the Owl turns kept her as the chat's candidate")
	assert.Contains(t, hyplug.all, meantLine(hyplug.label(dana.Id), whyChat))
}

// The page's person typed in Owl never reaches the AI in a later HyPlug
// turn: the question is kept as the AI saw it.
func TestOwlKeepsThePagePersonOutOfLaterTurns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}

	owl := c.ask(map[string]any{"question": "Is Aina Yusof open to relocating?", "page": owlPage("Aina Yusof", "Payroll Lead at Northwind Trading Sdn Bhd")}, "Not said.")
	assert.Equal(t, "Is the person open to relocating?", owl.question)

	later := c.ask(map[string]any{"question": "What should I do today?"}, "Call your candidates.")
	earlier := later.section("Earlier in this chat")
	assert.Contains(t, earlier, "Recruiter: Is the person open to relocating?")
	assert.NotContains(t, earlier, "Aina")
	assert.NotContains(t, later.all, "Yusof")
}
