package app_test

// What narrows the lists besides their own columns (1.288.0): on a job now,
// a company with open jobs or hiring elsewhere, and quiet for a while; and
// how many each view of a list finds.

import (
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

type fields = map[string]any

// people are the first names a search finds.
func (d listFacts) people(token string, search fields) []string {
	d.t.Helper()
	res := d.request(http.MethodPost, "/v1/candidates/search", token, search)
	require.Equal(d.t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.CandidateSearchPage
	res.JSON(&page)
	out := []string{}
	for _, h := range page.Items {
		out = append(out, strings.Fields(h.Candidate.FullName)[0])
	}
	return out
}

// named are the names the list of contacts or companies shows with a filter,
// and checks that its export holds the same.
func (d listFacts) named(kind, query string) []string {
	d.t.Helper()
	res := d.request(http.MethodGet, "/v1/"+kind+"?"+query, d.token, nil)
	require.Equal(d.t, http.StatusOK, res.Status, "%s", res.Body)
	var page struct {
		Items []struct{ Name, FullName string }
	}
	res.JSON(&page)
	out := []string{}
	for _, it := range page.Items {
		out = append(out, it.Name+it.FullName)
	}
	file := d.request(http.MethodGet, "/v1/"+kind+"/export?format=csv&"+query, d.tenant.Users[api.RoleOwner].Token, nil) // recruiters may not export these
	require.Equal(d.t, http.StatusOK, file.Status, "%s", file.Body)
	assert.Equal(d.t, len(out), strings.Count(strings.TrimSpace(string(file.Body)), "\n"), "the export holds the same: %s", file.Body)
	return out
}

// counts are how many each filter finds: -1 for one not counted.
func (d listFacts) counts(token, kind string, filters ...fields) []int {
	d.t.Helper()
	key := "filters"
	if kind == "candidates" {
		key = "searches"
	}
	res := d.request(http.MethodPost, "/v1/"+kind+"/counts", token, fields{key: filters})
	require.Equal(d.t, http.StatusOK, res.Status, "%s", res.Body)
	var got struct{ Counts []*int }
	res.JSON(&got)
	out := make([]int, len(got.Counts))
	for i, n := range got.Counts {
		out[i] = -1
		if n != nil {
			out[i] = *n
		}
	}
	return out
}

func TestCandidatesOnAJobNowAndThoseNobodySpokeTo(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	person := func(name string) string {
		return d.createCandidate(d.token, fields{"firstName": name, "email": strings.ToLower(name) + "@example.com"}).Id
	}
	company := d.createCompany(d.token, fields{"name": "Maju Foods Bhd"})
	job := func(title string) string {
		return d.createJob(d.token, fields{"companyId": company.Id, "title": title}).Id
	}
	open, held, filled := job("Buyer"), job("Clerk"), job("Cook")
	dana, arif, mei, siti, bea := person("Dana"), person("Arif"), person("Mei"), person("Siti"), person("Bea")
	d.addToJob(d.token, open, dana)
	d.addToJob(d.token, held, arif)
	d.addToJob(d.token, filled, mei) // their job is over
	turned := d.addToJob(d.token, open, siti)
	require.Equal(t, http.StatusOK, d.move(d.token, turned, fields{"version": turned.Version, "stage": "rejected", "reason": "not_qualified"}).Status)
	d.exec(`UPDATE job_order SET status = 'on_hold' WHERE id = $1`, held)
	d.exec(`UPDATE job_order SET status = 'filled' WHERE id = $1`, filled)
	assert.Equal(t, []string{"Arif", "Dana"}, d.people(d.token, fields{"onJob": true}))
	assert.Equal(t, []string{"Dana", "Arif"}, d.people(d.token, fields{"onJob": true, "sort": "name_desc"}), "in any order")

	d.noted("candidate", dana, "call", "10 days")
	d.noted("candidate", arif, "screening", "100 days")
	d.noted("candidate", mei, "reference", "10 days") // with someone else
	d.emailed("candidate_id", siti, "siti@example.com", "sent", "", "20 days")
	d.emailed("candidate_id", bea, "bea@example.com", "sent", "bea@example.com", "20 days") // it came back
	assert.Equal(t, []string{"Bea", "Mei", "Arif"}, d.people(d.token, fields{"quietDays": 90}), "never in touch counts as quiet")
	assert.Equal(t, []string{"Bea", "Mei"}, d.people(d.token, fields{"quietDays": 200}))
	assert.Equal(t, []string{"Arif"}, d.people(d.token, fields{"quietDays": 90, "onJob": true}))

	// In a folder: those of it.
	res := d.request(http.MethodPost, "/v1/folders", d.token, fields{"kind": "candidate", "name": "Buyers"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var folder api.Folder
	res.JSON(&folder)
	res = d.request(http.MethodPost, "/v1/folders/"+folder.Id+"/items", d.token, fields{"itemIds": []string{dana, mei}})
	require.Less(t, res.Status, 300, "%s", res.Body)
	assert.Equal(t, []string{"Dana"}, d.people(d.token, fields{"onJob": true, "folderId": folder.Id}))

	assert.Equal(t, []int{5, 2, 3, 1, 1}, d.counts(d.token, "candidates", fields{}, fields{"onJob": true}, fields{"quietDays": 90},
		fields{"quietDays": 90, "onJob": true}, fields{"onJob": true, "folderId": folder.Id}))
	assert.Equal(t, []int{-1, -1, -1, -1, 5}, d.counts(d.token, "candidates", fields{"q": "Dana"}, fields{"boolean": "SAP"}, fields{"meaning": "buyer"},
		fields{"expectedSalaryMax": fields{"amount": "9000", "currency": "MYR"}}, fields{}), "searches that are not counted, beside one that is")
	assert.Equal(t, http.StatusBadRequest, d.request(http.MethodPost, "/v1/candidates/counts", d.token, fields{"searches": []fields{}}).Status)
}

func TestContactsAndCompaniesByTheirJobsAndQuiet(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	company := func(name string) string { return d.createCompany(d.token, fields{"name": name}).Id }
	contact := func(name, companyID string) string {
		return d.createContact(d.token, fields{"firstName": name, "companyId": companyID, "email": strings.ToLower(name) + "@example.com"}).Id
	}
	maju, contoh, blue := company("Maju Foods"), company("Contoh Berhad"), company("Bluewater Logistics")
	hana, joanne, leo := contact("Hana", maju), contact("Joanne", contoh), contact("Leo", blue)
	d.createJob(d.token, fields{"companyId": maju, "title": "Buyer"})
	over := d.createJob(d.token, fields{"companyId": contoh, "title": "Clerk"})
	d.exec(`UPDATE job_order SET status = 'closed' WHERE id = $1`, over.Id)
	for _, ad := range []struct{ company, id, status string }{{"Maju Foods Sdn Bhd", "", "new"}, {"Contoh Berhad", "", "new"}, {"Their recruiter", blue, "ignored"}} {
		d.exec(`INSERT INTO job_lead (tenant_id, company_name, company_id, title, status, created_by) VALUES ($1, $2, nullif($3, ''), 'Cook', $4, 'test')`,
			d.tenant.ID, ad.company, ad.id, ad.status)
	}
	assert.Equal(t, []string{"Hana"}, d.named("contacts", "withOpenJobs=true"))
	assert.Equal(t, []string{"Contoh Berhad"}, d.named("companies", "hiringElsewhere=true"), "Maju Foods hires with you too, Bluewater's ad was set aside")

	d.noted("contact", hana, "bd_call", "70 days")
	d.noted("contact", joanne, "whatsapp", "30 days")
	d.emailed("contact_id", leo, "leo@example.com", "sent", "", "2 days")
	d.noted("company", maju, "client_meeting", "3 days")
	assert.Equal(t, []string{"Hana"}, d.named("contacts", "quietDays=60"))
	assert.Empty(t, d.named("companies", "quietDays=60"), "a company's contacts count")
	assert.Equal(t, []string{"Contoh Berhad"}, d.named("companies", "quietDays=20"))
	assert.Equal(t, []string{"Hana"}, d.named("contacts", "quietDays=60&withOpenJobs=true&q=hana"))

	assert.Equal(t, []int{3, 1, 1, 0, 0}, d.counts(d.token, "contacts", fields{}, fields{"withOpenJobs": true}, fields{"quietDays": 60},
		fields{"status": "left"}, fields{"owners": []string{"none"}}))
	assert.Equal(t, []int{3, 1, 1, 0, 3}, d.counts(d.token, "companies", fields{}, fields{"hiringElsewhere": true}, fields{"quietDays": 20},
		fields{"category": "vip"}, fields{"owners": []string{"me"}}))
}

// Who may not read what a filter looks through is refused it, and told so;
// their views are not counted, the others are. Nobody is told of another
// agency's.
func TestAFilterIsForThoseWhoMaySeeWhatItLooksThrough(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	company := d.createCompany(d.token, fields{"name": "Maju Foods"})
	d.createContact(d.token, fields{"firstName": "Hana", "companyId": company.Id})
	d.addToJob(d.token, d.createJob(d.token, fields{"companyId": company.Id, "title": "Buyer"}).Id, d.createCandidate(d.token, fields{"firstName": "Dana"}).Id)
	d.setRole(d.tenant.Users[api.RoleOwner].Token, "recruiter", fields{"version": 0, "candidateScope": "all", "jobCandidates": true,
		"permissions": append(without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesRead, api.PermissionPipelineRead, api.PermissionLeadsRead), api.PermissionCompaniesExport)}, http.StatusOK)

	refused := func(res *response, field string) {
		t.Helper()
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Contains(t, string(res.Body), field)
	}
	refused(d.request(http.MethodPost, "/v1/candidates/search", d.token, fields{"onJob": true}), "onJob")
	refused(d.request(http.MethodPost, "/v1/candidates/search", d.token, fields{"quietDays": 90}), "quietDays")
	refused(d.request(http.MethodGet, "/v1/contacts?quietDays=60", d.token, nil), "quietDays")
	refused(d.request(http.MethodGet, "/v1/companies?"+url.Values{"hiringElsewhere": {"true"}}.Encode(), d.token, nil), "hiringElsewhere")
	refused(d.request(http.MethodGet, "/v1/companies/export?format=csv&quietDays=60", d.token, nil), "quietDays")
	gone := "fld_00000000000000000000000000"
	assert.Equal(t, []int{1, -1, -1, -1}, d.counts(d.token, "candidates", fields{}, fields{"onJob": true}, fields{"quietDays": 90}, fields{"folderId": gone}))
	assert.Equal(t, []int{1, 1, -1, -1}, d.counts(d.token, "contacts", fields{}, fields{"withOpenJobs": true}, fields{"quietDays": 60}, fields{"folder": gone}))
	assert.Equal(t, []int{1, -1, -1}, d.counts(d.token, "companies", fields{}, fields{"hiringElsewhere": true}, fields{"quietDays": 60}))

	stranger := newListFacts(t)
	assert.Equal(t, []int{0, 0, 0}, stranger.counts(stranger.token, "candidates", fields{}, fields{"onJob": true}, fields{"quietDays": 90}))
	assert.Equal(t, []int{0, 0, 0}, stranger.counts(stranger.token, "companies", fields{}, fields{"hiringElsewhere": true}, fields{"quietDays": 60}))
}
