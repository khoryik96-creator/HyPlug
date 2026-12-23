package app_test

// What Settings › JobAdder import's Waiting list says beside a record
// (1.254.0): why Make live would leave it in the archive, compared with what
// a release then does; nothing of a candidate deleted for good; nothing of
// pay in the shapes a field can take. And that the list is read from keys
// kept when a record was written, those already there filled by the
// migration. Made-up data only.

import (
	"context"
	"io/fs"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// waitingStays is what the Waiting list says of each record of some kinds:
// "" (it goes live) or why it stays, by "entity id".
func (a *testApp) waitingStays(token string, entities ...string) map[string]string {
	a.t.Helper()
	out := map[string]string{}
	for _, entity := range entities {
		l, res := a.waiting(token, url.Values{"entity": {entity}})
		require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
		for _, it := range l.Items {
			why := ""
			if !it.Stays.IsNull() {
				why = string(it.Stays.MustGet())
			}
			out[entity+" "+it.JobadderId] = why
		}
	}
	return out
}

// leftOut is what a release did with those records.
func leftOut(t *testing.T, tenantID string, of map[string]string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for key := range of {
		entity, id, _ := strings.Cut(key, " ")
		out[key] = adminText(t, `SELECT coalesce(left_out, '') FROM jobadder_record WHERE tenant_id = $1 AND entity = $2 AND jobadder_id = $3`, tenantID, entity, id)
	}
	return out
}

// withSomeInTheBin has a company in HyPlug's Bin with its contact (Kilat
// Express, Nora Lim), and a live one whose contact is there (Delima
// Resources, Zul Hakim), and is a JobAdder account around them: records
// that go live, and every way one stays.
func (a *testApp) withSomeInTheBin(admin string) *jobaddertest.Export {
	a.t.Helper()
	kilat := a.createCompany(admin, map[string]any{"name": "Kilat Express", "website": "https://kilat.example"})
	a.createContact(admin, map[string]any{"companyId": kilat.Id, "firstName": "Nora", "lastName": "Lim", "email": "nora@kilat.example"})
	delima := a.createCompany(admin, map[string]any{"name": "Delima Resources"})
	zul := a.createContact(admin, map[string]any{"companyId": delima.Id, "firstName": "Zul", "lastName": "Hakim", "email": "zul@delima.example"})
	for _, b := range []map[string]any{{"kind": "company", "id": kilat.Id}, {"kind": "contact", "id": zul.Id}} {
		res := a.bin(admin, b)
		require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	e := jobaddertest.New()
	e.List("companies", "/companies", "/companies?Limit=100&Offset=0", []string{"1001", "505", "507"}, []string{
		`{"companyId":1001,"name":"Northwind Trading Sdn Bhd"}`, `{"companyId":505,"name":"Kilat (old name)","website":"kilat.example"}`,
		`{"companyId":507,"name":"Delima Resources"}`})
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"1101", "1102", "1103", "1104", "1105", "606", "607", "608"}, []string{
		`{"contactId":1101,"firstName":"Dana","lastName":"Lim","email":"dana@northwind.example","company":{"companyId":1001}}`,
		`{"contactId":1102,"firstName":"Arif","lastName":"Rahman","email":"arif@northwind.example"}`,
		`{"contactId":1103,"firstName":"Mei","lastName":"Tan","company":{"companyId":1999}}`,
		`{"contactId":1104,"firstName":"Mei Ling","lastName":"Tan","company":{"companyId":1998,"name":"Kilat Express"}}`,
		`{"contactId":1105,"firstName":"Wei","lastName":"Tan","company":{"companyId":1997,"name":"Seri Murni"}}`,
		`{"contactId":606,"firstName":"Nora","lastName":"Lim","company":{"companyId":505}}`,
		`{"contactId":607,"firstName":"Zul","lastName":"Hakim","company":{"companyId":507}}`,
		`{"contactId":608,"firstName":"Z.","lastName":"H.","email":"ZUL@delima.example","company":{"companyId":1001}}`})
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"701", "702", "703", "704", "705"}, []string{
		`{"jobId":701,"jobTitle":"Warehouse Manager","company":{"companyId":1001},"contact":{"contactId":1101}}`,
		`{"jobId":702,"jobTitle":"Driver"}`,
		`{"jobId":703,"jobTitle":"Courier","company":{"companyId":505}}`,
		`{"jobId":704,"jobTitle":"Sales Executive","company":{"companyId":507},"contact":{"contactId":607}}`,
		`{"jobId":705,"jobTitle":"Clerk","company":{"companyId":507},"contact":{"contactId":1102}}`})
	e.List("placements", "/placements", "/placements?Limit=100&Offset=0", []string{"801", "802", "803", "804", "805", "806"}, []string{
		`{"placementId":801,"job":{"jobId":701},"candidate":{"candidateId":7},"startDate":"2022-01-03"}`,
		`{"placementId":802,"job":{"jobId":701},"candidate":{"candidateId":8}}`,
		`{"placementId":803,"candidate":{"candidateId":9},"startDate":"2022-01-03"}`,
		`{"placementId":804,"job":{"jobId":702},"startDate":"2022-01-03"}`,
		`{"placementId":805,"job":{"jobId":704},"startDate":"2022-01-03"}`,
		`{"placementId":806,"job":{"jobId":799,"jobTitle":"Never sent"},"startDate":"2022-01-03"}`})
	return e
}

func TestJobAdderWaitingListSaysWhatStaysAsTheReleaseLeavesIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, a.withSomeInTheBin(admin), false)
	require.NoError(t, err)

	said := a.waitingStays(admin, "companies", "contacts", "jobs", "placements")
	assert.Equal(t, map[string]string{
		"companies 1001": "", "companies 505": "in_bin", "companies 507": "",
		"contacts 1101": "", "contacts 1102": "no_company", "contacts 1103": "no_company", "contacts 1104": "in_bin", "contacts 1105": "",
		"contacts 606": "in_bin", "contacts 607": "in_bin", "contacts 608": "in_bin",
		"jobs 701": "", "jobs 702": "no_company", "jobs 703": "in_bin", "jobs 704": "in_bin", "jobs 705": "",
		"placements 801": "", "placements 802": "no_start_date", "placements 803": "no_job", "placements 804": "no_job", "placements 805": "in_bin",
		"placements 806": "no_job",
	}, said)
	assert.Equal(t, "2 companies, 2 contacts, 0 jobs, 0 placements", counted(t, tenant.ID), "looking makes nothing")
	assert.NotContains(t, waitingNames(first(a.waiting(admin, url.Values{"entity": {"companies"}}))), "Kilat Express", "nor shows what is in the Bin")

	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, said, leftOut(t, tenant.ID, said), "as the release then leaves them")
}

// A placement put back once its job is live and its company in the Bin: it
// waits for the Bin, not for a job.
func TestJobAdderWaitingListSaysThatAPlacementsLiveJobIsInTheBin(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	placed := waitingOne(t, tenant.ID, "placements", "1502")
	a.leaveOut(admin, placed)
	a.releaseJobAdder(tenant.ID, false)
	res := a.bin(admin, map[string]any{"kind": "company", "id": recordTarget(t, tenant.ID, "companies", "1002")})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	a.putBack(admin, placed)

	said := a.waitingStays(admin, "placements")
	assert.Equal(t, jobadder.InBin, said["placements 1502"], "%v", said)
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, said, leftOut(t, tenant.ID, said), "as the release then leaves it")
}

// The same with a company, a contact and a job left out of Make live: what
// waits with them is kept waiting (held), so that it goes live once they are
// put back.
func TestJobAdderWaitingListSaysWhatStaysWithWhatIsLeftOut(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := a.withSomeInTheBin(admin)
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=100", []string{"1106"}, []string{ // at a company JobAdder only names
		`{"contactId":1106,"firstName":"Farah","lastName":"Aziz","company":{"companyId":1996,"name":"NORTHWIND  Trading Sdn Bhd"}}`})
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=100", []string{"706"}, []string{
		`{"jobId":706,"jobTitle":"Packer","company":{"companyId":1996,"name":"Northwind Trading Sdn Bhd"}}`})
	e.List("placements", "/placements", "/placements?Limit=100&Offset=100", []string{"807", "808"}, []string{
		`{"placementId":807,"job":{"jobId":705},"startDate":"2022-01-03"}`, `{"placementId":808,"job":{"jobId":706},"startDate":"2022-01-03"}`})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	before := a.waitingStays(admin, "companies", "contacts", "jobs", "placements")
	northwind := map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}}
	// Renamed first: what JobAdder gave no record of still gives its old name.
	a.edit(admin, waitingID(t, tenant.ID, "companies", "1001"), setTo("name", "NW Trading Malaysia"))
	res := a.request(http.MethodPost, waitingPath+"/leave-out/check", admin, northwind)
	var with api.JobadderLeaveOutCheck
	res.JSON(&with)
	assert.Equal(t, api.JobadderLeaveOutCheck{Count: 1, Contacts: 3, Jobs: 2, Placements: 3}, with, "also those that only name it")
	a.leaveOut(admin, northwind)
	a.leaveOut(admin, map[string]any{"entity": "contacts", "ids": []string{waitingID(t, tenant.ID, "contacts", "607")}})
	a.leaveOut(admin, map[string]any{"entity": "jobs", "ids": []string{waitingID(t, tenant.ID, "jobs", "705")}})

	want := map[string]string{}
	for key, stays := range before {
		want[key] = stays
	}
	for _, key := range []string{"companies 1001", "contacts 607", "jobs 705"} {
		delete(want, key)
	}
	for _, key := range []string{"contacts 1101", "contacts 1106", "contacts 608", "jobs 701", "jobs 706", "placements 801", "placements 802", "placements 808"} {
		want[key] = jobadder.CompanyLeftOut
	}
	want["placements 807"] = jobadder.JobLeftOut
	want["jobs 704"], want["placements 805"] = "", "" // without their contact, who is in the Bin
	said := a.waitingStays(admin, "companies", "contacts", "jobs", "placements")
	assert.Equal(t, want, said)
	withThem := map[string]int{} // of each kind, those that stay with what is left out
	for key, stays := range said {
		if stays == jobadder.CompanyLeftOut || stays == jobadder.JobLeftOut {
			entity, _, _ := strings.Cut(key, " ")
			withThem[entity]++
		}
	}
	assert.Equal(t, api.JobadderWaitingStaying{Contacts: withThem["contacts"], Jobs: withThem["jobs"], Placements: withThem["placements"],
		Buckets: api.JobadderWaitingBuckets{Unsorted: withThem["contacts"]}}, a.staying(admin), "counted as each says")

	a.releaseJobAdder(tenant.ID, false)
	for key, stays := range said {
		if stays == jobadder.CompanyLeftOut || stays == jobadder.JobLeftOut {
			said[key] = jobadder.Held
		}
	}
	assert.Equal(t, said, leftOut(t, tenant.ID, said), "as the release then leaves them")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM company WHERE tenant_id = $1 AND name ILIKE '%trading%'`, tenant.ID),
		"a company left out is not made by the name its contacts and jobs give")
	l, _ := a.waiting(admin, url.Values{"entity": {"companies"}})
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 1, Jobs: 1}, l.LeftOut, "and what was left out still is")
	assert.Equal(t, api.JobadderWaitingCounts{Contacts: 3, Jobs: 2, Placements: 4}, l.Counts, "with what waits for it")
}

// staying is what stays with the companies and jobs left out.
func (a *testApp) staying(token string) api.JobadderWaitingStaying {
	a.t.Helper()
	res := a.request(http.MethodGet, waitingPath+"/staying", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var s api.JobadderWaitingStaying
	res.JSON(&s)
	return s
}

func first[T, U any](v T, _ U) T { return v }

// The contacts an earlier Make live left out, at companies it dealt with.
func TestJobAdderWaitingListSaysWhatStaysOfTheContactsLeftBehind(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, a.withSomeInTheBin(admin), false)
	require.NoError(t, err)
	a.scoreJobAdderContacts(tenant.ID, false)
	_, err = a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"keep"}})
	require.NoError(t, err)

	said := a.waitingStays(admin, "contacts")
	require.Len(t, said, 7, "all but the contact of the job that went live")
	assert.Equal(t, [3]string{"", "no_company", "in_bin"}, [3]string{said["contacts 1105"], said["contacts 1102"], said["contacts 607"]})
	assert.Empty(t, a.waitingStays(admin, "companies", "jobs", "placements"), "those stayed in the archive then, or are live")
	a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, said, leftOut(t, tenant.ID, said))
}

func TestJobAdderWaitingListForgetsACandidateDeletedForGood(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := syntheticJobAdder()
	e.List("jobs", "/jobs", "/jobs?Limit=100&Offset=0", []string{"1401"}, []string{`{"jobId":1401,"jobTitle":"Warehouse Manager","company":{"companyId":1002,"name":"Bluewater Logistics"}}`})
	e.List("placements", "/placements", "/placements?Limit=100&Offset=0", []string{"1501"}, []string{
		`{"placementId":1501,"job":{"jobId":1401},"candidate":{"candidateId":7,"firstName":"Aina","lastName":"Rahman","email":"aina.r@mail.example","mobile":"+60 12-555 0007"},` +
			`"startDate":"2016-05-02","summary":"left because of illness"}`})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	find := func(q string) []string {
		l, res := a.waiting(admin, url.Values{"entity": {"placements"}, "q": {q}})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		return waitingNames(l)
	}
	assert.Equal(t, []string{"Aina Rahman"}, find("aina.r@mail"))

	brought := a.bringIn(admin, archivePerson(t, tenant.ID, "7"))
	res := a.bin(admin, map[string]any{"kind": "candidate", "id": brought.CandidateId})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)

	l, res := a.waiting(admin, url.Values{"entity": {"placements"}})
	require.Equal(t, []string{"JobAdder 7"}, waitingNames(l))
	assert.True(t, l.Items[0].Forgotten)
	assert.Equal(t, "Warehouse Manager", l.Items[0].Job.MustGet(), "the placement itself is still there to check")
	details := a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+l.Items[0].Id, admin, nil)
	require.Equal(t, http.StatusOK, details.Status, "%s", details.Body)
	assert.Contains(t, string(details.Body), `"path":["startDate"],"value":"2016-05-02"`)
	for _, theirs := range []string{"Aina", "Rahman", "aina.r@mail.example", "555 0007", "illness"} {
		assert.NotContains(t, string(res.Body), theirs)
		assert.NotContains(t, string(details.Body), theirs)
	}
	assert.Empty(t, find("aina"), "not found by their name")
	assert.Empty(t, find("aina.r@mail"), "nor email")
	assert.Equal(t, []string{"JobAdder 7"}, find("warehouse"), "still found by its job")
}

func TestJobAdderWaitingListShowsNoPayInAnyShape(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	record := `{"placementId":1501,"job":{"jobTitle":"Warehouse Manager"},"startDate":"2016-05-02","charge":70001.5,"clientCharge":{"amount":70002},` +
		`"billing":{"amount":70003},"markup":70004,"onCosts":{"superannuation":70005},"invoiceAmount":70006,"payment":70007,"costToClient":70008,` +
		`"custom":[{"field":{"name":"Placement fee"},"value":70009},{"key":"Salary","value":70010},{"name":"Basic (RM)","value":70011},{"name":"Shift","value":"Night"},` +
		`{"name":"Expected","value":"RM 70,012"}],"customField":{"name":"Commission","value":70013},"summary":"Agreed at RM70,014 a year"}`
	e := syntheticJobAdder()
	e.List("placements", "/placements", "/placements?Limit=100&Offset=0", []string{"1501"}, []string{record})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	// One kept before these words were known has them in its record still.
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE jobadder_record SET record = $2 WHERE tenant_id = $1`, tenant.ID, record)
	require.NoError(t, err)
	l, _ := a.waiting(admin, url.Values{"entity": {"placements"}})
	require.Len(t, l.Items, 1)
	res := a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+l.Items[0].Id, admin, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "Night")
	assert.NotContains(t, withoutIDsAndTimes(string(res.Body)), "7000")
	assert.NotContains(t, withoutIDsAndTimes(string(res.Body)), "7001")
	assert.NotContains(t, string(res.Body), "70,0")
}

// An archive person kept before a word was known to hold pay: it shows with
// their pay only, to those who may see it.
func TestAnArchivePersonsPayInAFieldNamedSinceShowsWithTheirPay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter, api.RoleViewer)
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	aina := archivePerson(t, tenant.ID, "7")
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE jobadder_person SET record = '{"candidateId":7,"custom":[{"name":"Last drawn","value":"70001"}]}' WHERE id = $1`, aina)
	require.NoError(t, err)
	seen := 0
	for role, user := range tenant.Users {
		page, status := a.archivePage(user.Token, aina)
		if status != http.StatusOK {
			continue
		}
		seen++
		for _, f := range page.Fields {
			assert.NotContains(t, f.Value, "70001", "%s", role)
		}
		assert.NotContains(t, page.Record, "70001", "%s", role)
		inPay := false
		if !page.CompensationRestricted {
			for _, f := range page.Compensation.MustGet() {
				inPay = inPay || f.Value == "70001"
			}
		}
		assert.Equal(t, !page.CompensationRestricted, inPay, "%s", role)
	}
	assert.Positive(t, seen)
}

// The list is sorted, searched and paged by keys read from each record when
// it was written, never from every record's JSON on every page: 80,000
// contacts took a minute a page.
func TestJobAdderWaitingListIsReadFromKeysKeptWithEachRecord(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, contactsToTriage(), false)
	require.NoError(t, err)
	l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
	names := waitingNames(l)
	require.Greater(t, len(names), 1)
	last := l.Items[len(names)-1]
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE jobadder_record SET list_name = '', list_words = 'kept words' WHERE id = $1`, last.Id)
	require.NoError(t, err)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.Equal(t, last.Id, l.Items[0].Id, "sorted by the name kept")
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"kept"}})
	assert.Equal(t, []string{last.Name}, waitingNames(l), "searched by the words kept")
}

func TestTheWaitingListsMigrationFillsTheRecordsAlreadyThere(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	admin := testutil.Current.Admin
	_, err := admin.Exec(ctx, `CREATE SCHEMA waiting_list_upgrade;
		CREATE TABLE waiting_list_upgrade.jobadder_record (id text PRIMARY KEY, entity text NOT NULL, record text NOT NULL);
		INSERT INTO waiting_list_upgrade.jobadder_record SELECT 'jar_' || lpad(n::text, 5, '0'), 'contacts',
			'{"contactId":' || n || ',"firstName":"Dana","lastName":"Lim ' || n || '","email":"DANA' || n || '@northwind.example","company":{"companyId":1001}}'
			FROM generate_series(1, 1201) n;
		INSERT INTO waiting_list_upgrade.jobadder_record VALUES
			('jar_a', 'companies', '{"companyId":1001,"name":"Northwind  Trading Sdn Bhd","legalName":"NWT"}'),
			('jar_b', 'jobs', '{"jobId":1401,"jobTitle":"Warehouse Manager","company":{"companyId":1002,"name":"Bluewater"},"dateCreated":"2016-02-01"}'),
			('jar_c', 'placements', '{"job":{"jobId":1401,"company":{"companyId":1002}},"candidate":{"candidateId":7,"firstName":"Zoë"},"startDate":"2016-05-02"}'),
			('jar_d', 'contacts', '{"contactId":9,"firstName":"Mei","summary":"odd \u0000 text"}')`)
	require.NoError(t, err)
	names, err := fs.Glob(db.Migrations(), "*_jobadder_waiting_list.sql")
	require.NoError(t, err)
	require.Len(t, names, 1)
	file, err := fs.ReadFile(db.Migrations(), names[0])
	require.NoError(t, err)
	u, err := url.Parse(testutil.Current.AdminURL)
	require.NoError(t, err)
	q := u.Query()
	q.Set("search_path", "waiting_list_upgrade")
	u.RawQuery = q.Encode()
	require.NoError(t, database.Migrate(ctx, u.String(), fstest.MapFS{names[0]: {Data: file}}))

	keys := func(id string) string {
		return adminText(t, `SELECT concat_ws('|', coalesce(list_date, '-'), list_name, list_words, person_words, coalesce(company_ref, '-'), coalesce(job_ref, '-'), coalesce(person_ref, '-'))
			FROM waiting_list_upgrade.jobadder_record WHERE id = $1`, id)
	}
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM waiting_list_upgrade.jobadder_record WHERE id < 'jar_a' AND (list_name = '' OR company_ref IS NULL) AND $1 = ''`, ""),
		"every batch")
	assert.Equal(t, "-|dana lim 1201|dana lim 1201 dana1201@northwind.example||1001|-|-", keys("jar_01201"))
	assert.Equal(t, "-|northwind trading sdn bhd|northwind trading sdn bhd nwt||-|-|-", keys("jar_a"))
	assert.Equal(t, "2016-02-01||warehouse manager bluewater||1002|-|-", keys("jar_b"))
	assert.Equal(t, "2016-05-02|||zoe|1002|1401|7", keys("jar_c"))
	assert.Equal(t, "-||||-|-|-", keys("jar_d"), "a record jsonb refuses has none")
	_, err = admin.Exec(ctx, `UPDATE waiting_list_upgrade.jobadder_record SET record = '{"firstName":"Arif"}' WHERE id = 'jar_d'`)
	require.NoError(t, err)
	assert.Equal(t, "-|arif|arif||-|-|-", keys("jar_d"), "and one written again is read again")
}
