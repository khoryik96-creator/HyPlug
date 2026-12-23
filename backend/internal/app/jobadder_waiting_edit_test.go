package app_test

// Settings › JobAdder import's Waiting list: editing a record before Make
// live. Every field Make live writes is made live as edited, checked by the
// rules of HyPlug's own forms, kept beside what JobAdder sent and put back to
// it; found, sorted and scored as edited; never pay. Made-up data only.

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// opened is a waiting record opened.
func (a *testApp) opened(token, id string) api.JobadderWaitingRecord {
	a.t.Helper()
	res := a.request(http.MethodGet, waitingPath+"/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	for _, pay := range waitingPay {
		assert.NotContains(a.t, withoutIDsAndTimes(string(res.Body)), pay, "never a pay or fee value")
	}
	var r api.JobadderWaitingRecord
	res.JSON(&r)
	return r
}

// formField is a field of a record opened.
func formField(t *testing.T, r api.JobadderWaitingRecord, name string) api.JobadderWaitingField {
	t.Helper()
	for _, f := range r.Editable {
		if string(f.Field) == name {
			return f
		}
	}
	require.Failf(t, "no such field", "%s", name)
	return api.JobadderWaitingField{}
}

// setTo are fields set (nil: emptied), as the form sends them.
func setTo(pairs ...any) []map[string]any {
	out := []map[string]any{}
	for i := 0; i+1 < len(pairs); i += 2 {
		out = append(out, map[string]any{"field": pairs[i], "value": pairs[i+1]})
	}
	return out
}

// tryEdit edits a record as it is now.
func (a *testApp) tryEdit(token, id string, set []map[string]any, reset ...string) *response {
	a.t.Helper()
	body := map[string]any{"version": a.opened(token, id).Version}
	if len(set) > 0 {
		body["set"] = set
	}
	if len(reset) > 0 {
		body["reset"] = reset
	}
	return a.request(http.MethodPatch, waitingPath+"/"+id, token, body)
}

func (a *testApp) edit(token, id string, set []map[string]any, reset ...string) api.JobadderWaitingRecord {
	a.t.Helper()
	res := a.tryEdit(token, id, set, reset...)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var r api.JobadderWaitingRecord
	res.JSON(&r)
	return r
}

// wrong is what a refused edit says of each field.
func wrong(t *testing.T, res *response) map[string]string {
	t.Helper()
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	out := map[string]string{}
	for _, f := range (*res.Error().Error.Details)["fields"].([]any) {
		m := f.(map[string]any)
		out[m["field"].(string)] = m["message"].(string)
	}
	return out
}

// editAccount is an account with a value in every field that can be edited,
// some of them in the other places JobAdder has for one.
func editAccount() *jobaddertest.Export {
	e := syntheticJobAdder()
	e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"1001", "1002"}, []string{
		`{"companyId":1001,"name":"Northwind Trading","url":"https://old.northwind.example","phone":"03-5555 1001",` +
			`"primaryAddress":{"url":"https://address.northwind.example","phone":"03-5555 1009"}}`,
		`{"companyId":1002,"name":"Bluewater Logistics","website":"https://bluewater.example"}`})
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"1101", "1102", "1103"}, []string{
		`{"contactId":1101,"firstName":"Dana","lastName":"Lim","email":"dana@northwind.example","title":"Talent","mobile":"+60 12-555 1101","phone":"03-5555 1101","company":{"companyId":1001}}`,
		`{"contactId":1102,"firstName":"Arif","lastName":"Rahman","email":"arif@bluewater.example","company":{"companyId":1002}}`,
		`{"contactId":1103,"firstName":"Mei","lastName":"Tan"}`})
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"1401", "1402"}, []string{
		`{"jobId":1401,"title":"Warehose Manger","company":{"companyId":1001},"contact":{"contactId":1101},"status":{"name":"Closed","active":false},` +
			`"location":{"name":"Shah Alam"},"jobDescription":"Runs the warehouse.","salary":{"ratePer":"Year","rate":98765,"currency":"MYR"}}`,
		`{"jobId":1402,"jobTitle":"Driver RM 4,500","company":{"companyId":1002},"description":"Pays RM 4,500 a month."}`})
	e.List("placements", "/placements", "/placements?Limit=100&Offset=0", []string{"1501", "1502"}, []string{
		`{"placementId":1501,"job":{"jobId":1401,"title":"Warehose Manger","company":{"companyId":1001,"name":"Northwind Trading"}},"candidate":{"candidateId":7},"status":{"name":"Approved"},` +
			`"type":"Permanent","startDate":"2016-05-02","guaranteePeriod":90,"fee":{"amount":24680.13,"currency":"MYR"}}`,
		`{"placementId":1502,"job":{"jobId":1401},"candidate":{"candidateId":8},"status":{"name":"Approved"}}`})
	return e
}

func TestAnEditedJobAdderRecordIsMadeLiveAsEdited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, editAccount(), false)
	require.NoError(t, err)
	id := func(entity, jobadderID string) string { return waitingID(t, tenant.ID, entity, jobadderID) }

	// The form: every field, as JobAdder sent it.
	r := a.opened(admin, id("jobs", "1401"))
	assert.Equal(t, 0, r.Version)
	assert.True(t, r.EditedBy.IsNull())
	names := []string{}
	for _, f := range r.Editable {
		names = append(names, string(f.Field))
		assert.False(t, f.Changed)
		assert.Equal(t, f.Sent, f.Value, "%s", f.Field)
	}
	assert.Equal(t, []string{"title", "company", "contact", "location", "status", "description"}, names)
	assert.Equal(t, id("companies", "1001"), formField(t, r, "company").Value.MustGet())
	assert.Equal(t, "Northwind Trading", formField(t, r, "company").Shown.MustGet())
	assert.Equal(t, "Dana Lim", formField(t, r, "contact").Shown.MustGet())
	assert.Equal(t, "closed", formField(t, r, "status").Value.MustGet())
	assert.Equal(t, "Closed", formField(t, r, "status").SentShown.MustGet(), "JobAdder's own word")
	assert.True(t, formField(t, r, "title").Required)
	assert.False(t, formField(t, r, "location").Required)

	// A company: its name, and a website and phone emptied everywhere JobAdder has one.
	r = a.edit(admin, id("companies", "1001"), setTo("name", " Northwind  Trading Sdn Bhd ", "website", nil, "phone", ""))
	assert.Equal(t, 1, r.Version)
	assert.Equal(t, "Test admin", r.EditedBy.MustGet())
	assert.True(t, r.Item.Edited)
	name := formField(t, r, "name")
	assert.Equal(t, [2]string{"Northwind Trading Sdn Bhd", "Northwind Trading"}, [2]string{name.Value.MustGet(), name.Sent.MustGet()})
	assert.True(t, name.Changed)
	assert.True(t, formField(t, r, "website").Value.IsNull())
	assert.Equal(t, "https://old.northwind.example", formField(t, r, "website").Sent.MustGet())
	sent := false
	for _, f := range r.Fields {
		sent = sent || f.Value == "Northwind Trading"
		assert.NotEqual(t, "Northwind Trading Sdn Bhd", f.Value, "JobAdder's own record is never changed")
	}
	assert.True(t, sent)

	// A contact and a job, every field; the contact moves to Bluewater and the job follows.
	a.edit(admin, id("contacts", "1101"), setTo("firstName", "FARAH", "lastName", "AZIZ", "position", "Head of Talent", "company", id("companies", "1002"),
		"email", "Farah.Aziz@bluewater.example", "mobile", "+60 12-555 1199", "phone", nil))
	a.edit(admin, id("jobs", "1401"), setTo("title", "Warehouse Manager", "company", id("companies", "1002"), "contact", id("contacts", "1101"),
		"location", "Klang", "status", "on_hold", "description", "Runs both warehouses."))
	a.edit(admin, id("placements", "1501"), setTo("startDate", "2016-06-01", "endDate", "2017-05-31", "jobTitle", "Warehouse Manager", "companyName", "Bluewater Logistics",
		"status", "cancelled", "type", "contract", "guaranteeDays", "30"))
	// A placement without a start date stays; typed, it goes live.
	assert.Equal(t, "no_start_date", a.waitingStays(admin, "placements")["placements 1502"])
	r = a.edit(admin, id("placements", "1502"), setTo("startDate", "2016-08-01"))
	assert.True(t, r.Item.Stays.IsNull())
	// A contact of no company stays; on one in HyPlug, they go live there.
	here := a.createCompany(admin, map[string]any{"name": "Contoh Logistik Sdn Bhd"})
	r = a.edit(admin, id("contacts", "1103"), setTo("company", here.Id))
	assert.True(t, r.Item.Stays.IsNull())
	assert.Equal(t, "Contoh Logistik Sdn Bhd", r.Item.Company.MustGet())
	assert.Equal(t, here.Id, formField(t, r, "company").Value.MustGet())

	// The list shows, finds and sorts them as edited, each marked.
	l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.Equal(t, []string{"Arif Rahman", "Farah Aziz", "Mei Tan"}, waitingNames(l))
	farah := waitingItem(t, l, "Farah Aziz")
	assert.True(t, farah.Edited)
	assert.False(t, waitingItem(t, l, "Arif Rahman").Edited)
	assert.Equal(t, "Bluewater Logistics", farah.Company.MustGet())
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"dana"}})
	assert.Empty(t, l.Items)
	l, _ = a.waiting(admin, url.Values{"entity": {"jobs"}, "q": {"warehouse bluewater"}})
	require.Len(t, l.Items, 1)
	assert.Equal(t, "On hold", l.Items[0].Status.MustGet(), "HyPlug's word for what was chosen")

	a.releaseJobAdder(tenant.ID, false)
	live := func(query string, args ...any) string {
		return adminText(t, query, append([]any{tenant.ID}, args...)...)
	}
	assert.Equal(t, "Northwind Trading Sdn Bhd|-|-", live(`SELECT name || '|' || coalesce(website, '-') || '|' || coalesce(phone, '-') FROM company
		WHERE tenant_id = $1 AND name LIKE 'Northwind%'`), "emptied, not taken from its address")
	assert.Equal(t, "Farah|Aziz|Head of Talent|Bluewater Logistics|farah.aziz@bluewater.example|+60 12-555 1199|-",
		live(`SELECT concat_ws('|', c.first_name, c.last_name, c.title, o.name, c.email, c.mobile, coalesce(c.phone, '-')) FROM contact c JOIN company o ON o.id = c.company_id
			WHERE c.tenant_id = $1 AND c.id = $2`, recordTarget(t, tenant.ID, "contacts", "1101")))
	assert.Equal(t, here.Id, live(`SELECT company_id FROM contact WHERE tenant_id = $1 AND id = $2`, recordTarget(t, tenant.ID, "contacts", "1103")))
	assert.Equal(t, "Warehouse Manager|Bluewater Logistics|Farah|Klang|on_hold|Runs both warehouses.",
		live(`SELECT concat_ws('|', j.title, o.name, c.first_name, j.location, j.status, j.description) FROM job_order j JOIN company o ON o.id = j.company_id
			LEFT JOIN contact c ON c.id = j.contact_id WHERE j.tenant_id = $1 AND j.id = $2`, recordTarget(t, tenant.ID, "jobs", "1401")))
	assert.Equal(t, "2016-06-01|2017-05-31|Warehouse Manager|Bluewater Logistics|cancelled|contract|30",
		live(`SELECT concat_ws('|', start_date, end_date, job_title, company_name, status, job_type, guarantee_days) FROM placement
			WHERE tenant_id = $1 AND id = $2`, recordTarget(t, tenant.ID, "placements", "1501")))
	assert.Equal(t, "2016-08-01", live(`SELECT start_date::text FROM placement WHERE tenant_id = $1 AND id = $2`, recordTarget(t, tenant.ID, "placements", "1502")))

	// The names of the fields changed are audited, never a value.
	audits := strings.Join(waitingAudits(t, tenant.ID), "\n")
	assert.Contains(t, audits, `jobadder.waiting_edited jobadder_record {"set": ["name", "website", "phone"], "reset": [], "entity": "companies"}`)
	for _, value := range []string{"Northwind", "Farah", "2016", "Klang"} {
		assert.NotContains(t, audits, value)
	}
}

func TestAnEditOfAJobAdderRecordIsCheckedAsHyPlugsOwnForms(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, editAccount(), false)
	require.NoError(t, err)
	id := func(entity, jobadderID string) string { return waitingID(t, tenant.ID, entity, jobadderID) }
	long := strings.Repeat("x", 201)
	money := "has an amount of money in it: pay and fees are not edited here"
	for _, c := range []struct {
		entity, id string
		set        []map[string]any
		reset      []string
		said       map[string]string
	}{
		{"companies", "1001", setTo("name", " ", "website", "not a site"), nil, map[string]string{"name": "is required", "website": "is not a web address, e.g. example.com"}},
		{"companies", "1001", setTo("name", long, "email", "x@y.example"), nil, map[string]string{"email": "is not a field of a company"}},
		{"companies", "1001", setTo("name", long), nil, map[string]string{"name": "must be at most 200 characters"}},
		{"contacts", "1101", setTo("firstName", nil, "email", "dana at northwind", "company", nil), nil,
			map[string]string{"firstName": "is required", "email": "is not a valid email address", "company": "is required"}},
		{"contacts", "1101", setTo("company", "comp_01jbz6w0m0k8q9x2r3s4t5v6w7"), nil, map[string]string{"company": "is not one of the companies waiting or in HyPlug"}},
		{"contacts", "1101", setTo("company", id("contacts", "1102")), nil, map[string]string{"company": "is not one of the companies waiting or in HyPlug"}},
		{"contacts", "1101", setTo("email", "x@y.example"), []string{"email"}, map[string]string{"email": "is both changed and put back"}},
		{"jobs", "1401", setTo("title", "", "status", "open now"), nil, map[string]string{"title": "is required", "status": "must be open, on_hold, filled or closed"}},
		{"jobs", "1401", setTo("contact", id("contacts", "1102")), nil, map[string]string{"contact": "does not work at that company"}},
		{"jobs", "1401", setTo("title", "Warehouse Manager RM8k", "location", "Klang, S$ 9,000"), nil, map[string]string{"title": money, "location": money}},
		{"placements", "1501", setTo("startDate", "2 May 2016", "guaranteeDays", "400", "status", "gone", "type", "casual"), nil,
			map[string]string{"startDate": "is not a date, e.g. 2016-02-01", "guaranteeDays": "must be 0 to 365", "status": "must be active or cancelled",
				"type": "must be permanent or contract"}},
		{"placements", "1501", setTo("startDate", nil), nil, map[string]string{"startDate": "is required"}},
		{"placements", "1501", setTo("endDate", "2016-01-01"), nil, map[string]string{"endDate": "is before the start date"}},
	} {
		res := a.tryEdit(admin, id(c.entity, c.id), c.set, c.reset...)
		assert.Equal(t, c.said, wrong(t, res), "%s %v", c.entity, c.set)
	}
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND edit_version > 0`, tenant.ID), "nothing saved")
	assert.Empty(t, waitingAudits(t, tenant.ID))
	a.edit(admin, id("placements", "1501"), setTo("endDate", "2016-12-31"))
	assert.Equal(t, map[string]string{"startDate": "is after the end date, 31 Dec 2016: change that too"},
		wrong(t, a.tryEdit(admin, id("placements", "1501"), setTo("startDate", "2017-01-01"))))

	// An amount JobAdder wrote in a text is not shown, and not lost by saving the text without it.
	r := a.opened(admin, id("jobs", "1402"))
	title, desc := formField(t, r, "title"), formField(t, r, "description")
	assert.Equal(t, "Driver [amount removed]", title.Value.MustGet())
	assert.True(t, title.HidesMoney)
	assert.False(t, title.Locked)
	assert.True(t, desc.Locked)
	assert.Equal(t, map[string]string{"description": "cannot be edited here: an amount of money was taken out of this text, and saving would lose it",
		"title": "still says [amount removed]: take that out"},
		wrong(t, a.tryEdit(admin, id("jobs", "1402"), setTo("description", "Drives.", "title", "Lorry Driver [amount removed]"))))
	r = a.edit(admin, id("jobs", "1402"), setTo("title", "Driver [amount removed]", "description", desc.Value.MustGet(), "location", "Klang"))
	assert.False(t, formField(t, r, "title").Changed, "saved as shown: unchanged")
	r = a.edit(admin, id("jobs", "1402"), setTo("title", "Driver"))
	assert.Equal(t, "Driver", formField(t, r, "title").Value.MustGet())
}

func TestAnEditOfAJobAdderRecordGoesBackAndIsNeverLost(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, editAccount(), false)
	require.NoError(t, err)
	job, dana := waitingID(t, tenant.ID, "jobs", "1401"), waitingID(t, tenant.ID, "contacts", "1101")
	northwind, bluewater := waitingID(t, tenant.ID, "companies", "1001"), waitingID(t, tenant.ID, "companies", "1002")

	// Another company empties the job's contact, who does not work there; back, they are JobAdder's again once put back.
	r := a.edit(admin, job, setTo("company", bluewater, "title", "Warehouse Manager", "location", nil))
	assert.True(t, formField(t, r, "contact").Value.IsNull())
	assert.True(t, formField(t, r, "contact").Changed)
	r = a.edit(admin, job, setTo("contact", waitingID(t, tenant.ID, "contacts", "1102")))
	assert.Equal(t, "Arif Rahman", formField(t, r, "contact").Shown.MustGet())
	r = a.edit(admin, job, nil, "company")
	assert.Equal(t, northwind, formField(t, r, "company").Value.MustGet())
	assert.Equal(t, dana, formField(t, r, "contact").Value.MustGet(), "the one chosen does not work at JobAdder's company")
	assert.True(t, formField(t, r, "title").Changed, "the others stay")

	// Set to what JobAdder sent is no edit; and the whole record back.
	r = a.edit(admin, job, setTo("title", "Warehose Manger"))
	assert.False(t, formField(t, r, "title").Changed)
	r = a.edit(admin, job, nil, "title", "company", "contact", "location", "status", "description")
	assert.False(t, r.Item.Edited)
	assert.Equal(t, "Shah Alam", formField(t, r, "location").Value.MustGet())
	assert.Equal(t, "none", adminText(t, `SELECT coalesce(edits, edited_record, 'none') FROM jobadder_record WHERE id = $1`, job))
	before := r.Version
	assert.Equal(t, before, a.edit(admin, job, setTo("title", "Warehose Manger")).Version, "nothing changed: nothing saved")
	assert.Len(t, waitingAudits(t, tenant.ID), 5)

	// Two people at once: the second is told, and nothing of theirs is half saved.
	stale := a.request(http.MethodPatch, waitingPath+"/"+job, admin, map[string]any{"version": before - 1, "set": setTo("title", "Store Manager")})
	require.Equal(t, http.StatusConflict, stale.Status)
	assert.Equal(t, api.ErrorCodeCONFLICTSTALEVERSION, stale.Error().Error.Code)
	statuses := make([]int, 5)
	var wg sync.WaitGroup
	for i := range statuses {
		wg.Go(func() {
			statuses[i] = a.request(http.MethodPatch, waitingPath+"/"+job, admin, map[string]any{"version": before, "set": setTo("title", "Manager "+string(rune('A'+i)))}).Status
		})
	}
	wg.Wait()
	assert.ElementsMatch(t, []int{200, 409, 409, 409, 409}, statuses)

	// Left out, it is put back first; live or gone, it is said.
	a.leaveOut(admin, map[string]any{"entity": "jobs", "ids": []string{job}})
	res := a.request(http.MethodPatch, waitingPath+"/"+job, admin, map[string]any{"version": before + 1, "set": setTo("title", "Store Manager")})
	assert.Equal(t, "This record is left out. Put it back first, then edit it.", res.Error().Error.Message)
	a.putBack(admin, map[string]any{"entity": "jobs", "ids": []string{job}})
	assert.True(t, a.opened(admin, job).Item.Edited, "left out and put back, it is as edited")
	a.releaseJobAdder(tenant.ID, false)
	res = a.request(http.MethodPatch, waitingPath+"/"+job, admin, map[string]any{"version": before + 1, "set": setTo("title", "Store Manager")})
	require.Equal(t, http.StatusConflict, res.Status)
	assert.Equal(t, api.ErrorCodeJOBADDERNOTWAITING, res.Error().Error.Code)
	assert.Equal(t, "This record is not waiting any more, so it cannot be changed here. Nothing was saved.", res.Error().Error.Message)
	res = a.request(http.MethodPatch, waitingPath+"/jar_01jbz6w0m0k8q9x2r3s4t5v6w7", admin, map[string]any{"version": 0, "set": setTo("title", "Store Manager")})
	assert.Equal(t, http.StatusNotFound, res.Status)
}

func TestJobAdderContactsAreSortedAsEdited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, waitingAccount(), false)
	require.NoError(t, err)
	a.scoreJobAdderContacts(tenant.ID, false)
	arif, mei := waitingID(t, tenant.ID, "contacts", "1102"), waitingID(t, tenant.ID, "contacts", "1103")
	bucket := func(r api.JobadderWaitingRecord) string {
		if r.Item.Bucket.IsNull() {
			return "unsorted"
		}
		return string(r.Item.Bucket.MustGet())
	}

	assert.Equal(t, "check", bucket(a.edit(admin, arif, setTo("position", "HR Manager", "phone", "03-5555 1102"))), "what the rules do not read")
	assert.Equal(t, "unsorted", bucket(a.edit(admin, arif, setTo("email", "arif@northwind.example"))))
	assert.Equal(t, "check", bucket(a.edit(admin, arif, nil, "email")), "put back before Sort contacts: as sorted already")
	a.edit(admin, arif, setTo("email", "arif@northwind.example"))
	l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"unsorted"}})
	assert.Equal(t, []string{"Arif Rahman"}, waitingNames(l))
	// Make live by bucket waits for them to be sorted.
	res := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "release", "buckets": []string{"keep"}})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, "1 contact is not sorted yet (new, or changed since they were sorted). Press Sort contacts first, then Make live.", res.Error().Error.Message)

	// One left out is not sorted, and is no one's duplicate.
	a.leaveOut(admin, map[string]any{"entity": "contacts", "ids": []string{mei}})
	report := a.scoreJobAdderContacts(tenant.ID, false)
	assert.Equal(t, 54, report.Scored)
	assert.Equal(t, "keep", bucket(a.opened(admin, arif)), "an address at their company")
	assert.Equal(t, "unsorted", bucket(a.edit(admin, arif, nil, "email")), "sorted by the address put back since")
	a.scoreJobAdderContacts(tenant.ID, false)
	assert.Equal(t, "check", bucket(a.opened(admin, arif)))

	// Those that stay with the companies left out are counted in their buckets, as the list says of each.
	assert.Equal(t, api.JobadderWaitingStaying{}, a.staying(admin), "none, with only a contact left out")
	both := a.leaveOut(admin, map[string]any{"entity": "companies", "match": map[string]any{"matched": 2}})
	want := api.JobadderWaitingStaying{Jobs: 1, Placements: 1}
	for _, after := range []string{"0", "50"} {
		l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "after": {after}})
		for _, it := range l.Items {
			if it.Stays.IsNull() {
				continue
			}
			want.Contacts++
			*map[api.JobadderContactBucket]*int{"keep": &want.Buckets.Keep, "check": &want.Buckets.Check, "moved": &want.Buckets.Moved, "dead": &want.Buckets.Dead}[it.Bucket.MustGet()]++
		}
	}
	assert.Equal(t, api.JobadderWaitingBuckets{Keep: 1, Check: 1, Dead: 52}, want.Buckets)
	assert.Equal(t, want, a.staying(admin))
	a.putBack(admin, map[string]any{"change": both.Change.MustGet()})

	_, err = a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"check"}})
	require.NoError(t, err)
	assert.NotEmpty(t, recordTarget(t, tenant.ID, "contacts", "1102"))
	assert.Empty(t, recordTarget(t, tenant.ID, "contacts", "1103"))
}

func TestTheCompaniesAndContactsToPutAJobAdderRecordOn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, editAccount(), false)
	require.NoError(t, err)
	live := a.createCompany(admin, map[string]any{"name": "Northwind Trading", "website": "https://northwind.example"})
	mei := a.createContact(admin, map[string]any{"companyId": live.Id, "firstName": "Mei", "lastName": "Tan", "title": "Director"})
	binned := a.createCompany(admin, map[string]any{"name": "Northwind Binned"})
	require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "company", "id": binned.Id}).Status)
	choices := func(query string) []string {
		res := a.request(http.MethodGet, waitingPath+"/choices?"+query, admin, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var l struct{ Items []api.JobadderWaitingChoice }
		res.JSON(&l)
		out := []string{}
		for _, c := range l.Items {
			detail := ""
			if !c.Detail.IsNull() {
				detail = " (" + c.Detail.MustGet() + ")"
			}
			out = append(out, string(c.Where)+": "+c.Name+detail)
		}
		return out
	}
	assert.Equal(t, []string{"waiting: Northwind Trading (https://old.northwind.example)", "hyplug: Northwind Trading (https://northwind.example)"},
		choices("kind=companies&q=trading+north"))
	northwind, bluewater := waitingID(t, tenant.ID, "companies", "1001"), waitingID(t, tenant.ID, "companies", "1002")
	assert.Equal(t, []string{"waiting: Dana Lim (Talent)", "hyplug: Mei Tan (Director)"}, choices("kind=contacts&company="+northwind),
		"also those at the company in HyPlug it will be")
	assert.Equal(t, []string{"waiting: Arif Rahman"}, choices("kind=contacts&company="+bluewater))
	a.leaveOut(admin, map[string]any{"entity": "companies", "ids": []string{northwind}})
	assert.Equal(t, []string{"hyplug: Northwind Trading (https://northwind.example)"}, choices("kind=companies&q=northwind"), "not one left out, nor in the Bin")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, waitingPath+"/choices?kind=contacts", admin, nil).Status)

	// A job of a left out company, put on the one in HyPlug, goes live there, with its contact there.
	job := waitingID(t, tenant.ID, "jobs", "1401")
	r := a.edit(admin, job, setTo("company", live.Id, "contact", mei.Id))
	assert.True(t, r.Item.Stays.IsNull())
	assert.Equal(t, "Mei Tan", formField(t, r, "contact").Shown.MustGet())
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, live.Id+" "+mei.Id, adminText(t, `SELECT company_id || ' ' || contact_id FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "1401")))
}

func TestAJobAdderJobKeepsItsContactAtTheCompanyChosenForIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, editAccount(), false)
	require.NoError(t, err)
	job, dana, bluewater := waitingID(t, tenant.ID, "jobs", "1401"), waitingID(t, tenant.ID, "contacts", "1101"), waitingID(t, tenant.ID, "companies", "1002")

	// The form sends the contact it shows with another company, changed or not: refused, not dropped without a word.
	elsewhere := map[string]string{"contact": "does not work at that company"}
	assert.Equal(t, elsewhere, wrong(t, a.tryEdit(admin, job, setTo("company", bluewater, "contact", dana))))
	assert.Equal(t, elsewhere, wrong(t, a.tryEdit(admin, job, setTo("company", bluewater), "contact")))

	a.edit(admin, dana, setTo("company", bluewater))
	r := a.edit(admin, job, setTo("company", bluewater, "contact", dana))
	assert.Equal(t, dana, formField(t, r, "contact").Value.MustGet(), "who works there as edited")
	assert.False(t, formField(t, r, "contact").Changed)
}
