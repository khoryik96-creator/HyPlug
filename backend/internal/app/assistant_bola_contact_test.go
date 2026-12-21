package app_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Scenario 3: "when did we last call him?" about the candidate the chat
// means gets their calls of the last 90 days as dates, kinds and outcomes,
// never what a note says; "him" follows rules 5d and 5e.
func TestBolaSaysWhenACandidateWasLastCalled(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner].Token
	c := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleRecruiter].Token}
	arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})
	for _, n := range []map[string]any{
		{"subjectType": "candidate", "subjectId": arif.Id, "kind": "call", "body": "Talked through the counter offer from Bluewater Logistics.", "outcome": "interested"},
		{"subjectType": "candidate", "subjectId": arif.Id, "kind": "whatsapp", "body": "Sent the job description on WhatsApp."},
	} {
		res := a.request(http.MethodPost, "/v1/notes", c.token, n)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	kl, err := time.LoadLocation("Asia/Kuala_Lumpur")
	require.NoError(t, err)
	today := time.Now().In(kl).Format("Mon 2 Jan 2006")

	about := c.ask(map[string]any{"question": "Tell me about Arif Rahman"}, "A finance executive.")
	arifLabel := about.label(arif.Id)
	require.NotEmpty(t, arifLabel)
	called := c.ask(map[string]any{"question": "When did we last call him?"}, "Today.")
	contact := called.section("Contact with " + arifLabel + " (last 90 days)")
	require.NotEmpty(t, contact, "%s", called.all)
	assert.Contains(t, contact, "Calls: 1; the last one, call, on "+today+": interested.")
	assert.Contains(t, contact, "Last WhatsApp messages noted: "+today+".")
	for _, gone := range []string{"counter offer", "Bluewater", "job description", "Arif"} {
		assert.NotContains(t, called.all, gone, "never what a note says, nor a name")
	}

	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesRead), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	hidden := c.ask(map[string]any{"question": "When did we last call him?"}, "I can't see notes.")
	assert.Contains(t, hidden.section("Contact with "+arifLabel+" (last 90 days)"), "Calls and notes: (not read: the recruiter may not see these")

	// 5d: asked first about Arif on Dana's page, then "him" on the same page: Arif.
	fresh := func() (*bolaChat, api.Candidate, api.Candidate) {
		tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
		c := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleRecruiter].Token}
		arif := a.createCandidate(c.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Finance Executive"})
		dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Senior Accountant"})
		return c, arif, dana
	}
	d, arif5d, dana5d := fresh()
	first := d.ask(map[string]any{"question": "Tell me about Arif Rahman", "candidateId": dana5d.Id}, "Fine.")
	assert.NotContains(t, first.all, " is who \"this candidate\"", "a question naming Arif is about Arif")
	stayed := d.ask(map[string]any{"question": "When did we last call him?", "candidateId": dana5d.Id}, "Never.")
	assert.Contains(t, stayed.all, meantLine(stayed.label(arif5d.Id), whyChat), "the recruiter has not moved since")
	assert.Contains(t, stayed.all, alsoLine(stayed.label(dana5d.Id), whyScreen))
	assert.NotEmpty(t, stayed.section("Contact with "+stayed.label(arif5d.Id)+" (last 90 days)"))

	// 5e: asked about Arif from no page, then "him" after opening Dana's page: Dana.
	e, arif5e, dana5e := fresh()
	e.ask(map[string]any{"question": "Tell me about Arif Rahman"}, "Fine.")
	moved := e.ask(map[string]any{"question": "When did we last call him?", "candidateId": dana5e.Id}, "Never.")
	danaLabel := moved.label(dana5e.Id)
	assert.Contains(t, moved.all, meantLine(danaLabel, whyScreen), "opened after: the one on screen")
	assert.Contains(t, moved.all, alsoLine(moved.label(arif5e.Id), whyChat))
	assert.Contains(t, moved.section("Contact with "+danaLabel+" (last 90 days)"), "Calls: none recorded.")
}
