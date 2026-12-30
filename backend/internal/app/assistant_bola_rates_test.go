package app_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// ratedClients adds to a clientele two more clients with terms saved, someone
// not a client yet with terms and one without, and one in the bin.
func ratedClients(t *testing.T, c clientele) {
	t.Helper()
	c.add(t, "Cahaya Pharma", "18")
	c.add(t, "Maju Foods Bhd", "30.5")
	for name, percent := range map[string]string{"Pelangi Retail": "12", "Suria Elektronik": ""} {
		of := c.add(t, name, percent)
		res := c.a.request(http.MethodPatch, "/v1/companies/"+of.Id, c.token, map[string]any{"version": of.Version, "type": "prospect"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	binned := c.add(t, "Rimbun Digital", "45")
	res := c.a.request(http.MethodPost, "/v1/bin", c.tenant.Users[api.RoleOwner].Token, map[string]any{"kind": "company", "id": binned.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
}

// Every client's terms at once: the clients without any too, others only with
// some, nobody's in the bin, and no other agency's.
func TestEveryClientsTermsAreListed(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	ratedClients(t, c)
	other := newClientele(t)
	other.add(t, "Contoh Berhad", "50")

	var got api.CompanyTermsList
	res := c.a.request(http.MethodGet, "/v1/companies/terms", c.token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	said := map[string]string{}
	names := make([]string, 0, len(got.Items))
	for _, r := range got.Items {
		fee := "none"
		if len(r.Tiers) > 0 {
			fee = r.Tiers[0].FeePercent.MustGet()
		}
		names, said[r.CompanyName] = append(names, r.CompanyName), string(r.Type)+" "+fee+" "+r.SalaryCurrency
		assert.Equal(t, c.tenant.Users[api.RoleRecruiter].ID, r.OwnerId.MustGet(), r.CompanyName)
	}
	assert.Equal(t, []string{"Bluewater Logistics", "Cahaya Pharma", "Harmoni Health", "Maju Foods Bhd", "Northwind Trading Sdn Bhd", "Pelangi Retail"}, names)
	assert.Equal(t, map[string]string{"Bluewater Logistics": "client none MYR", "Harmoni Health": "client none MYR", "Cahaya Pharma": "client 18 MYR", "Maju Foods Bhd": "client 30.5 MYR",
		"Northwind Trading Sdn Bhd": "client 23.5 MYR", "Pelangi Retail": "prospect 12 MYR"}, said)
	assert.Equal(t, "2026-03-02", got.Items[4].SignedOn.MustGet().String())
	assert.True(t, got.Items[0].SignedOn.IsNull())
	assert.NotContains(t, string(res.Body), "Interim cover", "what is written beside the terms stays with each")

	owner := c.tenant.Users[api.RoleOwner].Token
	c.a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCompaniesRead, api.PermissionCompaniesCreate, api.PermissionCompaniesUpdate), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Equal(t, http.StatusForbidden, c.a.request(http.MethodGet, "/v1/companies/terms", c.token, nil).Status)
}

// "What is the highest rate we signed so far?": HyPlug compares all clients'
// terms and tells the AI; what is asked next goes on from its answer.
func TestBolaKnowsTheHighestRateSigned(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	aiConn := aiConnFor(t)
	ratedClients(t, c)

	a := c.ask(t, "what is the highest rate we sign so far")
	require.Equal(t, api.AssistantAnswerStatusQueued, a.Status)
	asked := aiAnswers(t, c.a, aiConn, a.Id, done("30.5%, with Maju Foods Bhd."))
	found := lookedUp(asked)
	require.Len(t, found, 1, "%+v", found)
	rates := found["rates | by: highest fee"]
	assert.Contains(t, rates, "Companies with rates saved: 4 (3 client, 1 prospect).\nClients with no rate saved: 2: Bluewater Logistics; Harmoni Health.\n")
	assert.Contains(t, rates, "Fee: highest 30.5%: Maju Foods Bhd. Lowest 12%: Pelangi Retail. On average 21% ")
	assert.Contains(t, rates, "highest fee first (a fee is a share of the yearly salary; from and below are yearly salaries too):\n- Maju Foods Bhd: Fee: 30.5%; Guarantee: 90 days; Payment within: 30 days\n- Northwind Trading Sdn Bhd: Fee: 23.5%; Guarantee: 77 days; Payment within: 41 days; Signed: 2 Mar 2026\n")
	raw, err := json.Marshal(asked)
	require.NoError(t, err)
	for _, never := range []string{"Rimbun Digital", "Interim cover", "No client in HyPlug is called", "asked about"} {
		assert.NotContains(t, string(raw), never)
	}

	// One client in that answer: "their" is that one, shown at once.
	c.answered(t, c.ask(t, "and what is their guarantee?"), "Here are the terms of business saved for Maju Foods Bhd:", "terms Maju Foods Bhd")

	// More than one: only the AI knows which it meant.
	a = c.ask(t, "which clients pay more than 20%?")
	aiAnswers(t, c.a, aiConn, a.Id, done("Maju Foods Bhd (30.5%) and Northwind Trading Sdn Bhd (23.5%)."))
	a = c.ask(t, "and their guarantee?")
	require.Equal(t, api.AssistantAnswerStatusQueued, a.Status, "%+v", a)
	next := aiLooksUp(t, c.a, aiConn, a.Id, "rates | by: longest guarantee")
	assert.Empty(t, lookedUp(next))
	last := aiAnswers(t, c.a, aiConn, a.Id, done("90 days and 77 days."))
	assert.Contains(t, lookedUp(last)["rates | by: longest guarantee"], "Guarantee: longest 90 days: Cahaya Pharma; Maju Foods Bhd; Pelangi Retail. Shortest 77 days: Northwind Trading Sdn Bhd.")

	// On a client's page its own terms go with it: "the highest rate" may be theirs.
	a = c.ask(t, "what is the highest rate?", "company", c.northwind.Id)
	found = lookedUp(aiAnswers(t, c.a, aiConn, a.Id, done("23.5% here; 30.5% in all.")))
	assert.Contains(t, found["terms | company: Northwind Trading Sdn Bhd"], "Fee: 23.5%")
	assert.Contains(t, found, "rates | by: highest fee")

	// Who may no longer see companies sees none of these answers, nor is any such look-up made.
	owner := c.tenant.Users[api.RoleOwner].Token
	c.a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCompaniesRead, api.PermissionCompaniesCreate, api.PermissionCompaniesUpdate), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	for _, r := range c.a.answers(c.token, "chat", "me") {
		assert.NotContains(t, r.Answer.GetOrEmpty(), "%")
	}
	a = c.ask(t, "what is the highest rate we sign so far")
	asked = aiAnswers(t, c.a, aiConn, a.Id, done("Your role does not show clients' fees."))
	assert.Empty(t, lookedUp(asked))
	assert.NotContains(t, section(asked, "What you can look up in HyPlug"), "\nrates | ")
}

// With the AI off HyPlug says why it does not compare them, and goes on with
// the client that is named next.
func TestBolaSaysOnlyTheAIComparesRates(t *testing.T) {
	t.Parallel()
	c := newClientele(t)
	const nw = "Northwind Trading Sdn Bhd"
	const says = "Only the AI compares all your clients' terms, and it is off, or its allowance is used up. Tell me whose you want to see, up to three clients at a time. The Companies page shows each client's fee."
	for _, q := range []string{"what is the highest rate we sign so far", "which clients pay 25%?", "who signed with us this year"} {
		c.answered(t, c.ask(t, q), says, "")
	}
	c.answered(t, c.ask(t, "Northwind"), "Here are the terms of business saved for "+nw+":", "terms "+nw)
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM job WHERE tenant_id = $1 AND kind IN ('assistant.ask', 'assistant.look_up')`, c.tenant.ID), "nothing waits for an AI")
}
