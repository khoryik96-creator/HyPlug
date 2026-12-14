package app_test

// JobAdder's companies and contacts that are ones in HyPlug's Bin: not
// used, none made beside them, and what hangs off them (a company's
// contacts, a job of that company or contact, the job's placements and
// invoices) only in the archive until they are restored, when a later run
// brings it in. The Bin's 30 days still delete them for good. Made-up data
// only.

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// counted is what a tenant holds of companies, contacts, jobs and placements.
func counted(t *testing.T, tenantID string) string {
	t.Helper()
	return adminText(t, `SELECT (SELECT count(*) FROM company WHERE tenant_id = $1) || ' companies, '
		|| (SELECT count(*) FROM contact WHERE tenant_id = $1) || ' contacts, '
		|| (SELECT count(*) FROM job_order WHERE tenant_id = $1) || ' jobs, '
		|| (SELECT count(*) FROM placement WHERE tenant_id = $1) || ' placements'`, tenantID)
}

func TestJobAdderRecordsOnACompanyOrContactInHyPlugsBinWaitForItsRestore(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	kilat := a.createCompany(admin, map[string]any{"name": "Kilat Express", "website": "https://kilat.example"})
	nora := a.createContact(admin, map[string]any{"companyId": kilat.Id, "firstName": "Nora", "lastName": "Lim", "email": "nora@kilat.example"})
	delima := a.createCompany(admin, map[string]any{"name": "Delima Resources"})
	zul := a.createContact(admin, map[string]any{"companyId": delima.Id, "firstName": "Zul", "lastName": "Hakim", "email": "zul@delima.example"})
	res := a.bin(admin, map[string]any{"kind": "company", "id": kilat.Id}) // Nora goes with it
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var kilatInBin api.BinEntry
	res.JSON(&kilatInBin)
	res = a.bin(admin, map[string]any{"kind": "contact", "id": zul.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	e := jobaddertest.New()
	e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"505", "507"}, []string{
		`{"companyId":505,"name":"KILAT EXPRESS","website":"kilat.example"}`, `{"companyId":507,"name":"Delima Resources"}`})
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"606", "607"}, []string{
		`{"contactId":606,"firstName":"Nora","lastName":"Lim","email":"nora@kilat.example","company":{"companyId":505}}`,
		`{"contactId":607,"firstName":"Zul","lastName":"Hakim","email":"Zul@delima.example","company":{"companyId":507}}`})
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"705", "707", "709"}, []string{
		`{"jobId":705,"jobTitle":"Courier","company":{"companyId":505},"contact":{"contactId":606},"status":{"name":"Open"}}`,
		`{"jobId":707,"jobTitle":"Sales Executive","company":{"companyId":507},"contact":{"contactId":607},"status":{"name":"Open"}}`,
		`{"jobId":709,"jobTitle":"Dispatcher","company":{"companyId":509,"name":"Kilat Express"},"status":{"name":"Open"}}`})
	e.Detail("placements", "/placements/{placementId}", "/placements/806", "806", `{"placementId":806,"job":{"jobId":705},`+
		`"candidate":{"candidateId":1240,"firstName":"Ali","lastName":"Bakar"},"startDate":"2023-03-01","fee":{"amount":3000,"currency":"MYR"}}`)
	e.Invoices("705", `{"invoiceId":5,"invoiceNumber":"INV-5","invoiceDate":"2023-03-15","amount":3000,"currency":"MYR"}`)

	c, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, [5]int{2, 2, 3, 1, 1}, [5]int{c.Companies.InBin, c.Contacts.InBin, c.Jobs.InBin, c.Placements.InBin, c.Invoices.InBin},
		"Kilat (in the Bin, also as only named in a job) with Nora, their jobs, a placement and invoice; Zul (in the Bin) and his job")
	assert.Equal(t, 1, c.Companies.Matched, "Delima, not in the Bin")
	for _, r := range [][2]string{{"companies", "505"}, {"companies", "509"}, {"contacts", "606"}, {"contacts", "607"}, {"jobs", "705"},
		{"jobs", "707"}, {"jobs", "709"}, {"placements", "806"}} {
		assert.Equal(t, "|in_bin", adminText(t, `SELECT coalesce(target_id, '') || '|' || coalesce(left_out, '') FROM jobadder_record
			WHERE tenant_id = $1 AND entity = $2 AND jobadder_id = $3`, tenant.ID, r[0], r[1]), "%v: in the archive only", r)
	}
	assert.Equal(t, "2 companies, 2 contacts, 0 jobs, 0 placements", counted(t, tenant.ID), "none used, none made beside them")
	invoiceJob := func() string {
		return adminText(t, `SELECT coalesce(job_order_id, 'none') FROM jobadder_invoice WHERE tenant_id = $1 AND jobadder_id = '705/5'`, tenant.ID)
	}
	assert.Equal(t, "none", invoiceJob(), "kept, on no job")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+kilatInBin.Id+"/restore", admin, nil).Status)
	c, err = a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, kilat.Id, recordTarget(t, tenant.ID, "companies", "505"), "restored: the company it is")
	assert.Equal(t, nora.Id, recordTarget(t, tenant.ID, "contacts", "606"))
	job := recordTarget(t, tenant.ID, "jobs", "705")
	require.NotEmpty(t, job, "the job is made now")
	assert.Equal(t, kilat.Id+"|"+nora.Id, adminText(t, `SELECT company_id || '|' || coalesce(contact_id, 'none') FROM job_order WHERE id = $1`, job))
	assert.Equal(t, job, adminText(t, `SELECT job_order_id FROM placement WHERE id = $1`, recordTarget(t, tenant.ID, "placements", "806")))
	assert.Equal(t, job, invoiceJob())
	assert.Equal(t, kilat.Id, adminText(t, `SELECT company_id FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "709")),
		"the job naming it is made on it too")
	assert.Equal(t, [2]int{1, 1}, [2]int{c.Contacts.InBin, c.Jobs.InBin}, "Zul is still in the Bin: his job waits")
	assert.Empty(t, recordTarget(t, tenant.ID, "jobs", "707"))
}

// sinarAndTiga is a JobAdder export of two companies with a job each, and
// later more on them: a contact each, a job and a placement.
func sinarAndTiga(later bool) *jobaddertest.Export {
	e := jobaddertest.New()
	e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"508", "510"}, []string{
		`{"companyId":508,"name":"Sinar Logistik"}`, `{"companyId":510,"name":"Tiga Bintang Trading"}`})
	jobs, items := []string{"708", "710"}, []string{
		`{"jobId":708,"jobTitle":"Driver","company":{"companyId":508},"status":{"name":"Open"}}`,
		`{"jobId":710,"jobTitle":"Storekeeper","company":{"companyId":510},"status":{"name":"Open"}}`}
	if later {
		e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"611", "612"}, []string{
			`{"contactId":611,"firstName":"Hafiz","lastName":"Osman","email":"hafiz@tigabintang.example","company":{"companyId":510}}`,
			`{"contactId":612,"firstName":"Mei","lastName":"Tan","email":"mei@sinar.example","company":{"companyId":508}}`})
		jobs, items = append(jobs, "711"), append(items, `{"jobId":711,"jobTitle":"Forklift Operator","company":{"companyId":510},"status":{"name":"Open"}}`)
		e.Detail("placements", "/placements/{placementId}", "/placements/810", "810", `{"placementId":810,"job":{"jobId":710},`+
			`"candidate":{"candidateId":1250,"firstName":"Rizal","lastName":"Hamid"},"startDate":"2024-02-01"}`)
	}
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", jobs, items)
	return e
}

func TestJobAdderLeavesACompanyInHyPlugsBinFreeToBeDeletedForGood(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	sinar := a.createCompany(admin, map[string]any{"name": "Sinar Logistik"})
	res := a.bin(admin, map[string]any{"kind": "company", "id": sinar.Id}) // in the Bin before the first run
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	_, err := a.importJobAdder(tenant.ID, sinarAndTiga(false), false)
	require.NoError(t, err)
	tiga := recordTarget(t, tenant.ID, "companies", "510")
	require.NotEmpty(t, tiga, "Tiga Bintang is made")
	assert.Empty(t, recordTarget(t, tenant.ID, "jobs", "708"), "Sinar's job waits for it")
	res = a.bin(admin, map[string]any{"kind": "company", "id": tiga}) // made by the first run, in the Bin since: its job goes with it
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	c, err := a.importJobAdder(tenant.ID, sinarAndTiga(true), false)
	require.NoError(t, err)
	assert.Equal(t, [4]int{1, 2, 2, 1}, [4]int{c.Companies.InBin, c.Contacts.InBin, c.Jobs.InBin, c.Placements.InBin},
		"Sinar; a contact at each; Sinar's job and Tiga Bintang's new one; the placement on Tiga Bintang's job in the Bin")
	assert.Equal(t, "2 companies, 0 contacts, 1 jobs, 0 placements", counted(t, tenant.ID), "nothing put on what is in the Bin")

	purgeNow(t, a, tenant.ID)
	assert.Equal(t, "0 companies, 0 contacts, 0 jobs, 0 placements", counted(t, tenant.ID), "both deleted for good after their 30 days")
}
