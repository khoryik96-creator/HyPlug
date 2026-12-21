package app_test

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const readHeading = "Candidates the recruiter asks about, from HyPlug"

// Scenario 5: "the one I dropped" outlasts other questions and other
// candidates; a bare "her" follows whoever the chat moved on to; when the
// labels start again, the earlier turns stay, written with today's labels.
func TestBolaKeepsTheDropThroughALongChat(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	client := a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": "Statutory audits."})
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant"})
	for _, n := range [][2]string{{"Arif", "Rahman"}, {"Cara", "Tan"}, {"Mei", "Tan"}, {"Bea", "Lim"}} {
		a.createCandidate(c.token, map[string]any{"firstName": n[0], "lastName": n[1], "currentTitle": n[0] + " Officer"})
	}

	c.drop(dana.Id, "Done.")
	for i := range 6 {
		nobody := c.ask(map[string]any{"question": fmt.Sprintf("How many open jobs do I have? (%d)", i)}, "One.")
		require.NotContains(t, nobody.all, readHeading)
	}
	fit := c.ask(map[string]any{"question": "Is the one I dropped a fit for the Senior Auditor job?"}, "Maybe.")
	danaLabel := fit.label(dana.Id)
	require.NotEmpty(t, danaLabel)
	assert.Contains(t, fit.all, "Current title: Senior Accountant", "still the one dropped after six questions")
	assert.Contains(t, fit.all, droppedLine(danaLabel))

	for _, name := range []string{"Arif Rahman", "Cara Tan", "Mei Tan"} {
		c.ask(map[string]any{"question": "Tell me about " + name}, "Fine.")
	}
	her := c.ask(map[string]any{"question": "What's her current title?"}, "Officer.")
	assert.NotContains(t, her.all, "Senior Accountant", "three others since: a bare \"her\" is not her")
	still := c.ask(map[string]any{"question": "And the one I dropped, what's her current title?"}, "Senior Accountant.")
	assert.Contains(t, still.all, "Current title: Senior Accountant", "the drop is remembered on its own")
	assert.Contains(t, still.all, droppedLine(still.label(dana.Id)))
	assert.NotContains(t, still.all, "Current title: Mei Officer", "\"her\" points back at the one dropped: the newest other one is not read")

	// Fill the chat's labels to the limit, as a long chat would: the next new candidate starts them again.
	last := c.ask(map[string]any{"question": "Is the one I dropped ready for an interview?"}, still.label(dana.Id)+" fits the Senior Auditor job.")
	var fill []string
	for i := len(last.answer.People); i < 400; i++ {
		fill = append(fill, fmt.Sprintf("cand_fill%04d", i))
	}
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE assistant_answer SET people = people || $2::text[] WHERE id = $1`, last.answer.Id, fill)
	require.NoError(t, err)
	restart := c.ask(map[string]any{"question": "Is Bea Lim better than the one I dropped?"}, "Both are good.")
	newLabel := restart.label(dana.Id)
	require.NotEmpty(t, newLabel)
	earlier := restart.section("Earlier in this chat")
	require.NotEmpty(t, earlier, "the earlier turns stay when the labels start again")
	assert.Contains(t, earlier, "You: "+newLabel+" fits the Senior Auditor job.", "written with her label now")
	assert.NotContains(t, earlier, "Dana")
}

// "This job" from no page is the job the chat read last; a job open on
// screen wins over it.
func TestBolaCarriesTheJobAskedAbout(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	client := a.createCompany(c.token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	j := a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": "Statutory audit of listed groups."})
	k := a.createJob(c.token, map[string]any{"companyId": client.Id, "title": "Payroll Executive", "description": "Run payroll for 300 staff."})

	c.ask(map[string]any{"question": "Find candidates for this job", "onScreen": map[string]any{"type": "job", "id": j.Id}, "dropped": true}, "Done.")
	more := c.ask(map[string]any{"question": "Find more candidates for this job"}, "Done.")
	assert.Contains(t, more.all, "This chat was last about this job (not open on screen now)")
	assert.Contains(t, more.all, "The job this chat was about: Job\nTitle: Senior Auditor")
	at := strings.Index(more.all, "Possible candidates from HyPlug's own database")
	require.GreaterOrEqual(t, at, 0, "searched: %s", more.all)
	assert.Contains(t, more.all[at:], "For Senior Auditor", "for the job remembered")

	onK := c.ask(map[string]any{"question": "Find more candidates for this job", "onScreen": map[string]any{"type": "job", "id": k.Id}}, "Done.")
	assert.Contains(t, onK.all, "The recruiter has this job open")
	assert.Contains(t, onK.all, "Title: Payroll Executive")
	assert.NotContains(t, onK.all, "Title: Senior Auditor", "the job open wins")
}

// A CV dropped on Bola is the CV "her CV" means, not her newest; one no
// longer hers, or turned into a formatted CV, is never read.
func TestBolaReadsTheCVDropped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant"})
	arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})
	older := withCV(t, a, c.aiConn, c.token, dana.Id, "Dana Lim. Accountant: SAP FICO roll-out at a distributor.")
	res := a.upload("/v1/candidates/"+dana.Id+"/documents", c.token, "original", "cv-2026.pdf", pdfWith("newest"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var newer api.Document
	res.JSON(&newer)
	answerAIJob(t, a, c.aiConn, claimAIJobFor(t, c.aiConn, newer.Id), api.JobKindDocumentTextExtracted, extractedText(newer.Id, "Dana Lim. Senior accountant: Oracle NetSuite month-end close."))
	arifCV := withCV(t, a, c.aiConn, c.token, arif.Id, "Arif Rahman. Finance executive: Xero bookkeeping.")

	c.ask(map[string]any{"question": "Summarise this CV and match this candidate to my open jobs", "candidateId": dana.Id, "documentId": older, "dropped": true}, "Done.")
	sap := c.ask(map[string]any{"question": "Does her CV mention SAP?"}, "Yes.")
	assert.Contains(t, sap.all, "SAP FICO roll-out", "the CV dropped")
	assert.NotContains(t, sap.all, "Oracle NetSuite", "not her newest")

	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE document SET source = 'formatted' WHERE id = $1`, older)
	require.NoError(t, err)
	formatted := c.ask(map[string]any{"question": "Does her CV mention SAP?"}, "No.")
	assert.NotContains(t, formatted.all, "SAP FICO roll-out", "a formatted CV is never read")

	c.ask(map[string]any{"question": "Summarise this CV and match this candidate to my open jobs", "candidateId": dana.Id, "documentId": arifCV, "dropped": true}, "Done.")
	planted := c.ask(map[string]any{"question": "Does her CV mention Xero?"}, "No.")
	assert.NotContains(t, planted.all, "Xero bookkeeping", "another candidate's CV is never read as hers")
}

// A candidate remembered but deleted, out of the recruiter's sight or no
// longer readable is read by nobody and named nowhere; another user's chat
// remembers nothing of this one.
func TestBolaForgetsWhoTheRecruiterCanNoLongerSee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	setup := func() (testutil.Tenant, *bolaChat, api.Candidate) {
		tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
		c := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleRecruiter].Token}
		dana := a.createCandidate(tenant.Users[api.RoleOwner].Token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant", "noticePeriod": map[string]any{"value": 1, "unit": "month"}})
		withCV(t, a, aiConn, c.token, dana.Id, "Dana Lim. Senior accountant: SAP FICO.")
		c.drop(dana.Id, "Done.")
		return tenant, c, dana
	}
	nobody := func(turn bolaTurn, why string) {
		t.Helper()
		assert.NotContains(t, turn.all, readHeading, why)
		assert.NotContains(t, turn.all, "Senior Accountant", why)
		for _, p := range turn.answer.People {
			name, _ := p.Name.Get()
			assert.NotEqual(t, "Dana Lim", name, why)
		}
	}
	recruiter := authz.PermissionsForRole(api.RoleRecruiter)

	tenant, c, dana := setup()
	require.Equal(t, http.StatusCreated, a.bin(tenant.Users[api.RoleOwner].Token, map[string]any{"kind": "candidate", "id": dana.Id}).Status)
	purgeNow(t, a, tenant.ID)
	nobody(c.ask(map[string]any{"question": "Her notice period?"}, "Who?"), "deleted for good")

	tenant, c, _ = setup()
	a.setRole(tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": recruiter, "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	nobody(c.ask(map[string]any{"question": "Her notice period?"}, "Who?"), "out of their scope")

	tenant, c, _ = setup()
	a.setRole(tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": without(recruiter, api.PermissionCandidatesRead), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	nobody(c.ask(map[string]any{"question": "Her notice period?"}, "Who?"), "candidates:read removed")

	tenant, c, _ = setup()
	a.setRole(tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": without(recruiter, api.PermissionDocumentsRead), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	noCV := c.ask(map[string]any{"question": "Her notice period?"}, "One month.") // the drop's answer used her CV: hidden now, but who the chat is about is not
	assert.Contains(t, noCV.all, "Notice period: 1 month")
	assert.NotContains(t, noCV.all, "SAP FICO", "no CV without documents:read")

	other := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleOwner].Token}
	nobody(other.ask(map[string]any{"question": "Her notice period?"}, "Who?"), "another user's chat remembers nothing of this one")
}
