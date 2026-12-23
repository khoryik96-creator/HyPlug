package app_test

// Settings › JobAdder import's Waiting list (1.254.0): the companies,
// contacts, jobs and placements held in the archive until Make live, a kind
// at a time, contacts by bucket with their reasons, searched and paged, one
// record's every field, never a pay or fee value; only for
// jobadder.transfer:manage, and only the company's own. Made-up data only.

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Pay and fee values in the records: never in any answer.
var waitingPay = []string{"24680.13", "98765", "17.35"}

// waitingAccount: two companies, three contacts worth sorting (keep, check,
// moved) and 52 long-gone ones (dead), a job and its placement, with pay.
func waitingAccount() *jobaddertest.Export {
	e := syntheticJobAdder()
	e.Detail("companies", "/companies/{companyId}", "/companies/1001", "1001",
		`{"companyId":1001,"name":"Northwind Trading Sdn Bhd","website":"https://www.northwind.example","industry":{"name":"Wholesale"},`+
			`"primaryAddress":{"city":"Petaling Jaya","state":"Selangor","phone":"03-5555 1001"},"createdAt":"2014-01-01T00:00:00Z"}`)
	e.Detail("companies", "/companies/{companyId}", "/companies/1002", "1002",
		`{"companyId":1002,"name":"Bluewater Logistics","website":"bluewater.example","fee":{"percent":17.35},"createdAt":"2015-06-01T00:00:00Z"}`)
	ids := []string{"1101", "1102", "1103"}
	contacts := []string{
		`{"contactId":1101,"firstName":"Dana","lastName":"Lim","email":"dana.lim@northwind.example","position":"Head of Talent","mobile":"+60 12-555 1101",` +
			`"company":{"companyId":1001},"updatedAt":"2023-11-01T00:00:00Z"}`,
		`{"contactId":1102,"firstName":"Arif","lastName":"Rahman","email":"arif.rahman@gmail.com","company":{"companyId":1001},"updatedAt":"2023-10-01T00:00:00Z"}`,
		`{"contactId":1103,"firstName":"Mei","lastName":"Tan","email":"mei@bluewater-old.nomail.test","company":{"companyId":1002,"name":"Bluewater Logistics"},` +
			`"createdAt":"2015-01-01T00:00:00Z"}`,
	}
	for i := 1; i <= 52; i++ {
		ids = append(ids, fmt.Sprint(1200+i))
		contacts = append(contacts, fmt.Sprintf(`{"contactId":%d,"firstName":"Gone","lastName":"Contact %02d","company":{"companyId":1002},"createdAt":"2010-01-01T00:00:00Z"}`, 1200+i, i))
	}
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", ids, contacts)
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/1401", "1401",
		`{"jobId":1401,"jobTitle":"Warehouse Manager","company":{"companyId":1002},"contact":{"contactId":1103},"status":{"name":"Closed","active":false},`+
			`"salary":{"ratePer":"Year","rate":98765,"currency":"MYR"},"createdAt":"2016-02-01T00:00:00Z"}`)
	e.Detail("placements", "/placements/{placementId}", "/placements/1501", "1501",
		`{"placementId":1501,"job":{"jobId":1401},"candidate":{"candidateId":7},"status":{"name":"Approved"},"startDate":"2016-05-02",`+
			`"fee":{"amount":24680.13,"currency":"MYR"},"createdAt":"2016-04-20T00:00:00Z"}`)
	return e
}

func (a *testApp) waiting(token string, query url.Values) (api.JobadderWaitingList, *response) {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/transfer/waiting?"+query.Encode(), token, nil)
	var l api.JobadderWaitingList
	if res.Status == http.StatusOK {
		res.JSON(&l)
		for _, pay := range waitingPay {
			assert.NotContains(a.t, withoutIDsAndTimes(string(res.Body)), pay, "never a pay or fee value")
		}
	}
	return l, res
}

func waitingNames(l api.JobadderWaitingList) []string {
	out := []string{}
	for _, it := range l.Items {
		out = append(out, it.Name)
	}
	return out
}

func waitingItem(t *testing.T, l api.JobadderWaitingList, name string) api.JobadderWaitingItem {
	t.Helper()
	for _, it := range l.Items {
		if it.Name == name {
			return it
		}
	}
	require.Failf(t, "not listed", "%s in %v", name, waitingNames(l))
	return api.JobadderWaitingItem{}
}

func TestJobAdderWaitingListShowsWhatIsHeld(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, waitingAccount(), false)
	require.NoError(t, err)
	assert.Equal(t, "3", adminText(t, `SELECT count(*)::text FROM jobadder_record_pay WHERE tenant_id = $1`, tenant.ID), "the pay is kept, apart")

	// Each kind, with every kind's count; contacts not sorted yet.
	l, res := a.waiting(admin, url.Values{"entity": {"companies"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 2, Contacts: 55, Jobs: 1, Placements: 1}, l.Counts)
	assert.Equal(t, api.JobadderWaitingBuckets{Unsorted: 55}, l.Buckets)
	assert.Equal(t, []string{"Bluewater Logistics", "Northwind Trading Sdn Bhd"}, waitingNames(l), "by name")
	nw := waitingItem(t, l, "Northwind Trading Sdn Bhd")
	assert.Equal(t, "Wholesale", nw.Industry.MustGet())
	assert.Equal(t, "Petaling Jaya, Selangor", nw.Location.MustGet())
	assert.Equal(t, "https://www.northwind.example", nw.Website.MustGet())
	assert.Equal(t, "03-5555 1001", nw.Phone.MustGet())

	l, _ = a.waiting(admin, url.Values{"entity": {"jobs"}})
	job := waitingItem(t, l, "Warehouse Manager")
	assert.Equal(t, "Bluewater Logistics", job.Company.MustGet(), "its company's name, from the company's record")
	assert.Equal(t, "Closed", job.Status.MustGet())
	assert.Equal(t, "2016-02-01", job.Date.MustGet().Format("2006-01-02"))

	l, _ = a.waiting(admin, url.Values{"entity": {"placements"}})
	pl := waitingItem(t, l, "Aina Rahman")
	assert.Equal(t, "Warehouse Manager", pl.Job.MustGet(), "from its job's record")
	assert.Equal(t, "Bluewater Logistics", pl.Company.MustGet(), "through its job")
	assert.Equal(t, "2016-05-02", pl.Date.MustGet().Format("2006-01-02"))

	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"dana"}})
	dana := waitingItem(t, l, "Dana Lim")
	assert.Equal(t, 1, l.Matched)
	assert.Equal(t, "Northwind Trading Sdn Bhd", dana.Company.MustGet())
	assert.Equal(t, "Head of Talent", dana.Position.MustGet())
	assert.Equal(t, "+60 12-555 1101", dana.Phone.MustGet())
	assert.False(t, dana.Bucket.IsSpecified() && !dana.Bucket.IsNull(), "not sorted yet")
	assert.Empty(t, dana.Reasons)

	// Sorted: by bucket, each with why.
	a.scoreJobAdderContacts(tenant.ID, false)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"keep"}})
	assert.Equal(t, api.JobadderWaitingBuckets{Keep: 1, Check: 1, Moved: 1, Dead: 52}, l.Buckets)
	assert.Equal(t, []string{"Dana Lim"}, waitingNames(l))
	dana = l.Items[0]
	assert.Equal(t, api.JobadderContactBucket("keep"), dana.Bucket.MustGet())
	assert.Contains(t, dana.Reasons, "active in the last 3 years")
	assert.Equal(t, "2023-11-01", dana.LastActive.MustGet().Format("2006-01-02"))
	assert.Equal(t, 0, dana.Jobs.MustGet())

	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"moved"}})
	mei := waitingItem(t, l, "Mei Tan")
	assert.Equal(t, [2]int{1, 1}, [2]int{mei.Jobs.MustGet(), mei.Placements.MustGet()})
	assert.NotEmpty(t, mei.Reasons)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"check"}, "q": {"gmail.com"}})
	assert.Equal(t, []string{"Arif Rahman"}, waitingNames(l), "searched by email")
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"unsorted"}})
	assert.Empty(t, l.Items)

	// Paging: 50 a page.
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"dead"}})
	assert.Equal(t, 52, l.Matched)
	require.Len(t, l.Items, jobadder.WaitingPageSize)
	assert.Equal(t, "Gone Contact 01", l.Items[0].Name)
	assert.Equal(t, 50, l.Next.MustGet())
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"dead"}, "after": {"50"}})
	assert.Equal(t, []string{"Gone Contact 51", "Gone Contact 52"}, waitingNames(l))
	assert.True(t, l.Next.IsNull(), "the end")

	// Search per kind.
	l, _ = a.waiting(admin, url.Values{"entity": {"jobs"}, "q": {"warehouse"}})
	assert.Equal(t, []string{"Warehouse Manager"}, waitingNames(l))
	l, _ = a.waiting(admin, url.Values{"entity": {"jobs"}, "q": {"driver"}})
	assert.Empty(t, l.Items)
	for _, c := range []struct{ entity, q, name string }{ // what the row shows, also when JobAdder gave only its id
		{"jobs", "bluewater", "Warehouse Manager"}, {"placements", "aina", "Aina Rahman"}, {"placements", "warehouse", "Aina Rahman"},
		{"placements", "bluewater rahman", "Aina Rahman"},
	} {
		l, _ = a.waiting(admin, url.Values{"entity": {c.entity}, "q": {c.q}})
		assert.Equal(t, []string{c.name}, waitingNames(l), "%s searched for %q", c.entity, c.q)
	}
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"bluewater logistics"}})
	assert.Empty(t, l.Items, "contacts are searched by name or email")
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}, "q": {"northwind"}})
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, waitingNames(l))
	_, res = a.waiting(admin, url.Values{"entity": {"jobs"}, "bucket": {"keep"}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "only contacts have buckets")

	// Details: every field, never pay or fees.
	for _, it := range []api.JobadderWaitingItem{pl, job, nw} {
		res = a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+it.Id, admin, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var d api.JobadderWaitingRecord
		res.JSON(&d)
		assert.Equal(t, it.Name, d.Item.Name)
		assert.NotEmpty(t, d.Fields)
		for _, f := range d.Fields {
			assert.NotContains(t, []string{"fee", "salary"}, f.Path[0], "pay left out")
		}
		for _, pay := range waitingPay {
			assert.NotContains(t, withoutIDsAndTimes(string(res.Body)), pay)
		}
	}
	res = a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+pl.Id, admin, nil)
	assert.Contains(t, string(res.Body), `"path":["startDate"],"value":"2016-05-02"`)

	// Only for jobadder.transfer:manage.
	_, res = a.waiting(tenant.Users[api.RoleRecruiter].Token, url.Values{"entity": {"contacts"}})
	assert.Equal(t, http.StatusForbidden, res.Status)
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+dana.Id, tenant.Users[api.RoleRecruiter].Token, nil).Status)

	// Another company never sees them.
	other := testutil.Current.NewTenant(t, api.RoleAdmin)
	_, err = a.holdJobAdder(other.ID, contactsToTriage(), false)
	require.NoError(t, err)
	theirs, _ := a.waiting(other.Users[api.RoleAdmin].Token, url.Values{"entity": {"contacts"}})
	assert.Equal(t, 4, theirs.Counts.Contacts)
	assert.NotContains(t, waitingNames(theirs), "Dana Lim")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+dana.Id, other.Users[api.RoleAdmin].Token, nil).Status)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"nurul"}})
	assert.Empty(t, l.Items, "nor do they see the other's")

	// Make live keeps working as before; contacts kept back stay on the list, said so.
	_, err = a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenant.ID, Buckets: []string{"keep", "check"}})
	require.NoError(t, err)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "bucket": {"moved"}})
	assert.Equal(t, api.JobadderWaitingCounts{Contacts: 53}, l.Counts, "the companies, jobs and placements are live")
	mei = waitingItem(t, l, "Mei Tan")
	assert.True(t, mei.KeptBack)
	res = a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+dana.Id, admin, nil)
	assert.Equal(t, http.StatusNotFound, res.Status, "live now: not waiting")
	assert.False(t, strings.Contains(string(res.Body), "Dana"))
}

func TestJobAdderWaitingListTakesRecordsJsonbRefuses(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := syntheticJobAdder()
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=0", []string{"1601", "1602", "1603"}, []string{
		`{"contactId":1601,"firstName":"Wei Ling","lastName":"Ong","summary":"call after 5pm\u0000"}`,
		`{"contactId":1602,"firstName":"Arif","lastName":"Rahman","summary":"odd text \ud800 here"}`,
		`{"contactId":1603,"firstName":"Mei","lastName":"Tan","summary":"likes \ud83d\ude00"}`})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)

	l, res := a.waiting(admin, url.Values{"entity": {"contacts"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.ElementsMatch(t, []string{"Wei Ling Ong", "Arif Rahman", "Mei Tan"}, waitingNames(l), "each listed, read in Go")
	l, res = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"mei"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"Mei Tan"}, waitingNames(l), "a whole surrogate pair is fine for the search")
	res = a.request(http.MethodGet, "/v1/jobadder/transfer/waiting/"+waitingItem(t, l, "Mei Tan").Id, admin, nil)
	assert.Equal(t, http.StatusOK, res.Status)
}
