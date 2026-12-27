package app_test

// What else JobAdder has of a company (1.271.0): the files it keeps of it
// and its category, LinkedIn page and place come along when it is made live,
// in what is empty in HyPlug only. Made-up data only.

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const pdf = "application/pdf"

// clientsWithFiles is twoClients with what else JobAdder has of them:
// Northwind a VIP with a signed agreement, a benefits brochure and a
// picture; Bluewater without a status, with signed terms.
func clientsWithFiles() *jobaddertest.Export {
	e := twoClients("https://northwind.example")
	e.Detail("companies", "/companies/{companyId}", "/companies/1001", "1001", `{"companyId":1001,"name":"Northwind Trading Sdn Bhd",
		"website":"https://northwind.example","status":{"statusId":3,"name":"VIP"},"social":{"linkedin":"https://my.linkedin.com/company/northwind-trading"},
		"industry":"Logistics","primaryAddress":{"street":["12 Jalan Satu"],"city":"Shah Alam","countryCode":"MY"}}`)
	e.CompanyFile("1001", "1", "Service agreement.pdf", pdf, []byte("%PDF-1.4 agreement"), `{"attachmentId":1,"type":"Other","fileName":"Service agreement.pdf"}`)
	e.CompanyFile("1001", "2", "Benefits 2024.pdf", pdf, []byte("%PDF-1.4 benefits"), `{"attachmentId":2,"type":"Other","fileName":"Benefits 2024.pdf"}`)
	e.CompanyFile("1001", "3", "site.bin", "", []byte{0, 1, 2, 3}, `{"attachmentId":3,"type":"Other","fileName":"site.bin"}`)
	e.CompanyFile("1002", "4", "scan.pdf", pdf, []byte("%PDF-1.4 terms"), `{"attachmentId":4,"type":"Terms","fileName":"scan.pdf"}`)
	return e
}

// documentsOf are a company's documents in HyPlug, "section name" each.
func documentsOf(t *testing.T, companyID string) string {
	return adminText(t, `SELECT coalesce(string_agg(section || ' ' || file_name, ', ' ORDER BY file_name), 'none') FROM company_document WHERE company_id = $1`, companyID)
}

func (a *testApp) company(token, id string) api.Company {
	a.t.Helper()
	r := a.request(http.MethodGet, "/v1/companies/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, r.Status, "%s", r.Body)
	var c api.Company
	r.JSON(&c)
	return c
}

func TestAJobAdderCompanyIsMadeLiveWithItsFilesAndCategory(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	held, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, 4, held.CompanyFiles.Added)

	// The Waiting list says so before it is.
	l, _ := a.waiting(admin, url.Values{"entity": {"companies"}})
	said := map[string]string{}
	for _, i := range l.Items {
		said[i.Name] = i.Category.MustGet()
	}
	assert.Equal(t, map[string]string{"Northwind Trading Sdn Bhd": "vip_client", "Bluewater Logistics": "signed_client"}, said)
	r := a.opened(admin, waitingID(t, tenant.ID, "companies", "1001"))
	assert.Equal(t, 3, r.Item.Files)
	assert.ElementsMatch(t, []api.JobadderCompanyFile{{Name: "Service agreement.pdf", Section: "terms", SizeBytes: 18},
		{Name: "Benefits 2024.pdf", Section: "benefits", SizeBytes: 17}, {Name: "site.bin", Section: "other", SizeBytes: 4}}, r.Files)

	dry := a.releaseJobAdder(tenant.ID, true)
	did := a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, dry.Counts.Detailed, did.Counts.Detailed, "a dry run counts what the run does")
	assert.Equal(t, [4]int{2, 2, 4, 0}, [4]int{did.Counts.Detailed.Filled, did.Counts.Detailed.Categories, did.Counts.Detailed.Files, did.Counts.Detailed.FilesNotPlaced})

	id := recordTarget(t, tenant.ID, "companies", "1001")
	assert.Equal(t, "benefits Benefits 2024.pdf, terms Service agreement.pdf, other site.bin", documentsOf(t, id))
	assert.Equal(t, "terms scan.pdf", documentsOf(t, recordTarget(t, tenant.ID, "companies", "1002")))
	c := a.company(admin, id)
	assert.Equal(t, []string{"vip_client", "https://www.linkedin.com/company/northwind-trading", "12 Jalan Satu", "Shah Alam", "MY", "https://northwind.example"},
		[]string{c.Category.MustGet(), c.LinkedinUrl.MustGet(), c.Address.MustGet(), c.City.MustGet(), c.Country.MustGet(), c.Website.MustGet()})
	assert.Equal(t, "signed_client", a.company(admin, recordTarget(t, tenant.ID, "companies", "1002")).Category.MustGet())

	// The file itself, by its document.
	doc := adminText(t, `SELECT id FROM company_document WHERE company_id = $1 AND section = 'terms'`, id)
	file := a.request(http.MethodGet, "/v1/companies/"+id+"/documents/"+doc+"/file", admin, nil)
	assert.Equal(t, "%PDF-1.4 agreement", string(file.Body))

	// Once: another import gives them nothing again, also what someone emptied or deleted since.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/companies/"+id+"/documents/"+doc, admin, nil).Status)
	again, err := a.importJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, [2]int{0, 4}, [2]int{again.CompanyFiles.Added, again.CompanyFiles.Unchanged})
	assert.Zero(t, again.Detailed)
	assert.Equal(t, "benefits Benefits 2024.pdf, other site.bin", documentsOf(t, id))

	// A file a newer export brings goes there too.
	// The category someone took off since stays off, until signed terms come that were not there before.
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE company SET category = NULL WHERE id = $1`, id)
	require.NoError(t, err)
	newer := clientsWithFiles()
	newer.CompanyFile("1001", "5", "Rate card.xlsx", "", []byte("PK rates"), `{"attachmentId":5,"type":"Other"}`)
	again, err = a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, 1, again.Detailed.Files)
	assert.Contains(t, documentsOf(t, id), "Rate card.xlsx")
	assert.True(t, a.company(admin, id).Category.IsNull())
	newest := clientsWithFiles()
	newest.CompanyFile("1001", "6", "Signed 2026.pdf", pdf, []byte("%PDF-1.4 newer terms"), `{"attachmentId":6,"type":"Terms"}`)
	_, err = a.importJobAdder(tenant.ID, newest, false)
	require.NoError(t, err)
	assert.Equal(t, "vip_client", a.company(admin, id).Category.MustGet())
}

func TestACompanyInHyPlugKeepsItsOwnAndGetsWhatItLacks(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	here := a.createCompany(admin, map[string]any{"name": "Northwind Trading Sdn Bhd", "category": "prospective_client", "city": "Ipoh"})
	_, err := a.importJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	require.Equal(t, here.Id, recordTarget(t, tenant.ID, "companies", "1001"))

	c := a.company(admin, here.Id)
	assert.Equal(t, []string{"prospective_client", "Ipoh", "https://northwind.example"}, []string{c.Category.MustGet(), c.City.MustGet(), c.Website.MustGet()})
	assert.True(t, c.Country.IsNull(), "never half of one place and half of another")
	assert.True(t, c.Address.IsNull(), "nor another place's street")
	assert.Equal(t, "benefits Benefits 2024.pdf, terms Service agreement.pdf, other site.bin", documentsOf(t, here.Id))
	assert.Equal(t, "company_detailed", adminText(t, `SELECT string_agg(replace(action, 'jobadder.', ''), ',') FROM audit_log
		WHERE entity_id = $1 AND action <> 'company.created'`, here.Id), "nothing automations or webhooks listen for")
}

func TestAJobAdderCompanyIsFoundInHyPlugByItsLinkedinPage(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	here := a.createCompany(admin, map[string]any{"name": "Bluewater Group", "linkedinUrl": "https://www.linkedin.com/company/bluewater-group/"})
	other := a.createCompany(admin, map[string]any{"name": "Northwind", "linkedinUrl": "https://www.linkedin.com/company/northwind-trading"})
	site := a.createCompany(admin, map[string]any{"name": "Northwind by its site", "website": "https://www.northwind.example"})
	_, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	bluewater := waitingID(t, tenant.ID, "companies", "1002")
	assert.True(t, a.opened(admin, bluewater).InHyplug.IsNull())
	r := a.edit(admin, bluewater, setTo("linkedinUrl", "https://www.linkedin.com/company/Bluewater-Group"))
	assert.Equal(t, api.JobadderWaitingInHyplug{Id: here.Id, By: "linkedin"}, r.InHyplug.MustGet())
	assert.Equal(t, api.JobadderWaitingInHyplug{Id: site.Id, By: "website"}, a.opened(admin, waitingID(t, tenant.ID, "companies", "1001")).InHyplug.MustGet(), "its website first")

	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, []string{here.Id, site.Id}, []string{recordTarget(t, tenant.ID, "companies", "1002"), recordTarget(t, tenant.ID, "companies", "1001")})
	assert.Equal(t, "none", documentsOf(t, other.Id))
}

func TestJobAdderCompaniesMadeLiveBeforeAreCaughtUpByTheNextImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, twoClients("https://northwind.example"), false) // as before 1.271.0: no files, no details
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE jobadder_record SET details_at = NULL WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	northwind, bluewater := recordTarget(t, tenant.ID, "companies", "1001"), recordTarget(t, tenant.ID, "companies", "1002")
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE company SET binned_at = now() WHERE id = $1`, bluewater) // (its placement keeps it out of the Bin there)
	require.NoError(t, err)

	_, err = a.importJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	assert.Equal(t, "vip_client", a.company(admin, northwind).Category.MustGet())
	assert.Contains(t, documentsOf(t, northwind), "terms Service agreement.pdf")
	assert.Equal(t, "none", documentsOf(t, bluewater), "one in the Bin waits until it is restored")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND jobadder_id = '1002' AND details_at IS NOT NULL`, tenant.ID))
}

func TestMakingOneCompanyLiveTouchesNoOther(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	only := func(jobadderID string) map[string]any {
		return map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", jobadderID)}}
	}
	a.makeLive(admin, tenant.ID, only("1002"))
	bluewater := recordTarget(t, tenant.ID, "companies", "1002")
	for _, asBefore := range []string{`UPDATE jobadder_record SET details_at = NULL WHERE target_id = $1`, `UPDATE company SET category = NULL WHERE id = $1`} { // live since before 1.271.0
		_, err = testutil.Current.Admin.Exec(t.Context(), asBefore, bluewater)
		require.NoError(t, err)
	}
	run := a.makeLive(admin, tenant.ID, only("1001"))
	assert.InDelta(t, 1, run.Summary["companyDetails"].(map[string]any)["filled"], 0)
	assert.True(t, a.company(admin, bluewater).Category.IsNull())
	_, err = a.holdJobAdder(tenant.ID, clientsWithFiles(), false) // the next import catches it up, the rest still held
	require.NoError(t, err)
	assert.Equal(t, "signed_client", a.company(admin, bluewater).Category.MustGet())
}

func TestTheWaitingCompaniesAreListedByCategoryAndWithoutALinkedinPage(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	list := func(q url.Values) (names []string, l api.JobadderWaitingList) {
		q.Set("entity", "companies")
		l, _ = a.waiting(admin, q)
		for _, i := range l.Items {
			names = append(names, i.Name)
		}
		return names, l
	}
	names, l := list(url.Values{"category": {"vip_client"}})
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, names)
	assert.Equal(t, 1, l.Matched)
	counts := l.Companies.MustGet()
	assert.Zero(t, counts.NoLinkedin, "of the VIP clients")
	assert.Len(t, counts.Categories, 2)
	names, l = list(url.Values{"linkedin": {"none"}})
	assert.Equal(t, []string{"Bluewater Logistics"}, names)
	counts = l.Companies.MustGet()
	assert.Equal(t, 1, counts.NoLinkedin)
	require.Len(t, counts.Categories, 1, "of those without a page")
	assert.Equal(t, 1, counts.Categories[0].Count)
	names, _ = list(url.Values{"category": {"none"}})
	assert.Empty(t, names)
	people, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.True(t, people.Companies.IsNull())
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/jobadder/transfer/waiting?entity=contacts&category=vip_client", admin, nil).Status)

	// Only the VIP clients go live, by what the list shows of them.
	vip := map[string]any{"entity": "companies", "match": map[string]any{"category": "vip_client", "matched": 1}}
	assert.Equal(t, 1, a.makeLiveCheck(admin, vip).Count)
	a.makeLive(admin, tenant.ID, vip)
	assert.Equal(t, "1|0|0|0|0", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, "vip_client", a.company(admin, recordTarget(t, tenant.ID, "companies", "1001")).Category.MustGet())
}

func TestAWaitingCompanysCategoryAndLinkedinPageAreEdited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	northwind, bluewater := waitingID(t, tenant.ID, "companies", "1001"), waitingID(t, tenant.ID, "companies", "1002")
	field := func(r api.JobadderWaitingRecord, name string) api.JobadderWaitingField {
		for _, f := range r.Editable {
			if string(f.Field) == name {
				return f
			}
		}
		t.Fatalf("no field %s", name)
		return api.JobadderWaitingField{}
	}
	category := field(a.opened(admin, bluewater), "category")
	assert.Equal(t, "signed_client", category.Value.MustGet())
	assert.Equal(t, "scan.pdf", category.SentShown.MustGet(), "read from its signed terms")

	r := a.edit(admin, bluewater, setTo("category", "prospective_client", "linkedinUrl", "linkedin.com/company/bluewater-logistics/", "industry", "Banking",
		"size", "medium", "city", "Klang", "country", "MY", "about", "Moves cargo by sea."))
	assert.Equal(t, "https://www.linkedin.com/company/bluewater-logistics", r.Item.LinkedinUrl.MustGet())
	assert.Equal(t, "prospective_client", r.Item.Category.MustGet())
	a.edit(admin, northwind, []map[string]any{{"field": "category", "value": nil}})
	for _, bad := range [][2]string{{"category", "golden"}, {"size", "huge"}, {"country", "Malaysia"}, {"linkedinUrl", "not a page"}} {
		assert.Equal(t, http.StatusBadRequest, a.tryEdit(admin, bluewater, setTo(bad[0], bad[1])).Status, bad[0])
	}

	a.releaseJobAdder(tenant.ID, false)
	c := a.company(admin, recordTarget(t, tenant.ID, "companies", "1002"))
	assert.Equal(t, []string{"prospective_client", "https://www.linkedin.com/company/bluewater-logistics", "medium", "Klang", "MY", "Moves cargo by sea.", "Financial Services"},
		[]string{c.Category.MustGet(), c.LinkedinUrl.MustGet(), string(c.Size.MustGet()), c.City.MustGet(), c.Country.MustGet(), c.About.MustGet(), c.Industry.MustGet()})
	assert.True(t, a.company(admin, recordTarget(t, tenant.ID, "companies", "1001")).Category.IsNull(), "emptied on the Waiting list")
}

func TestClearingTheArchiveRemovesTheFilesOfCompaniesNotMadeLive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	a.makeLive(admin, tenant.ID, map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}})
	id := recordTarget(t, tenant.ID, "companies", "1001")
	out, err := a.modules.Jobadder.Clear(t.Context(), jobadder.ClearOptions{Tenant: tenant.ID})
	require.NoError(t, err)
	assert.Equal(t, 1, out.Companies)
	assert.Zero(t, out.FilesNotRemoved)
	assert.Equal(t, "3", adminText(t, `SELECT count(*)::text FROM jobadder_file WHERE tenant_id = $1 AND record_id IS NOT NULL`, tenant.ID), "Bluewater's went")
	assert.Equal(t, "benefits Benefits 2024.pdf, terms Service agreement.pdf, other site.bin", documentsOf(t, id))
}

// Someone who may run the import but not read documents sees a waiting
// company as the import will bring it, as its category is of its files, but
// not the files, nor their names.
func TestAWaitingCompanysFilesAreReadForWhoeverRunsTheImport(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	a.setRole(owner, "admin", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": true, "permissions": without(authz.PermissionsForRole(api.RoleAdmin),
		api.PermissionDocumentsRead, api.PermissionDocumentsCreate, api.PermissionDocumentsDelete)}, http.StatusOK)
	_, err := a.holdJobAdder(tenant.ID, clientsWithFiles(), false)
	require.NoError(t, err)
	l, r := a.waiting(admin, url.Values{"entity": {"companies"}, "category": {"signed_client"}})
	require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
	require.Len(t, l.Items, 1, "Bluewater, by its signed terms")
	assert.Equal(t, "signed_client", l.Items[0].Category.MustGet())
	assert.Zero(t, l.Items[0].Files)
	bluewater := "/v1/jobadder/transfer/waiting/" + waitingID(t, tenant.ID, "companies", "1002")
	got := a.request(http.MethodGet, bluewater, admin, nil)
	require.Equal(t, http.StatusOK, got.Status, "%s", got.Body)
	assert.NotContains(t, string(got.Body), "scan.pdf")
	var opened api.JobadderWaitingRecord
	got.JSON(&opened)
	assert.Empty(t, opened.Files)
	for _, f := range opened.Editable {
		if f.Field == "category" {
			assert.Equal(t, "signed_client", f.Value.MustGet())
			assert.Equal(t, "one of its files", f.SentShown.MustGet())
		}
	}
	assert.Contains(t, string(a.request(http.MethodGet, bluewater, owner, nil).Body), "scan.pdf", "whoever may read documents sees it")
}

// JobAdder's "Unknown" is no category: HyPlug shows a company without one so.
func TestAnUnknownJobAdderStatusGivesACompanyNoCategory(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := twoClients("https://northwind.example")
	e.Detail("companies", "/companies/{companyId}", "/companies/1001", "1001", `{"companyId":1001,"name":"Northwind Trading Sdn Bhd","status":{"name":"Unknown"}}`)
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	l, _ := a.waiting(admin, url.Values{"entity": {"companies"}, "category": {"none"}})
	assert.Equal(t, 2, l.Matched)
	a.makeLive(admin, tenant.ID, map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}})
	assert.True(t, a.company(admin, recordTarget(t, tenant.ID, "companies", "1001")).Category.IsNull())
}

// A duplicate thrown into the Bin does not hold a company back that HyPlug
// has under its name, though the page is the duplicate's.
func TestACompanyInHyplugIsMatchedBeforeADuplicateInTheBin(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	page := "https://www.linkedin.com/company/bluewater-logistics"
	kept := a.createCompany(admin, map[string]any{"name": "Bluewater Logistics"})
	duplicate := a.createCompany(admin, map[string]any{"name": "Bluewater (old)", "linkedinUrl": page})
	res := a.bin(admin, map[string]any{"kind": "company", "id": duplicate.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	e := twoClients("https://northwind.example")
	e.Detail("companies", "/companies/{companyId}", "/companies/1002", "1002", `{"companyId":1002,"name":"Bluewater Logistics","social":{"linkedin":"`+page+`"}}`)
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Empty(t, a.waitingStays(admin, "companies")["companies 1002"])
	a.makeLive(admin, tenant.ID, map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1002")}})
	assert.Equal(t, kept.Id, recordTarget(t, tenant.ID, "companies", "1002"))
}
