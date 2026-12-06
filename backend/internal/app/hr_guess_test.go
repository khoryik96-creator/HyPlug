package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Find HR guesses each person's work email for free (1.136.0), from how their
// colleagues' addresses at the company are spelled, before any Apollo credit.
func TestFindHRGuessesWorkEmailsFromColleagues(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	bank := a.createCompany(token, map[string]any{"name": "Maju Bank Berhad"})
	a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Siti", "lastName": "Hajar", "email": "siti.hajar@majubank.example"})
	a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Ravi", "lastName": "Kumar", "email": "ravi.kumar@majubank.example"})
	a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Kumar", "lastName": "Selvam", "email": "kumar.selvam@majubank.example",
		"linkedinUrl": "https://www.linkedin.com/in/kumar"})
	base := "/v1/companies/" + bank.Id + "/hr-scan"
	a.hrScan(http.MethodPut, base, token, map[string]any{"linkedinCompanyId": "123456", "linkedinCompanyName": "Maju Bank",
		"keywords": []string{"HR manager"}, "pages": 1}, http.StatusOK)
	scan := a.hrScan(http.MethodPost, base+"/pages", token, map[string]any{"query": 0, "page": 1, "hasNext": false, "people": []any{
		person("farah", "Farah Aziz, CHRP", "Head of Talent Acquisition"), person("aisyah", "Nur Aisyah binti Ahmad", "HR Manager"),
		person("kumar", "Kumar Selvam", "HR Director"), person("madonna", "Madonna", "Recruiter"),
	}}, http.StatusOK)
	guess := map[string]api.EmailGuess{}
	for _, p := range scan.People {
		if g, err := p.EmailGuess.Get(); err == nil {
			guess[p.Name] = g
		}
	}
	require.Contains(t, guess, "Farah Aziz, CHRP")
	assert.Equal(t, api.EmailGuess{Email: "farah.aziz@majubank.example", Pattern: "first.last", Matches: 3, Of: 3}, guess["Farah Aziz, CHRP"],
		"credentials aside, spelled as all three colleagues' are")
	assert.Equal(t, "nuraisyah.ahmad@majubank.example", guess["Nur Aisyah binti Ahmad"].Email, "binti: her father's name is the last")
	assert.NotContains(t, guess, "Kumar Selvam", "HyPlug has his work email here already")
	assert.NotContains(t, guess, "Madonna", "first.last needs a last name")

	// No pattern to go by at a company with fewer than two addresses.
	other := a.createCompany(token, map[string]any{"name": "Contoh Holdings"})
	a.createContact(token, map[string]any{"companyId": other.Id, "firstName": "Lim", "lastName": "Wei", "email": "lim.wei@contoh.example"})
	base = "/v1/companies/" + other.Id + "/hr-scan"
	a.hrScan(http.MethodPut, base, token, map[string]any{"linkedinCompanyId": "654321", "linkedinCompanyName": "Contoh",
		"keywords": []string{"HR manager"}, "pages": 1}, http.StatusOK)
	scan = a.hrScan(http.MethodPost, base+"/pages", token, map[string]any{"query": 0, "page": 1, "hasNext": false, "people": []any{
		person("tan", "Tan Mei Ling", "HR Manager")}}, http.StatusOK)
	require.Len(t, scan.People, 1)
	assert.True(t, scan.People[0].EmailGuess.IsNull())
}

// No guess is an address a contact has already: the person's own address that
// bounced (a guess would offer it again) or one another contact holds (it
// could not be saved, and the contact would be made without it).
func TestFindHRGuessesNoAddressAContactHolds(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	bank := a.createCompany(token, map[string]any{"name": "Maju Bank Berhad"})
	a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Siti", "lastName": "Hajar", "email": "siti.hajar@majubank.example"})
	a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Ravi", "lastName": "Kumar", "email": "ravi.kumar@majubank.example"})
	aminah := a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Aminah", "lastName": "Yusof",
		"email": "aminah.yusof@majubank.example", "linkedinUrl": "https://www.linkedin.com/in/aminah"})
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE contact SET email_check_status = 'invalid' WHERE id = $1`, aminah.Id)
	require.NoError(t, err)
	a.createContact(token, map[string]any{"companyId": bank.Id, "firstName": "Farah", "lastName": "Aziz", "email": "farah.aziz@majubank.example"})
	base := "/v1/companies/" + bank.Id + "/hr-scan"
	a.hrScan(http.MethodPut, base, token, map[string]any{"linkedinCompanyId": "123456", "linkedinCompanyName": "Maju Bank",
		"keywords": []string{"HR manager"}, "pages": 1}, http.StatusOK)
	scan := a.hrScan(http.MethodPost, base+"/pages", token, map[string]any{"query": 0, "page": 1, "hasNext": false, "people": []any{
		person("aminah", "Aminah Yusof", "HR Manager"), person("farah-aziz", "Farah Aziz", "Recruiter"), person("daniel", "Daniel Wong", "HR Executive"),
	}}, http.StatusOK)
	guess := map[string]string{}
	for _, p := range scan.People {
		if g, err := p.EmailGuess.Get(); err == nil {
			guess[p.Name] = g.Email
		}
	}
	assert.NotContains(t, guess, "Aminah Yusof", "her address bounced: no guess offers it again")
	assert.NotContains(t, guess, "Farah Aziz", "another contact has farah.aziz@ already")
	assert.Equal(t, "daniel.wong@majubank.example", guess["Daniel Wong"])
}
