package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const sameName = "People of the same name"

// Two candidates and a client's contact are called Dana Lim: only one label
// can stand in the place of the name typed, so the AI is told that any of
// them may be meant, with both candidates' pay, and never gives one's as the
// other's.
func TestTwoPeopleOfOneNameAreToldApart(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a, conn := d.a, aiConnFor(t)
	other := a.createCandidate(d.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Nurse"})
	res := a.request(http.MethodPut, "/v1/candidates/"+other.Id+"/compensation", d.token, map[string]any{"expectedVersion": 0, "salaryNotes": nil,
		"currentSalary":  map[string]any{"amount": "4100.00", "currency": "MYR", "period": "month"},
		"expectedSalary": map[string]any{"min": "4600", "max": nil, "currency": "MYR", "period": "month"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	third := a.createContact(d.token, map[string]any{"companyId": d.harmoni.Id, "firstName": "Dana", "lastName": "Lim", "title": "Matron"})

	asked := aiAnswers(t, a, conn, d.ask(t, "what salary does dana lim want?").Id, done("Which one?"))
	labels := map[string]string{}
	for _, p := range a.answers(d.token, "chat", "me")[0].People {
		labels[p.CandidateId] = p.Label
	}
	lead, nurse, matron := labels[d.dana.Id], labels[other.Id], labels[third.Id]
	require.NotEmpty(t, lead)
	require.NotEmpty(t, nurse)
	require.NotEmpty(t, matron)
	says := section(asked, sameName)
	for _, want := range []string{lead, nurse, matron, "have the same name, and the recruiter typed it: any of them may be meant"} {
		assert.Contains(t, says, want)
	}
	found := lookedUp(asked)
	assert.Contains(t, found["candidate | who: "+lead], "MYR 12,500 a month")
	assert.Contains(t, found["candidate | who: "+nurse], "MYR 4,600 a month")
	assert.Contains(t, found["contact | who: "+matron], "Matron; At: Harmoni Health")
	assert.NotContains(t, strings.ToLower(told(t, asked)), "dana")

	asked = aiAnswers(t, a, conn, d.ask(t, "what salary does Siti Aisyah want?").Id, done("Not saved."))
	assert.Empty(t, section(asked, sameName), "the only one of her name")
}

// "What is Mei Tan's number?" with a Mei Tan at two clients: both are looked
// up. One whom the recruiter may not see is not told of.
func TestTwoContactsOfOneNameAreBothLookedUp(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a, conn := d.a, aiConnFor(t)
	a.createContact(d.token, map[string]any{"companyId": d.bluewater.Id, "firstName": "Tan", "lastName": "Mei", "title": "Payroll Lead"})
	a.createCandidate(d.owner.Token, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Welder"})
	a.setRole(d.owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)

	asked := aiAnswers(t, a, conn, d.ask(t, "what is mei tan's number?").Id, done("Which one?"))
	is := d.labelled(t, d.token)
	require.NotEmpty(t, is["Mei Tan"])
	require.NotEmpty(t, is["Tan Mei"], "surname first is the same name")
	says := section(asked, sameName)
	assert.Contains(t, says, is["Mei Tan"])
	assert.Contains(t, says, is["Tan Mei"])
	assert.NotContains(t, says, "andidate", "the owner's own candidate")
	found := lookedUp(asked)
	assert.Contains(t, found["contact | who: "+is["Mei Tan"]], "HR Manager; At: Northwind Trading Sdn Bhd")
	assert.Contains(t, found["contact | who: "+is["Tan Mei"]], "Payroll Lead; At: Bluewater")
}

// A list that goes on after the 25 written out is counted to its end: by the
// list's own numbers, or read on where words are searched for. Nobody's pay
// is shown by being counted.
func TestAListIsCountedToItsEnd(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a := d.a
	for i := range 131 {
		body := map[string]any{"firstName": "Aina", "lastName": fmt.Sprintf("Yusof%c%c", 'a'+i/26, 'a'+i%26), "currentTitle": "Auditor", "tags": []string{"Night shift"}}
		a.createCandidate(d.token, body)
	}
	for i := range 27 {
		firm := a.createCompany(d.token, map[string]any{"name": fmt.Sprintf("Contoh Bakery %c%c Sdn Bhd", 'A'+i/26, 'A'+i%26), "type": "prospect"})
		a.createContact(d.token, map[string]any{"companyId": firm.Id, "firstName": "Farah", "lastName": fmt.Sprintf("Aziz%c%c", 'a'+i/26, 'a'+i%26), "title": "Baker"})
	}
	const newest = "(these are the newest 25; narrow the look-up to see others: these alone do not tell the highest, lowest or most of all)"
	found, _ := d.lookUp(t, d.token, "candidates | search: auditor", "candidates | tag: Night shift", "candidates | owner: me", "clients | search: contoh bakery", "clients | type: prospect", "contacts | search: baker")
	for line, first := range map[string]string{
		"candidates | search: auditor":    "Candidates that match: 131 (looked for in their name, job title or company only",
		"candidates | tag: Night shift":   "Candidates that match: 131\n",
		"candidates | owner: me":          "Candidates that match: 133\n",
		"clients | search: contoh bakery": "Companies that match: 27\n",
		"clients | type: prospect":        "Companies that match: 27\n",
		"contacts | search: baker":        "Contacts that match: 27\n",
	} {
		assert.True(t, strings.HasPrefix(found[line], first), "%s: %.120s", line, found[line])
		assert.Equal(t, 25, strings.Count(found[line], "\n- "), line)
		assert.True(t, strings.HasSuffix(found[line], newest), "%s: %s", line, found[line])
	}
}
