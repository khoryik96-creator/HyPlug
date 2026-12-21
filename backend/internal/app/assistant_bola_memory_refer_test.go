package app_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// onScreenLine is how the one candidate open is said to be who "her" means.
func onScreenLine(label string) string {
	return label + ` is the candidate open on the recruiter's screen: "this candidate", "him" or "her" means them.`
}

// Bola remembers (1.241.0): "the one I dropped" and "this candidate" or
// "her" in one question are two people, each named as what the question
// calls them; a remembered candidate read beside the one open does not stop
// matching "him" to the recruiter's jobs; and "her" right after a contact is
// dropped is that contact, not the chat's candidate.
func TestBolaKeepsEachReferentApart(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	client := a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": "Statutory audits under MFRS."})
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant"})
	arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})

	// "Which of my jobs suit him?" on Arif's page, with Dana remembered: Arif is matched.
	c.ask(map[string]any{"question": "Tell me about Dana Lim"}, "Fine.")
	him := c.ask(map[string]any{"question": "Which of my jobs suit him?", "candidateId": arif.Id}, "The Senior Auditor job.")
	arifLabel, danaLabel := him.label(arif.Id), him.label(dana.Id)
	require.NotEmpty(t, arifLabel)
	require.NotEmpty(t, danaLabel)
	assert.Contains(t, him.all, alsoLine(danaLabel, whyChat), "Dana is read too")
	assert.Contains(t, him.all, jobsToMatchTitle+arifLabel+" against\n", "%s", him.all)
	assert.Contains(t, him.all, "Senior Auditor at Northwind Trading Sdn Bhd")

	// The spec's own example: the one dropped against the one open.
	c.drop(dana.Id, "Done.")
	better := c.ask(map[string]any{"question": "Is the one I dropped better than this candidate?", "candidateId": arif.Id}, "About the same.")
	assert.Contains(t, better.all, droppedLine(danaLabel), "%s", better.all)
	assert.Contains(t, better.all, onScreenLine(arifLabel), "\"this candidate\" is the one open")
	assert.NotContains(t, better.all, meantLine(danaLabel, whyDropped), "the one dropped is not what \"this candidate\" means")
	her := c.ask(map[string]any{"question": "Is the one I dropped a better fit than her?", "candidateId": arif.Id}, "About the same.")
	assert.Contains(t, her.all, droppedLine(danaLabel))
	assert.Contains(t, her.all, onScreenLine(arifLabel), "\"her\" is the one open")
	c.ask(map[string]any{"question": "Tell me about Arif Rahman"}, "Fine.")
	noPage := c.ask(map[string]any{"question": "Is the one I dropped better than her?"}, "About the same.")
	assert.Contains(t, noPage.all, droppedLine(danaLabel), "%s", noPage.all)
	assert.Contains(t, noPage.all, meantLine(arifLabel, whyChat), "no page: her is the chat's other candidate")
	assert.NotContains(t, noPage.all, meantLine(danaLabel, whyDropped))
	ownPage := c.ask(map[string]any{"question": "Is the one I dropped better than her?", "candidateId": dana.Id}, "About the same.")
	assert.Contains(t, ownPage.all, droppedLine(danaLabel), "%s", ownPage.all)
	assert.Contains(t, ownPage.all, meantLine(arifLabel, whyChat), "on the dropped one's own page: her is still the other one")

	// A contact dropped, then "her": the contact, never Dana's calls.
	mei := a.createContact(c.token, map[string]any{"companyId": client.Id, "firstName": "Mei", "lastName": "Tan"})
	c.ask(map[string]any{"question": "Tell me about Dana Lim"}, "Fine.")
	c.ask(map[string]any{"question": "What roles is this contact hiring for?", "onScreen": map[string]any{"type": "contact", "id": mei.Id}, "dropped": true}, "The Senior Auditor.")
	spoke := c.ask(map[string]any{"question": "When did we last speak to her?"}, "Not recorded.")
	assert.NotContains(t, spoke.all, "Contact with "+danaLabel, "Dana's calls are not read for the contact")
	assert.NotContains(t, spoke.all, readHeading, "no candidate is read")
	assert.Contains(t, spoke.all, assistant.RememberedTitle, "the contact dropped is read again")
	again := c.ask(map[string]any{"question": "What's her email?"}, "Not recorded.")
	assert.Contains(t, again.all, assistant.RememberedTitle, "and stays who \"her\" is")
	assert.NotContains(t, again.all, readHeading)
	named := c.ask(map[string]any{"question": "What is Arif Rahman's notice period and when can he start?"}, "Two months.")
	assert.Contains(t, named.all, arifLabel+": Candidate profile", "he is Arif, who is named")
	assert.NotContains(t, named.all, assistant.RememberedTitle, "not the contact dropped")
	his := c.ask(map[string]any{"question": "and his salary expectations?"}, "Not said.")
	assert.Contains(t, his.all, meantLine(arifLabel, whyChat), "his is still Arif: %s", his.all)
	assert.NotContains(t, his.all, assistant.RememberedTitle)

	c.ask(map[string]any{"question": "Tell me about Dana Lim"}, "Fine.")
	c.ask(map[string]any{"question": "What roles is this contact hiring for?", "onScreen": map[string]any{"type": "contact", "id": mei.Id}, "dropped": true}, "The Senior Auditor.")
	onJob := c.ask(map[string]any{"question": "Is she a fit for this job?", "onScreen": map[string]any{"type": "job", "id": job.Id}}, "Yes.")
	assert.Contains(t, onJob.all, meantLine(danaLabel, whyChat), "a job open: she is the chat's candidate, not the contact dropped")

	c.ask(map[string]any{"question": "Tell me about Dana Lim"}, "Fine.")
	c.ask(map[string]any{"question": "Who works at this company?", "onScreen": map[string]any{"type": "company", "id": client.Id}, "dropped": true}, "Nobody yet.")
	company := c.ask(map[string]any{"question": "Would she suit this company?"}, "Yes.")
	assert.Contains(t, company.all, meantLine(danaLabel, whyChat), "a company is never she: Dana is read")

	back := c.ask(map[string]any{"question": "What is Dana Lim's current title?"}, "Senior Accountant.")
	assert.Contains(t, back.all, "Current title: Senior Accountant")
	title := c.ask(map[string]any{"question": "When did we last call her?"}, "Not recorded.")
	assert.Contains(t, title.all, "Contact with "+danaLabel, "once a candidate is asked about again, \"her\" is the candidate")
}
