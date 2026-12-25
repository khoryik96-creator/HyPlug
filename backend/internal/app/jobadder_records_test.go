package app_test

// JobAdder's companies, contacts, jobs and invoices as HyPlug holds them
// (1.196.0): a value HyPlug cannot keep exactly as written stays in the
// archive and never stops the run, a job's contact works at the job's
// company, a job merged in HyPlug since is left as it is by a later run, an
// invoice goes on its job once that job is made, and a job's day and year
// are the agency's. Made-up data only.

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestJobAdderValuesHyPlugCannotHoldStayInTheArchiveWithoutStoppingTheRun(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	e := jobAdderAccount()
	e.Detail("companies", "/companies/{companyId}", "/companies/505", "505", `{"companyId":505,"name":"Kilat Express","website":"HTTPS://Kilat.example"}`)
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/705", "705",
		`{"jobId":705,"jobTitle":"Courier","company":{"companyId":505},"status":{"name":"Open"},"createdAt":"2023-01-05T00:00:00Z"}`)
	e.Detail("placements", "/placements/{placementId}", "/placements/806", "806",
		`{"placementId":806,"job":{"jobId":705},"candidate":{"candidateId":1240,"firstName":"Ali","lastName":"Bakar"},"type":"Contract",`+
			`"startDate":"2023-03-01","endDate":"2023-02-01"}`)

	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err, "a website written HTTPS:// and an end before the start stop nothing")
	assert.Equal(t, "Kilat Express|https://kilat.example", adminText(t, `SELECT name || '|' || coalesce(website, 'none') FROM company WHERE id = $1`,
		recordTarget(t, tenant.ID, "companies", "505")), "the company is made, its website as HyPlug writes one")
	assert.Equal(t, "Ali Bakar|2023-03-01|none|contract", adminText(t,
		`SELECT candidate_name || '|' || start_date::text || '|' || coalesce(end_date::text, 'none') || '|' || job_type FROM placement WHERE id = $1`,
		recordTarget(t, tenant.ID, "placements", "806")), "the placement is made; its end before its start stays in the archive")
}

func TestJobAdderJobsContactWorksAtTheJobsCompany(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	holdings := a.createCompany(recruiter, map[string]any{"name": "Kilat Holdings"})
	nora := a.createContact(recruiter, map[string]any{"companyId": holdings.Id, "firstName": "Nora", "lastName": "Lim", "email": "nora@kilat.example"})
	e := jobAdderAccount()
	e.Detail("companies", "/companies/{companyId}", "/companies/505", "505", `{"companyId":505,"name":"Kilat Express"}`)
	e.Detail("contacts", "/contacts/{contactId}", "/contacts/606", "606",
		`{"contactId":606,"firstName":"Nora","lastName":"Lim","email":"Nora@Kilat.example","company":{"companyId":505}}`)
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/705", "705",
		`{"jobId":705,"jobTitle":"Courier","company":{"companyId":505},"contact":{"contactId":606},"status":{"name":"Open"}}`)

	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	require.Equal(t, nora.Id, recordTarget(t, tenant.ID, "contacts", "606"), "found by her email, at the company she works at here")
	job := recordTarget(t, tenant.ID, "jobs", "705")
	var j api.JobOrder
	res := a.request(http.MethodGet, "/v1/jobs/"+job, recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&j)
	assert.Equal(t, recordTarget(t, tenant.ID, "companies", "505"), j.CompanyId)
	assert.True(t, j.ContactId.IsNull() || !j.ContactId.IsSpecified(), "not someone at another company")

	res = a.request(http.MethodPatch, "/v1/jobs/"+job, recruiter, map[string]any{"version": j.Version, "title": "Courier (east)"})
	assert.Equal(t, http.StatusOK, res.Status, "the job can be changed here: %s", res.Body)
}

func TestJobAdderJobWhoseContactWasMergedIsLeftAsItIs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	tiga, hafiz, job := recordTarget(t, tenant.ID, "companies", "503"), recordTarget(t, tenant.ID, "contacts", "602"), recordTarget(t, tenant.ID, "jobs", "702")
	keep := a.createContact(admin, map[string]any{"companyId": tiga, "firstName": "Hafiz", "lastName": "bin Osman", "email": "h.osman@tigabintang.example"})
	res := a.request(http.MethodPost, "/v1/contacts/"+keep.Id+"/merge", admin, map[string]any{"duplicateId": hafiz, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Equal(t, keep.Id, adminText(t, `SELECT contact_id FROM job_order WHERE id = $1`, job), "the job's contact is the one kept")

	newer := jobAdderAccount()
	newer.Detail("jobs", "/jobs/{jobId}", "/jobs/702", "702", `{"jobId":702,"jobTitle":"Warehouse Supervisor (night)","company":{"companyId":503},`+
		`"contact":{"contactId":602},"status":{"name":"Closed","active":false},"createdAt":"2023-06-01T00:00:00Z"}`)
	c, err := a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, [2]int{1, 0}, [2]int{c.Jobs.Kept, c.Jobs.Updated}, "changed in HyPlug since (merged): left as it is")
	assert.Equal(t, "Warehouse Supervisor|open|"+keep.Id,
		adminText(t, `SELECT title || '|' || status || '|' || coalesce(contact_id, 'none') FROM job_order WHERE id = $1`, job))
}

func TestJobAdderInvoiceGoesOnItsJobOnceTheJobIsMade(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	invoice := `{"invoiceId":9,"invoiceNumber":"INV-1009","invoiceDate":"2023-11-01","amount":900,"currency":"MYR"}`
	first := jobAdderAccount()
	first.Invoices("703", invoice)
	c, err := a.importJobAdder(tenant.ID, first, false)
	require.NoError(t, err)
	assert.Equal(t, 2, c.Invoices.NoJob, "job 703 has no company in HyPlug yet, nor has job 999")
	linked := func() string {
		return adminText(t, `SELECT coalesce(job_order_id, 'none') FROM jobadder_invoice WHERE tenant_id = $1 AND jobadder_id = '703/9'`, tenant.ID)
	}
	require.Equal(t, "none", linked())

	newer := jobAdderAccount() // the same invoice; job 703's company is in this export
	newer.Invoices("703", invoice)
	newer.Detail("companies", "/companies/{companyId}", "/companies/999", "999", `{"companyId":999,"name":"Kilat Express"}`)
	c, err = a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	job := recordTarget(t, tenant.ID, "jobs", "703")
	require.NotEmpty(t, job, "job 703 is made now")
	assert.Equal(t, job, linked(), "its invoice, unchanged, goes on it")
	assert.Equal(t, 1, c.Invoices.Updated)
}

func TestJobAdderJobsDayAndYearAreTheAgencys(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	made := time.Date(2021, 12, 31, 20, 0, 0, 0, time.UTC)
	require.Equal(t, 2022, made.In(a.deps.Config.TimeZone).Year(), "the agency is east of UTC: it was New Year's Day there")
	e := jobAdderAccount()
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/705", "705", `{"jobId":705,"jobTitle":"Year-end Auditor","company":{"companyId":501,"name":"Contoh Foods Sdn Bhd"},`+
		`"status":{"name":"Open"},"createdAt":"`+made.Format(time.RFC3339)+`"}`)

	dry, err := a.importJobAdder(tenant.ID, e, true)
	require.NoError(t, err)
	assert.Equal(t, "jobs 2, placements 1, invoices 1, fees MYR 18765.43, invoiced MYR 18765.43", years(dry)[2022],
		"counted in the year JobAdder's own reports count it")
	_, err = a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, "2022-01-01", adminText(t, `SELECT intake_date::text FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "705")))
}
