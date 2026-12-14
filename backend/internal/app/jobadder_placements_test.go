package app_test

// hp jobadder-import's second part (1.196.0): JobAdder's companies and
// contacts (found by the duplicate rules' exact keys, else made), jobs,
// placements with their fees and invoices, from a made-up export. Imported
// once (a second run changes nothing), fees behind the fee permission,
// nothing fired, a dry run's totals per year, and reports and a client's
// all-time billing counting them.

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// jobAdderAccount is syntheticJobAdder with made-up companies, contacts,
// jobs, placements and invoices, as JobAdder writes them.
func jobAdderAccount() *jobaddertest.Export {
	e := syntheticJobAdder()
	e.Detail("companies", "/companies/{companyId}", "/companies/501", "501",
		`{"companyId":501,"name":"Contoh Foods Sdn Bhd","primaryAddress":{"url":"contohfoods.example","phone":"03-5555 0101"},"createdAt":"2018-04-01T00:00:00Z"}`)
	e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"502", "503"}, []string{
		`{"companyId":502,"name":"SINAR LOGISTIK","website":"https://sinar-logistik.example"}`,
		`{"companyId":503,"name":"Tiga Bintang Trading","website":"tigabintang.example","fee":{"percent":20}}`})
	e.Detail("contacts", "/contacts/{contactId}", "/contacts/601", "601",
		`{"contactId":601,"firstName":"Mei","lastName":"Tan","email":"Mei.Tan@contohfoods.example","position":"HR Director","company":{"companyId":501,"name":"Contoh Foods Sdn Bhd"}}`)
	e.List("contacts", "/companies/{companyId}/contacts", "/companies/503/contacts", []string{"602"}, []string{
		`{"contactId":602,"firstName":"Hafiz","lastName":"Osman","email":"hafiz@tigabintang.example","mobile":"+60 13-000 0602","company":{"companyId":503}}`})
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"603"}, []string{`{"contactId":603,"firstName":"Lee","lastName":"Wong"}`})
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/701", "701",
		`{"jobId":701,"jobTitle":"Finance Manager","company":{"companyId":501,"name":"Contoh Foods Sdn Bhd"},"contact":{"contactId":601},`+
			`"status":{"statusId":3,"name":"Closed - Filled","active":false},"location":{"name":"Kuala Lumpur"},`+
			`"salary":{"ratePer":"Year","rateLow":96000,"currency":"MYR"},"createdAt":"2022-03-01T02:00:00Z"}`)
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"702", "703"}, []string{
		`{"jobId":702,"jobTitle":"Warehouse Supervisor","company":{"companyId":503},"contact":{"contactId":602},"status":{"name":"Open","active":true},"createdAt":"2023-06-01T00:00:00Z"}`,
		`{"jobId":703,"jobTitle":"Driver","company":{"companyId":999},"status":{"name":"Open","active":true},"createdAt":"2023-07-01T00:00:00Z"}`})
	e.List("jobs", "/companies/{companyId}/jobs", "/companies/504/jobs", []string{"704"}, []string{
		`{"jobId":704,"title":"Sales Executive","company":{"companyId":504,"name":"Delima Resources"},"status":{"name":"On Hold","active":true},"createdAt":"2021-09-09T00:00:00Z"}`})
	e.Detail("placements", "/placements/{placementId}", "/placements/801", "801",
		`{"placementId":801,"job":{"jobId":701,"jobTitle":"Finance Manager","company":{"companyId":501,"name":"Contoh Foods Sdn Bhd"}},`+
			`"candidate":{"candidateId":7,"firstName":"Aina","lastName":"Rahman"},"status":{"name":"Approved"},"type":"Permanent","startDate":"2022-05-02",`+
			`"salary":{"ratePer":"Year","rate":120000,"currency":"MYR"},"fee":{"amount":18765.43,"percent":15.64,"currency":"MYR"},"guaranteeDays":90,`+
			`"createdAt":"2022-04-20T00:00:00Z"}`)
	e.List("placements", "/placements", "/placements?Limit=100&Offset=0", []string{"802", "804", "805"}, []string{
		`{"placementId":802,"job":{"jobId":702},"candidate":{"candidateId":1234,"firstName":"Rizal","lastName":"Hamid"},"status":{"name":"Approved"},` +
			`"type":"Contract","startDate":"2023-08-01","fee":{"amount":5000,"percent":15,"currency":"MYR"},"createdAt":"2023-07-25T00:00:00Z"}`,
		`{"placementId":804,"job":{"jobId":703},"candidate":{"candidateId":1236},"startDate":"2023-10-01"}`,
		`{"placementId":805,"job":{"jobId":701},"candidate":{"candidateId":7}}`})
	e.List("placements", "/jobs/{jobId}/placements", "/jobs/702/placements", []string{"803"}, []string{
		`{"placementId":803,"job":{"jobId":702},"candidate":{"candidateId":1235,"firstName":"Siti","lastName":"Aminah"},"status":{"name":"Cancelled"},` +
			`"startDate":"2023-09-01","fee":{"amount":4000,"currency":"MYR"}}`})
	e.Invoices("701", `{"invoiceId":1,"invoiceNumber":"INV-1001","invoiceDate":"2022-05-16","amount":18765.43,"currency":"MYR","status":{"name":"Paid"}}`)
	e.Invoice("701", "2", `{"invoiceId":2,"invoiceNumber":"INV-1002","invoiceDate":"2023-01-10","amount":"1234.50","currency":"MYR","status":"Sent"}`)
	e.Invoices("999", `{"invoiceId":3,"invoiceNumber":"INV-1003","invoiceDate":"2023-02-01","amount":700,"currency":"MYR"}`)
	return e
}

// clientsHere are the company's own records the import should find: a
// company by its website, one by its name, and a contact by their email.
type clientsHere struct{ contoh, sinar, mei string }

func (a *testApp) clientsHere(token string) clientsHere {
	a.t.Helper()
	contoh := a.createCompany(token, map[string]any{"name": "Contoh Foods Berhad", "website": "https://contohfoods.example"})
	sinar := a.createCompany(token, map[string]any{"name": "Sinar Logistik"})
	mei := a.createContact(token, map[string]any{"companyId": contoh.Id, "firstName": "Mei", "lastName": "Tan", "email": "mei.tan@contohfoods.example"})
	return clientsHere{contoh: contoh.Id, sinar: sinar.Id, mei: mei.Id}
}

// recordTarget is the HyPlug record a JobAdder one became.
func recordTarget(t *testing.T, tenantID, entity, jobadderID string) string {
	return adminText(t, `SELECT coalesce(target_id, '') FROM jobadder_record WHERE tenant_id = $1 AND entity = $2 AND jobadder_id = $3`,
		tenantID, entity, jobadderID)
}

func (a *testApp) placementsOf(token string) map[string]api.Placement {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/placements", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var l api.PlacementList
	res.JSON(&l)
	out := map[string]api.Placement{}
	for _, p := range l.Items {
		out[p.Id] = p
	}
	return out
}

// years is a run's tally per year as text (the command prints the same).
func years(c jobadder.ImportCounts) map[int]string {
	out := map[int]string{}
	for y, t := range c.Years {
		var fees, invoiced []string
		for cur, v := range t.Fees {
			fees = append(fees, cur+" "+v.FloatString(2))
		}
		for cur, v := range t.Invoiced {
			invoiced = append(invoiced, cur+" "+v.FloatString(2))
		}
		sort.Strings(fees)
		sort.Strings(invoiced)
		out[y] = fmt.Sprintf("jobs %d, placements %d, invoices %d, fees %s, invoiced %s", t.Jobs, t.Placements, t.Invoices,
			strings.Join(fees, "+"), strings.Join(invoiced, "+"))
	}
	return out
}

func TestJobAdderImportBringsClientsJobsPlacementsAndInvoicesOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	here := a.clientsHere(recruiter)

	c, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.Equal(t, [3]int{2, 2, 0}, [3]int{c.Companies.Added, c.Companies.Matched, c.Companies.Unchanged}, "Tiga Bintang and Delima made; Contoh and Sinar found")
	assert.Equal(t, [3]int{1, 1, 1}, [3]int{c.Contacts.Added, c.Contacts.Matched, c.Contacts.NoCompany})
	assert.Equal(t, [3]int{3, 0, 1}, [3]int{c.Jobs.Added, c.Jobs.Updated, c.Jobs.NoCompany})
	assert.Equal(t, [4]int{3, 1, 1, 1}, [4]int{c.Placements.Added, c.Placements.NoJob, c.Placements.NoStartDate, c.Placements.FeesUnread})
	assert.Equal(t, [2]int{3, 1}, [2]int{c.Invoices.Added, c.Invoices.NoJob})

	// Found by the duplicate rules' exact keys, and left as they were.
	assert.Equal(t, here.contoh, recordTarget(t, tenant.ID, "companies", "501"), "by its website's address")
	assert.Equal(t, here.sinar, recordTarget(t, tenant.ID, "companies", "502"), "by its name, in any case")
	assert.Equal(t, here.mei, recordTarget(t, tenant.ID, "contacts", "601"), "by her email, in any case")
	var contoh api.Company
	a.request(http.MethodGet, "/v1/companies/"+here.contoh, recruiter, nil).JSON(&contoh)
	assert.Equal(t, "Contoh Foods Berhad", contoh.Name)
	assert.True(t, !contoh.ImportedFrom.IsSpecified() || contoh.ImportedFrom.IsNull(), "a company found is not marked")
	var tiga api.Company
	a.request(http.MethodGet, "/v1/companies/"+recordTarget(t, tenant.ID, "companies", "503"), recruiter, nil).JSON(&tiga)
	assert.Equal(t, "Tiga Bintang Trading", tiga.Name)
	assert.Equal(t, "jobadder", string(tiga.ImportedFrom.MustGet()))
	assert.True(t, tiga.Website.IsNull() || !tiga.Website.IsSpecified(), "an address with no https:// is left in the archive")
	assert.Equal(t, "Delima Resources", adminText(t, `SELECT name FROM company WHERE id = $1`, recordTarget(t, tenant.ID, "companies", "504")),
		"a company JobAdder only named, made from the name")

	// Jobs keep JobAdder's status as written beside HyPlug's reading of it.
	var finance api.JobOrder
	a.request(http.MethodGet, "/v1/jobs/"+recordTarget(t, tenant.ID, "jobs", "701"), recruiter, nil).JSON(&finance)
	assert.Equal(t, api.JobStatus("filled"), finance.Status)
	assert.Equal(t, "Closed - Filled", finance.SourceStatus.MustGet())
	assert.Equal(t, here.contoh, finance.CompanyId)
	assert.Equal(t, here.mei, finance.ContactId.MustGet())
	assert.Equal(t, "on_hold", adminText(t, `SELECT status FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "704")), "On Hold: HyPlug's own")
	assert.Empty(t, recordTarget(t, tenant.ID, "jobs", "703"), "a job of no company stays in the archive")

	// Placements: on their job, about their archive person, with their fee.
	placed := a.placementsOf(recruiter)
	aina := placed[recordTarget(t, tenant.ID, "placements", "801")]
	require.Equal(t, "jobadder", string(aina.ImportedFrom.MustGet()))
	assert.Equal(t, "Aina Rahman", aina.CandidateName)
	assert.Equal(t, archivePerson(t, tenant.ID, "7"), aina.JobadderPersonId.MustGet())
	assert.True(t, aina.ApplicationId.IsNull())
	assert.Equal(t, "18765.43", aina.Money.MustGet().FeeAmount.MustGet())
	assert.Equal(t, "15.64", aina.Money.MustGet().FeePercent.MustGet())
	assert.Equal(t, 90, aina.GuaranteeDays)
	assert.Equal(t, "2022-07-31", aina.GuaranteeEndsOn.String(), "the guarantee as JobAdder gave it")
	assert.Equal(t, "Approved", aina.SourceStatus.MustGet())
	rizal := placed[recordTarget(t, tenant.ID, "placements", "802")]
	assert.Equal(t, "Rizal Hamid", rizal.CandidateName, "the name JobAdder gave: no profile in the archive")
	assert.Equal(t, api.PlacementJobType("contract"), rizal.JobType)
	assert.Equal(t, "5000.00", rizal.Money.MustGet().FeeAmount.MustGet())
	assert.True(t, rizal.Money.MustGet().FeePercent.IsNull(), "a percentage with no salary is not kept: never worked out")
	assert.Equal(t, api.PlacementStatus("cancelled"), placed[recordTarget(t, tenant.ID, "placements", "803")].Status)
	assert.Equal(t, "INV-1002", adminText(t, `SELECT invoice_number FROM jobadder_invoice WHERE tenant_id = $1 AND jobadder_id = '701/2'`, tenant.ID))

	// Again, the same export: nothing changes.
	before := tables(t, tenant.ID)
	again, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.Equal(t, before, tables(t, tenant.ID))
	assert.Zero(t, again.Companies.Added+again.Contacts.Added+again.Jobs.Added+again.Jobs.Updated+again.Placements.Added+again.Placements.Updated+
		again.Invoices.Added+again.Invoices.Updated)
	assert.Equal(t, 3, again.Companies.Unchanged, "those JobAdder gave a record of")
	assert.Equal(t, 3, again.Jobs.Unchanged)
	assert.Equal(t, 3, again.Placements.Unchanged)
	assert.Equal(t, 3, again.Invoices.Unchanged)
}

// tables counts the company's rows the import writes.
func tables(t *testing.T, tenantID string) map[string]int {
	t.Helper()
	out := map[string]int{}
	for _, table := range []string{"company", "contact", "job_order", "placement", "placement_money", "jobadder_record", "jobadder_record_pay", "jobadder_invoice"} {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), "SELECT count(*) FROM "+table+" WHERE tenant_id = $1", tenantID).Scan(&n))
		out[table] = n
	}
	return out
}

func TestJobAdderJobChangedInHyPlugIsLeftAsItIsByALaterRun(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	job := recordTarget(t, tenant.ID, "jobs", "702")
	var j api.JobOrder
	a.request(http.MethodGet, "/v1/jobs/"+job, recruiter, nil).JSON(&j)
	res := a.request(http.MethodPatch, "/v1/jobs/"+job, recruiter, map[string]any{"version": j.Version, "title": "Warehouse Lead"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	newer := jobAdderAccount()
	newer.Detail("jobs", "/jobs/{jobId}", "/jobs/702", "702",
		`{"jobId":702,"jobTitle":"Warehouse Supervisor (night)","company":{"companyId":503},"status":{"name":"Closed","active":false},"createdAt":"2023-06-01T00:00:00Z"}`)
	newer.Detail("jobs", "/jobs/{jobId}", "/jobs/704", "704",
		`{"jobId":704,"title":"Senior Sales Executive","company":{"companyId":504,"name":"Delima Resources"},"status":{"name":"Closed"},"createdAt":"2021-09-09T00:00:00Z"}`)
	c, err := a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, 1, c.Jobs.Kept)
	assert.Equal(t, 1, c.Jobs.Updated)
	assert.Equal(t, "Warehouse Lead", adminText(t, `SELECT title FROM job_order WHERE id = $1`, job), "a recruiter's change is kept")
	assert.Equal(t, "Senior Sales Executive|closed|Closed",
		adminText(t, `SELECT title || '|' || status || '|' || source_status FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "704")))
}

func TestJobAdderFeesNeedTheFeePermission(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	viewer := tenant.Users[api.RoleViewer].Token

	res := a.request(http.MethodGet, "/v1/placements", viewer, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var l api.PlacementList
	res.JSON(&l)
	require.NotEmpty(t, l.Items, "the placements are there")
	for _, p := range l.Items {
		assert.True(t, p.Money.IsNull() || !p.Money.IsSpecified())
		assert.Contains(t, p.RestrictedFields, api.PlacementRestrictedField("money"))
	}
	assertNoAmount(t, string(res.Body), "18765", "no fee in the page")
	billing := a.request(http.MethodGet, "/v1/companies/"+recordTarget(t, tenant.ID, "companies", "503")+"/billing", viewer, nil)
	assert.Equal(t, http.StatusForbidden, billing.Status)

	// The database refuses it too: the fees, the archive's pay fields and
	// the invoices, to a transaction without the permission.
	counts := map[string]int{}
	require.NoError(t, pgx.BeginFunc(context.Background(), a.deps.Pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(context.Background(), `SELECT set_config('app.tenant_id', $1, true),
			set_config('app.permissions', 'placements:read,candidates:read,candidates.compensation:read', true)`, tenant.ID); err != nil {
			return err
		}
		for _, table := range []string{"placement", "placement_money", "jobadder_record_pay", "jobadder_invoice"} {
			var n int
			if err := tx.QueryRow(context.Background(), "SELECT count(*) FROM "+table).Scan(&n); err != nil {
				return err
			}
			counts[table] = n
		}
		return nil
	}))
	assert.Equal(t, map[string]int{"placement": 3, "placement_money": 0, "jobadder_record_pay": 0, "jobadder_invoice": 0}, counts)
	assert.Positive(t, tables(t, tenant.ID)["jobadder_record_pay"], "the job's and placements' pay fields are kept apart")
	assertNoAmount(t, adminText(t, `SELECT string_agg(record, ' ') FROM jobadder_record WHERE tenant_id = $1`, tenant.ID), "18765",
		"the records as kept hold no fee")
}
