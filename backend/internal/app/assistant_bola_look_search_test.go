package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// "How many candidates know Python?", "who lives in Penang and can start in
// a month?", "which clients are in logistics?": each is found by what is
// saved of them, as the lists find it, and never by a name or job title that
// happens to hold the word.
func TestBolaFindsPeopleByWhatIsSavedOfThem(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	a := d.a
	arif := a.createCandidate(d.token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Data Engineer", "skills": []string{"Python"}, "location": "George Town, Penang",
		"availability": "looking", "noticePeriod": map[string]any{"value": 1, "unit": "month"}})
	bea := a.createCandidate(d.token, map[string]any{"firstName": "Bea", "lastName": "Lim", "currentTitle": "Storekeeper", "location": "Ipoh", "tags": []string{"Night shift"}})
	a.readCV(d.token, bea.Id, "Drove a reach truck at Contoh Logistik for four years. Some Python at night school.")
	a.createCandidate(d.token, map[string]any{"firstName": "Hafiz", "lastName": "Ismail", "currentTitle": "Python Trainer", "currentCompany": "Penang Foods", "availability": "passive"})
	res := a.request(http.MethodPut, "/v1/candidates/"+arif.Id+"/compensation", d.token, map[string]any{"expectedVersion": 0, "currentSalary": nil, "salaryNotes": nil,
		"expectedSalary": map[string]any{"min": "7400", "max": nil, "currency": "MYR", "period": "month"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodGet, "/v1/folders?kind=candidate", d.token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var folders api.FolderList
	res.JSON(&folders)
	require.Len(t, folders.Items, 1)
	res = a.request(http.MethodPost, "/v1/folders/"+folders.Items[0].Id+"/items", d.token, map[string]any{"itemIds": []string{bea.Id, d.siti.Id}})
	require.Less(t, res.Status, 300, "%s", res.Body)
	ipoh := a.createCompany(d.token, map[string]any{"name": "Rimbun Digital Sdn Bhd", "industry": "Cold storage and logistics", "city": "Ipoh", "country": "MY", "about": "Runs reach trucks day and night."})
	a.createContact(d.token, map[string]any{"companyId": ipoh.Id, "firstName": "Christopher", "lastName": "Goh", "title": "Director", "role": "hiring_manager"})
	a.createContact(d.token, map[string]any{"companyId": ipoh.Id, "firstName": "Aina", "lastName": "Yusof", "title": "People Partner", "role": "hr"})

	want := map[string]struct {
		first string
		rows  []string // of each row in turn, what tells whose it is
	}{
		"candidates | skill: python":                {"Candidates that match: 1 (looked for among their skills only; cv: looks in their whole CV and profile)", []string{"Data Engineer"}},
		"candidates | cv: python":                   {"Candidates that match: 3", []string{"Python Trainer", "Storekeeper", "Data Engineer"}},
		"candidates | cv: python NOT engineer":      {"Candidates that match: 2", []string{"Python Trainer", "Storekeeper"}},
		"candidates | skill: reach truck":           {"None has it among their skills. Candidates who have it in their CV or elsewhere on their profile: 1", []string{"Storekeeper"}},
		"candidates | search: night school":         {"None has it in their name, job title or company. Candidates who have it in their CV or elsewhere on their profile: 1", []string{"Storekeeper"}},
		"candidates | place: penang":                {"Candidates that match: 1", []string{"Data Engineer; Lives in: George Town, Penang"}},
		"candidates | availability: looking":        {"Candidates that match: 1", []string{"Data Engineer"}},
		"candidates | notice: 30 days":              {"Candidates that match: 1", []string{"Data Engineer"}},
		"candidates | expects: MYR 7,500":           {"Candidates that match: 1", []string{"Data Engineer"}},
		"candidates | folder: finance leads":        {"Candidates that match: 2", []string{"Storekeeper", "Senior Accountant"}},
		"candidates | tag: Night shift | place: x":  {"No candidate in HyPlug matches all of that. Fewer or other words may find some.", nil},
		"candidates | search: glassblower":          {"No candidate in HyPlug matches that, neither in their name, job title or company nor anywhere in their CV or profile. Fewer or other words may find some.", nil},
		"clients | industry: logistics":             {"Companies that match: 2", []string{"Rimbun Digital Sdn Bhd: client; Industry: Cold storage and logistics; Where: Ipoh", "Bluewater Logistics"}},
		"clients | place: Ipoh | industry: retail":  {"No company in HyPlug matches that, by its name, website, industry, town or what is written about it. Fewer or other words may find some.", nil},
		"clients | search: reach trucks":            {"None has it in its name or website. Companies that have it in their industry, town or what is written about them: 1", []string{"Rimbun Digital Sdn Bhd"}},
		"contacts | role: HR":                       {"Contacts that match: 1", []string{"People Partner"}},
		"contacts | role: hiring manager":           {"Contacts that match: 1", []string{"Director"}},
		"contacts | company: Rimbun | search: hr":   {"Contacts at Rimbun Digital Sdn Bhd in HyPlug: 2 (2 active). Of them that match (a search looks in their name, job title and role in hiring): 1.", []string{"People Partner"}},
		"notes | company: Northwind | search: ipoh": {"Notes and calls on Northwind Trading Sdn Bhd: 1; with \"ipoh\" in them: 1.", []string{"They open a depot in Ipoh next year."}},
		"candidates | quiet: 5 | place: Ipoh":       {"Candidates that match: 1", []string{"Storekeeper"}},
		`candidates | cv: "reach truck`:             {"HyPlug did not understand this look-up (boolean: ", nil},
		"clients | country: Malaysia":               {"No company in HyPlug matches that", nil},
	}
	lines := make([]string, 0, len(want))
	for line := range want {
		lines = append(lines, line)
	}
	found, all := d.lookUp(t, d.token, lines...)
	for line, w := range want {
		got := strings.Split(found[line], "\n")
		assert.True(t, strings.HasPrefix(got[0], w.first), "%s: %s", line, found[line])
		if !assert.Len(t, got[1:], len(w.rows), "%s: %s", line, found[line]) {
			continue
		}
		for i, says := range w.rows {
			assert.Contains(t, got[1+i], says, line)
		}
	}
	for _, private := range []string{"Arif", "Rahman", "Hafiz", "Christopher", "Aina"} {
		assert.NotContains(t, all, private)
	}
}

// What a role does not show is no way to search either: not by pay, not by
// the words of a CV nobody of it may open, nor by whom was not in touch.
func TestBolaSearchesByNothingTheRoleHides(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	d.a.readCV(d.token, d.siti.Id, "Holds a forklift licence.")
	kept := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionCandidatesCompensationUpdate, api.PermissionNotesRead, api.PermissionFoldersUse)
	kept = without(kept, api.PermissionJobsSalaryRead, api.PermissionJobsSalaryUpdate, api.PermissionOffersSalaryRead, api.PermissionOffersSalaryUpdate, api.PermissionPlacementsFeesRead, api.PermissionPlacementsFeesUpdate)
	d.a.setRole(d.owner.Token, "recruiter", map[string]any{"version": 0, "permissions": kept, "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	hers := d.a.createCandidate(d.owner.Token, map[string]any{"firstName": "Grace", "lastName": "Goh", "currentTitle": "Finance Director", "skills": []string{"Python"}})
	require.NotEmpty(t, hers.Id)
	found, _ := d.lookUp(t, d.token, "candidates | expects: MYR 20000", "candidates | quiet: 5", "candidates | folder: Finance leads", "candidates | search: finance", "candidates | skill: python")
	const hidden = "The recruiter's role in HyPlug does not show this"
	for _, line := range []string{"candidates | expects: MYR 20000", "candidates | folder: Finance leads"} {
		assert.Contains(t, found[line], hidden, line)
	}
	assert.NotContains(t, found["candidates | quiet: 5"], "match: ")
	assert.True(t, strings.HasPrefix(found["candidates | search: finance"], "Candidates that match: 1 (looked"), "their own: %s", found["candidates | search: finance"])
	assert.NotContains(t, found["candidates | search: finance"], "Director")
	assert.NotContains(t, found["candidates | search: finance"], "pay")
	assert.True(t, strings.HasPrefix(found["candidates | skill: python"], "No candidate in HyPlug matches that"), found["candidates | skill: python"])
}
