package app_test

// What waits in the JobAdder archive follows what happens in HyPlug
// meanwhile (1.258.0): a company or contact merged into another takes along
// the JobAdder records it was, and those someone put on it by an edit; one
// deleted for good is not counted on. The Waiting list says so before Make
// live does. Made-up data only.

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// mergeClient merges a duplicate company or contact (kind: companies, contacts) into the one kept.
func (a *testApp) mergeClient(token, kind, keepID, dupID string) {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/"+kind+"/"+keepID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var keep struct{ Version int }
	res.JSON(&keep)
	res = a.request(http.MethodPost, "/v1/"+kind+"/"+keepID+"/merge", token, map[string]any{"duplicateId": dupID, "version": keep.Version})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
}

// waitingOne is one waiting record, chosen by its id.
func waitingOne(t *testing.T, tenantID, entity, jobadderID string) map[string]any {
	t.Helper()
	return map[string]any{"entity": entity, "ids": []string{waitingID(t, tenantID, entity, jobadderID)}}
}

func TestARecordPutOnACompanyOrContactFollowsItsMerge(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin := tenant.Users[api.RoleAdmin].Token
	keep := a.createCompany(admin, map[string]any{"name": "Contoh Logistik Sdn Bhd"})
	dup := a.createCompany(admin, map[string]any{"name": "Contoh Logistik"})
	farah := a.createContact(admin, map[string]any{"companyId": keep.Id, "firstName": "Farah", "lastName": "Aziz"})
	farahAgain := a.createContact(admin, map[string]any{"companyId": keep.Id, "firstName": "Farah", "lastName": "A."})
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	dana, manager := waitingID(t, tenant.ID, "contacts", "1101"), waitingID(t, tenant.ID, "jobs", "1401")
	driver := waitingID(t, tenant.ID, "jobs", "1402")
	a.edit(admin, dana, setTo("company", dup.Id, "phone", "03-5555 1101"))
	a.edit(admin, manager, setTo("company", dup.Id))
	a.edit(admin, driver, setTo("company", keep.Id, "contact", farahAgain.Id))

	// Merged by a recruiter, who sees nothing of the archive.
	recruiter := tenant.Users[api.RoleRecruiter].Token
	a.mergeClient(recruiter, "contacts", farah.Id, farahAgain.Id)
	a.mergeClient(recruiter, "companies", keep.Id, dup.Id)

	r := a.opened(admin, dana)
	assert.Equal(t, "Contoh Logistik Sdn Bhd", formField(t, r, "company").Shown.MustGet())
	assert.Equal(t, keep.Id, formField(t, r, "company").Value.MustGet())
	assert.Equal(t, "03-5555 1101", formField(t, r, "phone").Value.MustGet(), "the rest of the edit stays")
	assert.Equal(t, farah.Id, formField(t, a.opened(admin, driver), "contact").Value.MustGet())
	l, _ := a.waiting(admin, url.Values{"entity": {"jobs"}, "q": {"contoh sdn"}})
	assert.ElementsMatch(t, []string{"Warehouse Manager", "Driver"}, waitingNames(l), "found by the company they are on now")
	said := a.waitingStays(admin, "contacts", "jobs", "placements")
	for key, stays := range said {
		assert.Empty(t, stays, key)
	}

	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, said, leftOut(t, tenant.ID, said), "as the release then leaves them")
	assert.Equal(t, keep.Id, adminText(t, `SELECT company_id FROM contact WHERE id = $1`, recordTarget(t, tenant.ID, "contacts", "1101")))
	assert.Equal(t, keep.Id, adminText(t, `SELECT company_id FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "1401")))
	assert.Equal(t, keep.Id+" "+farah.Id, adminText(t, `SELECT company_id || ' ' || coalesce(contact_id, 'none') FROM job_order WHERE id = $1`,
		recordTarget(t, tenant.ID, "jobs", "1402")))
}

func TestWhatIsPutBackGoesLiveOnTheCompanyAndContactMergedSince(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := twoClients("https://northwind.example")
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=100", []string{"1103"}, []string{
		`{"contactId":1103,"firstName":"Mei","lastName":"Tan","company":{"companyId":1001}}`})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	mei, manager := waitingOne(t, tenant.ID, "contacts", "1103"), waitingOne(t, tenant.ID, "jobs", "1401")
	a.leaveOut(admin, mei)
	a.leaveOut(admin, manager)
	a.releaseJobAdder(tenant.ID, false)

	// The usual clean-up after an import: what it made is merged into what was there.
	asia := a.createCompany(admin, map[string]any{"name": "Northwind Asia Sdn Bhd"})
	a.mergeClient(admin, "companies", asia.Id, recordTarget(t, tenant.ID, "companies", "1001"))
	dana := a.createContact(admin, map[string]any{"companyId": asia.Id, "firstName": "Dana", "lastName": "L."})
	a.mergeClient(admin, "contacts", dana.Id, recordTarget(t, tenant.ID, "contacts", "1101"))
	assert.Equal(t, [2]string{asia.Id, dana.Id}, [2]string{recordTarget(t, tenant.ID, "companies", "1001"), recordTarget(t, tenant.ID, "contacts", "1101")})

	a.putBack(admin, mei)
	a.putBack(admin, manager)
	said := a.waitingStays(admin, "contacts", "jobs", "placements")
	assert.Equal(t, map[string]string{"contacts 1103": "", "jobs 1401": "", "placements 1501": ""}, said)
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, said, leftOut(t, tenant.ID, said), "as the release then leaves them")
	assert.Equal(t, asia.Id+" "+dana.Id, adminText(t, `SELECT company_id || ' ' || coalesce(contact_id, 'none') FROM job_order WHERE id = $1`,
		recordTarget(t, tenant.ID, "jobs", "1401")))

	// A newer export leaves both where the merge put them.
	_, err = a.importJobAdder(tenant.ID, twoClients("https://new.northwind.example"), false)
	require.NoError(t, err)
	assert.Equal(t, [2]string{asia.Id, dana.Id}, [2]string{recordTarget(t, tenant.ID, "companies", "1001"), recordTarget(t, tenant.ID, "contacts", "1101")})
}

func TestTheWaitingListDoesNotCountOnWhatWasDeletedForGood(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	dana, placed := waitingOne(t, tenant.ID, "contacts", "1101"), waitingOne(t, tenant.ID, "placements", "1502")
	manager, first := waitingOne(t, tenant.ID, "jobs", "1401"), waitingOne(t, tenant.ID, "placements", "1501")
	for _, out := range []map[string]any{dana, placed, manager, first} {
		a.leaveOut(admin, out)
	}
	a.releaseJobAdder(tenant.ID, false)
	for _, company := range []string{"1001", "1002"} { // the second with its job, live
		res := a.bin(admin, map[string]any{"kind": "company", "id": recordTarget(t, tenant.ID, "companies", company)})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	purgeNow(t, a, tenant.ID)
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM job_order WHERE tenant_id = $1`, tenant.ID))

	for _, back := range []map[string]any{dana, placed, manager, first} {
		a.putBack(admin, back)
	}
	said := a.waitingStays(admin, "contacts", "jobs", "placements")
	assert.Equal(t, map[string]string{"contacts 1101": "no_company", "jobs 1401": "no_company", "placements 1501": "no_job", "placements 1502": "no_job"}, said)
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, said, leftOut(t, tenant.ID, said), "as the release then leaves them")
}
