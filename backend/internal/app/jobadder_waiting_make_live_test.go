package app_test

// Making live only some of what waits (1.271.0), chosen on the Waiting list:
// what they hang off comes with them, everything else goes on waiting and an
// import held stays held. Made-up data only.

import (
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// makeLiveCheck asks what making some records live would bring in.
func (a *testApp) makeLiveCheck(token string, chosen map[string]any) api.JobadderMakeLiveCheck {
	a.t.Helper()
	r := a.request(http.MethodPost, "/v1/jobadder/transfer/waiting/make-live/check", token, chosen)
	require.Equal(a.t, http.StatusOK, r.Status, "%s", r.Body)
	var c api.JobadderMakeLiveCheck
	r.JSON(&c)
	require.NotNil(a.t, c.StaysWhy)
	return c
}

// staysWhy are the reasons the records chosen would stay, with how many.
func staysWhy(c api.JobadderMakeLiveCheck) map[string]int {
	out := map[string]int{}
	for _, w := range c.StaysWhy {
		out[string(w.Why)] = w.Count
	}
	return out
}

// makeLive makes only some records live, and returns the run once it ended.
func (a *testApp) makeLive(token, tenantID string, chosen map[string]any) api.JobadderTransferRun {
	a.t.Helper()
	r := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", token, map[string]any{"action": "release", "chosen": chosen})
	require.Equal(a.t, http.StatusAccepted, r.Status, "%s", r.Body)
	runCoreJobsUntilIdle(a.t, a, tenantID)
	run := a.transferPage(token).Runs[0]
	require.Equal(a.t, api.JobadderTransferRunStatusDone, run.Status, "%v", run.Error)
	return run
}

func TestOnlyTheChosenJobAdderRecordsAreMadeLive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)

	// A contact: with their company, and nothing else of it.
	arif := map[string]any{"entity": "contacts", "ids": []string{waitingID(t, tenant.ID, "contacts", "1102")}}
	got, two := a.makeLiveCheck(admin, arif), api.JobadderWaitingCounts{Companies: 1, Contacts: 1}
	assert.Equal(t, []any{1, two, two, 0}, []any{got.Count, got.Goes, got.WithAll, got.Stays})
	run := a.makeLive(admin, tenant.ID, arif)
	assert.Equal(t, 2, run.Chosen.MustGet())
	assert.Equal(t, "1|1|0|0|0", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_transfer_run_record WHERE tenant_id = $1`, tenant.ID), "let go of once it ended")
	page := a.transferPage(admin)
	assert.True(t, page.Holding, "the rest is held still")
	l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 1, Jobs: 2, Placements: 2}, l.Counts)

	// What a newer export brings waits too, though one is live.
	newer := twoClients("https://northwind.example")
	newer.List("contacts", "/contacts", "/contacts?Limit=100&Offset=100", []string{"1103"}, []string{
		`{"contactId":1103,"firstName":"Mei","lastName":"Tan","company":{"companyId":1002}}`})
	_, err = a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, "1|1|0|0|0", liveFromJobAdder(t, tenant.ID))

	// A placement: with its job, that one's company and contact.
	dana := map[string]any{"entity": "placements", "match": map[string]any{"q": "warehouse", "matched": 1}}
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 1, Jobs: 1, Placements: 1}, a.makeLiveCheck(admin, dana).Goes)
	a.makeLive(admin, tenant.ID, dana)
	assert.Equal(t, "2|2|1|1|1", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, recordTarget(t, tenant.ID, "contacts", "1101"),
		adminText(t, `SELECT coalesce(contact_id, 'none') FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "1401")))

	// Then everything: the rest, and the hold ends.
	r := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "release"})
	require.Equal(t, http.StatusAccepted, r.Status, "%s", r.Body)
	var everything api.JobadderTransferRun
	r.JSON(&everything)
	assert.True(t, everything.Chosen.IsNull())
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, "2|3|2|2|2", liveFromJobAdder(t, tenant.ID))
	assert.False(t, a.transferPage(admin).Holding)
}

func TestAChosenJobAdderCompanyGoesLiveAloneOrWithAllThatWaitsWithIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := twoClients("https://northwind.example")
	e.List("contacts", "/contacts", "/contacts?Limit=100&Offset=100", []string{"1101", "1105"}, []string{ // one active lately; one sorted as dead: no email, not active for years
		`{"contactId":1101,"firstName":"Dana","lastName":"Lim","email":"dana@northwind.example","company":{"companyId":1001},"updatedAt":"` +
			time.Now().AddDate(0, -1, 0).UTC().Format(time.RFC3339) + `"}`,
		`{"contactId":1105,"firstName":"Old","lastName":"Hand","company":{"companyId":1001},"createdAt":"2001-01-01T00:00:00Z","updatedAt":"2001-01-01T00:00:00Z"}`})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	r := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "score_contacts"})
	require.Equal(t, http.StatusAccepted, r.Status, "%s", r.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Contains(t, "moved dead", adminText(t, `SELECT h.bucket FROM jobadder_contact_health h JOIN jobadder_record r ON r.id = h.record_id
		WHERE r.tenant_id = $1 AND r.jobadder_id = '1105'`, tenant.ID))

	northwind := map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}}
	got := a.makeLiveCheck(admin, northwind)
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1}, got.Goes)
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 1, Jobs: 1, Placements: 1}, got.WithAll, "not the contact sorted as gone")
	all := map[string]any{"entity": "companies", "ids": northwind["ids"], "withAll": true}
	a.makeLive(admin, tenant.ID, all)
	assert.Equal(t, "1|1|1|1|1", liveFromJobAdder(t, tenant.ID))

	bluewater := map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1002")}}
	a.makeLive(admin, tenant.ID, bluewater)
	assert.Equal(t, "2|1|1|1|1", liveFromJobAdder(t, tenant.ID), "the company alone")
}

// More than are read at a time (makeLiveBatch), each still with what it hangs off.
func TestMakingThousandsOfJobAdderRecordsLiveCountsThemAll(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := twoClients("https://northwind.example")
	const more = 1100
	ids, items := make([]string, more), make([]string, more)
	for i := range more {
		company := 1001
		if i >= more-2 { // named by the last ones only
			company = 1003
		}
		ids[i] = strconv.Itoa(20000 + i)
		items[i] = fmt.Sprintf(`{"contactId":%s,"firstName":"Contact","lastName":"No %d","email":"c%d@northwind.example","company":{"companyId":%d}}`, ids[i], i, i, company)
	}
	e.List("contacts", "/contacts", "/contacts?Limit=2000&Offset=100", ids, items)
	e.List("companies", "/companies", "/companies?Limit=100&Offset=100", []string{"1003"}, []string{`{"companyId":1003,"name":"Contoh Freight"}`})
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	got := a.makeLiveCheck(admin, map[string]any{"entity": "contacts", "match": map[string]any{"matched": more + 2}})
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 3, Contacts: more + 2}, got.Goes)
	northwind := map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}}
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: more - 1, Jobs: 1, Placements: 1}, a.makeLiveCheck(admin, northwind).WithAll)
}

func TestChosenJobAdderRecordsThatStayOrAreGoneAreRefused(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, twoClients("https://northwind.example"), false)
	require.NoError(t, err)
	a.leaveOut(admin, map[string]any{"entity": "companies", "ids": []string{waitingID(t, tenant.ID, "companies", "1001")}})
	dana := waitingID(t, tenant.ID, "contacts", "1101")
	chosen := map[string]any{"entity": "contacts", "ids": []string{dana}}
	got := a.makeLiveCheck(admin, chosen)
	assert.Equal(t, []any{1, api.JobadderWaitingCounts{}, api.JobadderWaitingCounts{}, 1}, []any{got.Count, got.Goes, got.WithAll, got.Stays})
	assert.Equal(t, map[string]int{"company_left_out": 1}, staysWhy(got))

	runs := func(body map[string]any, token string) (int, string) {
		r := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", token, body)
		if r.Status == http.StatusAccepted {
			return r.Status, ""
		}
		return r.Status, string(r.Error().Error.Code)
	}
	for name, c := range map[string]struct {
		body   map[string]any
		token  string
		status int
		code   string
	}{
		"nothing would go live": {map[string]any{"action": "release", "chosen": chosen}, admin, http.StatusConflict, "JOBADDER_NOT_WAITING"},
		"left out itself": {map[string]any{"action": "release", "chosen": map[string]any{"entity": "companies",
			"ids": []string{waitingID(t, tenant.ID, "companies", "1001")}}}, admin, http.StatusConflict, "JOBADDER_NOT_WAITING"},
		"another number matches": {map[string]any{"action": "release", "chosen": map[string]any{"entity": "contacts",
			"match": map[string]any{"matched": 7}}}, admin, http.StatusConflict, "JOBADDER_WAITING_CHANGED"},
		"buckets too":   {map[string]any{"action": "release", "buckets": []string{"keep"}, "chosen": chosen}, admin, http.StatusBadRequest, "VALIDATION_FAILED"},
		"not a release": {map[string]any{"action": "score_contacts", "chosen": chosen}, admin, http.StatusBadRequest, "VALIDATION_FAILED"},
		"none":          {map[string]any{"action": "release", "chosen": map[string]any{"entity": "contacts"}}, admin, http.StatusBadRequest, "VALIDATION_FAILED"},
		"a recruiter":   {map[string]any{"action": "release", "chosen": chosen}, tenant.Users[api.RoleRecruiter].Token, http.StatusForbidden, "FORBIDDEN"},
	} {
		status, code := runs(c.body, c.token)
		assert.Equal(t, c.status, status, name)
		assert.Equal(t, c.code, code, name)
	}
	assert.Equal(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID))
}

// The dialog counts what the release then does (1.271.1): what would stay for
// any reason the Waiting list gives is not said to go live, and one that
// stays brings nothing it hangs off with it.
func TestMakingChosenJobAdderRecordsLiveIsSaidAsTheReleaseThenDoesIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, a.withSomeInTheBin(admin), false)
	require.NoError(t, err)
	before := liveFromJobAdder(t, tenant.ID)

	for name, c := range map[string]struct{ entity, id, why string }{
		"a job whose contact is in the Bin":  {"jobs", "704", "in_bin"},
		"a job of no company":                {"jobs", "702", "no_company"},
		"a placement without its start date": {"placements", "802", "no_start_date"},
		"a placement of no job":              {"placements", "803", "no_job"},
		"a contact of no company":            {"contacts", "1102", "no_company"},
	} {
		chosen := map[string]any{"entity": c.entity, "ids": []string{waitingID(t, tenant.ID, c.entity, c.id)}}
		got := a.makeLiveCheck(admin, chosen)
		assert.Equal(t, []any{1, api.JobadderWaitingCounts{}, api.JobadderWaitingCounts{}, 1}, []any{got.Count, got.Goes, got.WithAll, got.Stays}, name)
		assert.Equal(t, map[string]int{c.why: 1}, staysWhy(got), name)
		r := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "release", "chosen": chosen})
		assert.Equal(t, http.StatusConflict, r.Status, name)
		assert.Contains(t, r.Error().Error.Message, "stay in the archive", name)
	}
	assert.Equal(t, before, liveFromJobAdder(t, tenant.ID))

	all := map[string]any{"entity": "placements", "match": map[string]any{"matched": 6}}
	got := a.makeLiveCheck(admin, all)
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 1, Jobs: 1, Placements: 1}, got.Goes, "the one that goes, with what it hangs off")
	assert.Equal(t, map[string]int{"no_start_date": 1, "no_job": 3, "in_bin": 1}, staysWhy(got))
	assert.Equal(t, 5, got.Stays)

	jobs := map[string]any{"entity": "jobs", "match": map[string]any{"matched": 5}}
	got = a.makeLiveCheck(admin, jobs)
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 2, Contacts: 1, Jobs: 2}, got.Goes, "a contact who stays is not brought by a job that goes")
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 2, Contacts: 1, Jobs: 2, Placements: 1}, got.WithAll)
	jobs["withAll"] = true
	run := a.makeLive(admin, tenant.ID, jobs)
	assert.Equal(t, 6, run.Chosen.MustGet())
	assert.Equal(t, "6", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND target_id IS NOT NULL
		AND entity IN ('companies', 'contacts', 'jobs', 'placements')`, tenant.ID), "all that was said to go live went")
}
