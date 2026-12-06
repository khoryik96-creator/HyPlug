package app_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) fieldSettings(token string) api.FieldSettings {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/settings/fields", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var s api.FieldSettings
	res.JSON(&s)
	return s
}

func optionKeys(s api.FieldSettings, name api.FieldListName) []string {
	var keys []string
	for _, l := range s.Lists {
		if l.Name == name {
			for _, o := range l.Options {
				keys = append(keys, o.Key)
			}
		}
	}
	return keys
}

func TestCompaniesChooseTheirSourcesAndMandatoryFields(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter, api.RoleViewer)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token

	s := a.fieldSettings(tenant.Users[api.RoleViewer].Token)
	assert.Equal(t, []string{"jobstreet", "linkedin", "referral", "careers_page", "direct", "other"}, optionKeys(s, api.FieldListNameCandidateSource))
	assert.Contains(t, optionKeys(s, api.FieldListNameIndustry), "Information Technology & Services")

	sources := map[string]any{"options": []any{
		map[string]any{"label": "Job fair"}, map[string]any{"key": "jobstreet", "label": "JobStreet"},
		map[string]any{"key": "linkedin", "label": "LinkedIn", "hidden": true}, map[string]any{"key": "referral", "label": "Referral"},
		map[string]any{"key": "careers_page", "label": "Careers page"}, map[string]any{"key": "direct", "label": "Direct"},
		map[string]any{"key": "other", "label": "Other"},
	}}
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", recruiter, sources).Status)
	res := a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", admin, sources)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.FieldList
	res.JSON(&list)
	assert.Equal(t, "job_fair", list.Options[0].Key)
	assert.Equal(t, "Job fair", list.Options[0].Label)
	assert.False(t, list.Options[0].Hidden)
	assert.False(t, list.Options[0].BuiltIn)
	assert.True(t, list.Options[0].Hint.IsNull(), "sources carry no hint")

	t.Run("a candidate's source comes from the company's list", func(t *testing.T) {
		c := a.createCandidate(recruiter, map[string]any{"firstName": "Aina", "source": "job_fair"})
		assert.Equal(t, api.CandidateSource("job_fair"), c.Source.MustGet())
		assert.Equal(t, api.CandidateSource("linkedin"), a.createCandidate(recruiter, map[string]any{"firstName": "Bala", "source": "linkedin"}).Source.MustGet(), "hidden options stay valid")
		res := a.request(http.MethodPost, "/v1/candidates", recruiter, map[string]any{"firstName": "Chong", "source": "roadshow"})
		assert.Equal(t, []string{"source"}, fieldNames(t, res.Error()))
		other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
		res = a.request(http.MethodPost, "/v1/candidates", other, map[string]any{"firstName": "Dev", "source": "job_fair"})
		assert.Equal(t, []string{"source"}, fieldNames(t, res.Error()), "each company has its own list")
	})

	old := a.createCandidate(recruiter, map[string]any{"firstName": "Old", "phone": "+60 12-345 6789"})
	oldJob := a.createJob(recruiter, map[string]any{"companyId": a.createCompany(recruiter, map[string]any{"name": "Maju"}).Id, "title": "Clerk"})
	res = a.request(http.MethodPut, "/v1/settings/fields/mandatory", admin, map[string]any{"fields": []any{
		map[string]any{"form": "candidate", "field": "email", "mandatory": true},
		map[string]any{"form": "candidate", "field": "phone", "mandatory": true},
		map[string]any{"form": "job", "field": "location", "mandatory": true},
		map[string]any{"form": "job", "field": "country", "mandatory": true},
	}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	t.Run("mandatory fields are needed on new records and cannot be emptied", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/candidates", recruiter, map[string]any{"firstName": "Eng"})
		assert.ElementsMatch(t, []string{"email", "phone"}, fieldNames(t, res.Error()))
		a.createCandidate(recruiter, map[string]any{"firstName": "Eng", "email": "eng@example.com", "phone": "+60 12-222 3333"})

		res = a.request(http.MethodPatch, "/v1/candidates/"+old.Id, recruiter, map[string]any{"version": old.Version, "currentTitle": "Clerk"})
		assert.Equal(t, http.StatusOK, res.Status, "an older record without an email can still be edited: %s", res.Body)
		var updated api.Candidate
		res.JSON(&updated)
		res = a.request(http.MethodPatch, "/v1/candidates/"+old.Id, recruiter, map[string]any{"version": updated.Version, "phone": nil})
		assert.Equal(t, []string{"phone"}, fieldNames(t, res.Error()))

		company := a.createCompany(recruiter, map[string]any{"name": "Contoh"})
		res = a.request(http.MethodPost, "/v1/jobs", recruiter, map[string]any{"companyId": company.Id, "title": "Analyst"})
		assert.ElementsMatch(t, []string{"location", "country"}, fieldNames(t, res.Error()))
		res = a.request(http.MethodPatch, "/v1/jobs/"+oldJob.Id, recruiter, map[string]any{"version": oldJob.Version, "openings": 2})
		assert.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	})

	t.Run("the app's own required fields stay on", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/settings/fields/mandatory", admin, map[string]any{"fields": []any{
			map[string]any{"form": "candidate", "field": "firstName", "mandatory": false},
		}})
		assert.Equal(t, []string{"fields[0].mandatory"}, fieldNames(t, res.Error()))
	})
}

func TestContactsAndCompaniesHaveMandatoryFieldsToo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token

	always := map[string]bool{}
	for _, f := range a.fieldSettings(recruiter).Mandatory {
		if f.Form == "contact" || f.Form == "company" {
			always[string(f.Form)+"/"+f.Field] = f.AlwaysRequired
		}
	}
	assert.Equal(t, map[string]bool{
		"contact/companyId": true, "contact/firstName": true, "contact/lastName": false, "contact/title": false,
		"contact/email": false, "contact/mobile": false, "contact/phone": false, "contact/linkedinUrl": false, "contact/role": false,
		"company/name": true, "company/website": false, "company/linkedinUrl": false, "company/industry": false, "company/size": false,
		"company/phone": false, "company/address": false, "company/city": false, "company/country": false,
		"company/registrationNumber": false, "company/about": false,
	}, always, "the fields Settings offers on the contact and company forms")

	oldCompany := a.createCompany(recruiter, map[string]any{"name": "Lama Trading"})
	oldContact := a.createContact(recruiter, map[string]any{"companyId": oldCompany.Id, "firstName": "Lim"})
	res := a.request(http.MethodPut, "/v1/settings/fields/mandatory", admin, map[string]any{"fields": []any{
		map[string]any{"form": "contact", "field": "email", "mandatory": true},
		map[string]any{"form": "contact", "field": "mobile", "mandatory": true},
		map[string]any{"form": "company", "field": "website", "mandatory": true},
		map[string]any{"form": "company", "field": "city", "mandatory": true},
	}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	t.Run("a new contact needs them, an older one can be edited but not emptied", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/contacts", recruiter, map[string]any{"companyId": oldCompany.Id, "firstName": "Tan"})
		assert.ElementsMatch(t, []string{"email", "mobile"}, fieldNames(t, res.Error()))
		a.createContact(recruiter, map[string]any{"companyId": oldCompany.Id, "firstName": "Tan", "email": "tan@example.com", "mobile": "+60 12-345 6789"})

		res = a.request(http.MethodPatch, "/v1/contacts/"+oldContact.Id, recruiter, map[string]any{"version": oldContact.Version, "email": "lim@example.com"})
		require.Equal(t, http.StatusOK, res.Status, "an older contact without a mobile can still be edited: %s", res.Body)
		var updated api.Contact
		res.JSON(&updated)
		res = a.request(http.MethodPatch, "/v1/contacts/"+oldContact.Id, recruiter, map[string]any{"version": updated.Version, "email": nil})
		assert.Equal(t, []string{"email"}, fieldNames(t, res.Error()))
	})

	t.Run("a new company needs them, an older one can be edited but not emptied", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/companies", recruiter, map[string]any{"name": "Baru Logistics"})
		assert.ElementsMatch(t, []string{"website", "city"}, fieldNames(t, res.Error()))
		a.createCompany(recruiter, map[string]any{"name": "Baru Logistics", "website": "baru.example", "city": "Shah Alam"})

		res = a.request(http.MethodPatch, "/v1/companies/"+oldCompany.Id, recruiter, map[string]any{"version": oldCompany.Version, "city": "Klang"})
		require.Equal(t, http.StatusOK, res.Status, "an older company without a website can still be edited: %s", res.Body)
		var updated api.Company
		res.JSON(&updated)
		res = a.request(http.MethodPatch, "/v1/companies/"+oldCompany.Id, recruiter, map[string]any{"version": updated.Version, "city": nil})
		assert.Equal(t, []string{"city"}, fieldNames(t, res.Error()))
	})

	t.Run("the app's own required fields stay on", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/settings/fields/mandatory", admin, map[string]any{"fields": []any{
			map[string]any{"form": "contact", "field": "companyId", "mandatory": false},
			map[string]any{"form": "company", "field": "name", "mandatory": false},
		}})
		assert.Equal(t, []string{"fields[0].mandatory", "fields[1].mandatory"}, fieldNames(t, res.Error()))
	})
}

// A source or notice period candidates still have is kept when deleted in
// Settings (marked removed), binned candidates' too, so they still show its
// name; one nobody has goes.
func TestDeletedSourcesAndNoticePeriodsAreKeptForTheirCandidates(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	put := func(name string, options []map[string]any) api.FieldList {
		t.Helper()
		res := a.request(http.MethodPut, "/v1/settings/fields/lists/"+name, admin, map[string]any{"options": options})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var l api.FieldList
		res.JSON(&l)
		return l
	}
	removed := func(l api.FieldList) map[string]string {
		out := map[string]string{}
		for _, o := range l.Options {
			if o.Removed != nil && *o.Removed {
				out[o.Key] = o.Label
			}
		}
		return out
	}

	sources := []map[string]any{{"key": "jobstreet", "label": "JobStreet"}, {"key": "linkedin", "label": "LinkedIn"},
		{"key": "referral", "label": "Referral"}, {"key": "careers_page", "label": "Careers page"}, {"key": "direct", "label": "Direct"},
		{"key": "other", "label": "Other"}}
	put("candidate_source", append(slices.Clone(sources), map[string]any{"key": "job_fair_2026", "label": "Job fair 2026"},
		map[string]any{"key": "roadshow", "label": "Roadshow"}, map[string]any{"key": "unused", "label": "Unused"}))
	a.createCandidate(recruiter, map[string]any{"firstName": "Aina", "source": "job_fair_2026"})
	binned := a.createCandidate(recruiter, map[string]any{"firstName": "Bala", "source": "roadshow"})
	require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "candidate", "id": binned.Id}).Status)
	got := put("candidate_source", sources)
	assert.Equal(t, map[string]string{"job_fair_2026": "Job fair 2026", "roadshow": "Roadshow"}, removed(got),
		"kept for the candidates that have them, binned ones too")
	assert.NotContains(t, optionKeys(api.FieldSettings{Lists: []api.FieldList{got}}, api.FieldListNameCandidateSource), "unused", "nobody has it: gone")

	notices := []map[string]any{{"key": "0_day", "label": "Immediately"}, {"key": "1_week", "label": "1 week"}, {"key": "2_week", "label": "2 weeks"},
		{"key": "1_month", "label": "1 month"}, {"key": "2_month", "label": "2 months"}, {"key": "3_month", "label": "3 months"}}
	put("notice_period", append(slices.Clone(notices), map[string]any{"key": "6_week", "label": "6 weeks (negotiable)"},
		map[string]any{"key": "5_day", "label": "5 days"}))
	a.createCandidate(recruiter, map[string]any{"firstName": "Chong", "noticePeriod": map[string]any{"value": 6, "unit": "week"}})
	assert.Equal(t, map[string]string{"6_week": "6 weeks (negotiable)"}, removed(put("notice_period", notices)),
		"kept for the candidate who has it; 5 days goes")
}
