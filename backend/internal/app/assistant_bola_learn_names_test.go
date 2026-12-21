package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola learns (1.244.0): a lesson keeps no name its giver may see, written
// in any case, though the person is on none of their jobs: candidates',
// contacts' and companies' names are looked up by the lesson's words; and
// the person whose page Owl was open on goes too, though never kept.
func TestALessonKeepsNoNameItsGiverMaySeeInAnyCase(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: tenant.Users[api.RoleRecruiter].Token}
	quillon := a.createCompany(c.token, map[string]any{"name": "Quillon Dagangan Berhad"})
	a.createCandidate(c.token, map[string]any{"firstName": "Grace", "lastName": "Vantorre"})
	a.createCandidate(c.token, map[string]any{"firstName": "Ahmad", "lastName": "bin Ismail"})
	a.createContact(c.token, map[string]any{"companyId": quillon.Id, "firstName": "Orla", "lastName": "Penhallow"})

	asked := c.ask(map[string]any{"question": "When does she want to interview?"}, "Not recorded.")
	res := c.rate(asked.answer.Id, map[string]any{"rating": "down", "pagePerson": "Zephyrine Okonkwo-Lark",
		"correction": "grace prefers mornings; call ahmad, then quillon. orla penhallow decides. zephyrine too."})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var fb api.AssistantFeedback
	res.JSON(&fb)
	kept := fb.Correction.MustGet()
	for _, gone := range []string{"grace", "ahmad", "quillon", "orla", "penhallow", "zephyrine"} {
		assert.NotContains(t, kept, gone, kept)
	}
	assert.Contains(t, kept, "a candidate prefers mornings", kept)
	assert.Contains(t, kept, "a client", kept)

	again := c.ask(map[string]any{"question": "Who should I call first?"}, "The client.")
	res = c.rate(again.answer.Id, map[string]any{"rating": "down", "correction": "AHMAD BIN ISMAIL first, then ask GRACE."})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&fb)
	kept = fb.Correction.MustGet()
	for _, gone := range []string{"AHMAD", "ISMAIL", "GRACE", "BIN"} {
		assert.NotContains(t, kept, gone, kept)
	}
	for _, l := range a.lessons(tenant.Users[api.RoleOwner].Token) {
		assert.NotContains(t, l.Correction.MustGet(), "Zephyrine", "the page person is never kept")
	}
}
