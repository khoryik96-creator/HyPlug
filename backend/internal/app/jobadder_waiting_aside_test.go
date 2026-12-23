package app_test

// Settings › JobAdder import's Waiting list: leaving records out of Make
// live (one, some, all that match) and putting them back, all or none, with
// what stays with them said first; who may, and what is kept of it. What a
// release then does is in jobadder_waiting_release_test.go. Made-up data only.

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const waitingPath = "/v1/jobadder/transfer/waiting"

// waitingID is a waiting (or left out) record's id, by its JobAdder id.
func waitingID(t *testing.T, tenantID, entity, jobadderID string) string {
	t.Helper()
	return adminText(t, `SELECT id FROM jobadder_record WHERE tenant_id = $1 AND entity = $2 AND jobadder_id = $3`, tenantID, entity, jobadderID)
}

func (a *testApp) leaveOut(token string, body map[string]any) api.JobadderWaitingChange {
	a.t.Helper()
	return a.asideChange(token, "/leave-out", body)
}

func (a *testApp) putBack(token string, body map[string]any) api.JobadderWaitingChange {
	a.t.Helper()
	return a.asideChange(token, "/put-back", body)
}

func (a *testApp) asideChange(token, path string, body map[string]any) api.JobadderWaitingChange {
	a.t.Helper()
	res := a.request(http.MethodPost, waitingPath+path, token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var c api.JobadderWaitingChange
	res.JSON(&c)
	return c
}

// waitingAudits are the changes to a company's Waiting list as audited, the oldest first.
func waitingAudits(t *testing.T, tenantID string) []string {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT action || ' ' || entity_type || ' ' || coalesce(changes::text, '')
		FROM audit_log WHERE tenant_id = $1 AND action LIKE 'jobadder.waiting_%' ORDER BY id`, tenantID)
	require.NoError(t, err)
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var s string
		require.NoError(t, rows.Scan(&s))
		out = append(out, s)
	}
	require.NoError(t, rows.Err())
	return out
}

func TestAJobAdderCompanyLeftOutOfMakeLiveAndPutBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	e := waitingAccount()
	e.Invoices("1401", `{"invoiceId":1,"invoiceNumber":"INV-1001","invoiceDate":"2016-05-16","amount":24680.13,"currency":"MYR"}`)
	_, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	bluewater := waitingID(t, tenant.ID, "companies", "1002")

	// What goes with it is said before.
	res := a.request(http.MethodPost, waitingPath+"/leave-out/check", admin, map[string]any{"entity": "companies", "ids": []string{bluewater, bluewater}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var with api.JobadderLeaveOutCheck
	res.JSON(&with)
	assert.Equal(t, api.JobadderLeaveOutCheck{Count: 1, Contacts: 53, Jobs: 1, Placements: 1, Invoices: 1}, with)
	l, _ := a.waiting(admin, url.Values{"entity": {"companies"}})
	assert.Equal(t, 2, l.Counts.Companies, "asking changes nothing")

	done := a.leaveOut(admin, map[string]any{"entity": "companies", "ids": []string{bluewater}})
	assert.Equal(t, 1, done.Count)
	change := done.Change.MustGet()

	// Gone from the list and its count at once, and in the Left out view with who and when.
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}})
	assert.Equal(t, []string{"Northwind Trading Sdn Bhd"}, waitingNames(l))
	assert.Equal(t, 1, l.Matched)
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1, Contacts: 55, Jobs: 1, Placements: 1}, l.Counts, "what hangs off it still waits")
	assert.Equal(t, api.JobadderWaitingCounts{Companies: 1}, l.LeftOut)
	assert.True(t, l.Items[0].LeftOut.IsNull())
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}, "view": {"left_out"}})
	require.Equal(t, []string{"Bluewater Logistics"}, waitingNames(l))
	by := l.Items[0].LeftOut.MustGet()
	assert.Equal(t, "Test admin", by.By.MustGet())
	assert.WithinDuration(t, time.Now(), by.At, 5*time.Minute)
	assert.True(t, l.Items[0].Stays.IsNull(), "nothing to say of what Make live would do with it")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, waitingPath+"/"+bluewater, admin, nil).Status, "it still opens")
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}, "view": {"left_out"}, "q": {"northwind"}})
	assert.Empty(t, l.Items, "searched as the list is")

	// What stays with it says why.
	said := a.waitingStays(admin, "companies", "jobs", "placements")
	assert.Equal(t, map[string]string{"companies 1001": "", "jobs 1401": "company_left_out", "placements 1501": "company_left_out"}, said)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"tan"}})
	assert.Equal(t, api.JobadderWaitingStays("company_left_out"), waitingItem(t, l, "Mei Tan").Stays.MustGet())

	// Undo.
	back := a.putBack(admin, map[string]any{"change": change})
	assert.Equal(t, 1, back.Count)
	assert.True(t, back.Change.IsNull())
	l, _ = a.waiting(admin, url.Values{"entity": {"companies"}})
	assert.Equal(t, []string{"Bluewater Logistics", "Northwind Trading Sdn Bhd"}, waitingNames(l))
	assert.Equal(t, api.JobadderWaitingCounts{}, l.LeftOut)
	again := a.request(http.MethodPost, waitingPath+"/put-back", admin, map[string]any{"change": change})
	require.Equal(t, http.StatusConflict, again.Status)
	assert.Equal(t, "These were already put back.", again.Error().Error.Message)

	// A job keeps its placements and invoices; a contact only leaves their job without them.
	res = a.request(http.MethodPost, waitingPath+"/leave-out/check", admin, map[string]any{"entity": "jobs", "ids": []string{waitingID(t, tenant.ID, "jobs", "1401")}})
	res.JSON(&with)
	assert.Equal(t, api.JobadderLeaveOutCheck{Count: 1, Placements: 1, Invoices: 1}, with)
	mei, arif := waitingID(t, tenant.ID, "contacts", "1103"), waitingID(t, tenant.ID, "contacts", "1102")
	res = a.request(http.MethodPost, waitingPath+"/leave-out/check", admin, map[string]any{"entity": "contacts", "ids": []string{mei, arif}})
	res.JSON(&with)
	assert.Equal(t, api.JobadderLeaveOutCheck{Count: 2, JobsWithoutContact: 1}, with)

	// One entry for each change, with the counts.
	audits := waitingAudits(t, tenant.ID)
	require.Len(t, audits, 2, "%v", audits)
	assert.Contains(t, audits[0], "jobadder.waiting_left_out jobadder_record ")
	for _, s := range []string{`"count": 1`, `"entity": "companies"`, `"contacts": 53`, `"jobs": 1`, `"placements": 1`, `"invoices": 1`} {
		assert.Contains(t, audits[0], s)
	}
	assert.Contains(t, audits[1], "jobadder.waiting_put_back jobadder_leave_out ")

	// With the job's company left out the job stays too: it does not go live without them.
	a.leaveOut(admin, map[string]any{"entity": "companies", "ids": []string{bluewater}})
	res = a.request(http.MethodPost, waitingPath+"/leave-out/check", admin, map[string]any{"entity": "contacts", "ids": []string{mei, arif}})
	res.JSON(&with)
	assert.Equal(t, api.JobadderLeaveOutCheck{Count: 2}, with)
}

func TestAllTheJobAdderRecordsThatMatchAreLeftOutAndPutBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, waitingAccount(), false)
	require.NoError(t, err)
	a.scoreJobAdderContacts(tenant.ID, false)

	match := func(m map[string]any) map[string]any { return map[string]any{"entity": "contacts", "match": m} }
	// Another number matches now than the page showed: refused, and which.
	res := a.request(http.MethodPost, waitingPath+"/leave-out", admin, match(map[string]any{"bucket": "dead", "q": "gone contact", "matched": 51}))
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	refused := res.Error()
	assert.Equal(t, api.ErrorCodeJOBADDERWAITINGCHANGED, refused.Error.Code)
	assert.Equal(t, "The list changed since you looked: 52 match now, not 51. Nothing was changed. Look again, then try again.", refused.Error.Message)
	assert.Equal(t, float64(52), (*refused.Error.Details)["matched"])

	// Every page of them, and no one else.
	done := a.leaveOut(admin, match(map[string]any{"bucket": "dead", "q": "gone contact", "matched": 52}))
	assert.Equal(t, 52, done.Count)
	l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.ElementsMatch(t, []string{"Dana Lim", "Arif Rahman", "Mei Tan"}, waitingNames(l), "only what matched")
	assert.Equal(t, api.JobadderWaitingBuckets{Keep: 1, Check: 1, Moved: 1}, l.Buckets)
	assert.Equal(t, 52, l.LeftOut.Contacts)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "view": {"left_out"}})
	assert.Equal(t, 52, l.Matched)
	assert.Len(t, l.Items, 50)
	assert.Equal(t, api.JobadderWaitingBuckets{Dead: 52}, l.Buckets, "the buckets of the view asked for")

	// Put back by a search of the Left out view, which leaves the others there.
	back := a.putBack(admin, match(map[string]any{"q": "contact 07", "matched": 1}))
	assert.Equal(t, 1, back.Count)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}, "q": {"gone"}})
	require.Equal(t, []string{"Gone Contact 07"}, waitingNames(l))
	assert.Equal(t, api.JobadderContactBucket("dead"), l.Items[0].Bucket.MustGet(), "as sorted before")

	// Undo puts back the rest of that change.
	assert.Equal(t, 51, a.putBack(admin, map[string]any{"change": done.Change.MustGet()}).Count)
	l, _ = a.waiting(admin, url.Values{"entity": {"contacts"}})
	assert.Equal(t, [2]int{55, 0}, [2]int{l.Counts.Contacts, l.LeftOut.Contacts})

	// A search finds a job by its company's name, as the list does.
	assert.Equal(t, 1, a.leaveOut(admin, map[string]any{"entity": "jobs", "match": map[string]any{"q": "bluewater", "matched": 1}}).Count)
	assert.Equal(t, 1, a.leaveOut(admin, map[string]any{"entity": "placements", "match": map[string]any{"q": "aina", "matched": 1}}).Count)

	// One entry a change, with the count and never the search.
	audits := waitingAudits(t, tenant.ID)
	require.Len(t, audits, 5, "%v", audits)
	assert.Contains(t, audits[0], "jobadder_leave_out")
	assert.Contains(t, audits[0], `"count": 52`)
	assert.Contains(t, audits[0], `"bucket": "dead"`)
	assert.Contains(t, audits[0], `"searched": true`)
	for _, s := range audits {
		assert.NotContains(t, strings.ToLower(s), "gone")
		assert.NotContains(t, strings.ToLower(s), "bluewater")
	}
}

func TestChangesToTheJobAdderWaitingListAreAllOrNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, waitingAccount(), false)
	require.NoError(t, err)
	dana, arif, mei := waitingID(t, tenant.ID, "contacts", "1101"), waitingID(t, tenant.ID, "contacts", "1102"), waitingID(t, tenant.ID, "contacts", "1103")
	contacts := func(ids ...string) map[string]any { return map[string]any{"entity": "contacts", "ids": ids} }
	leftOutNow := func() int {
		l, _ := a.waiting(admin, url.Values{"entity": {"contacts"}})
		return l.LeftOut.Contacts
	}

	// One was left out meanwhile by someone else: none is.
	a.leaveOut(admin, contacts(dana))
	res := a.request(http.MethodPost, waitingPath+"/leave-out", admin, contacts(dana, arif, mei))
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	gone := res.Error()
	assert.Equal(t, api.ErrorCodeJOBADDERNOTWAITING, gone.Error.Code)
	assert.Equal(t, "1 of these is not waiting any more: it was made live, left out or cleared since. Nothing was changed. Reload the list and try again.", gone.Error.Message)
	assert.Equal(t, float64(1), (*gone.Error.Details)["count"])
	assert.Equal(t, 1, leftOutNow())
	res = a.request(http.MethodPost, waitingPath+"/put-back", admin, contacts(dana, arif, mei))
	assert.Equal(t, "2 of these are not left out any more. Nothing was changed. Reload the list and try again.", res.Error().Error.Message)
	assert.Equal(t, 1, leftOutNow())

	// Of the kind asked for, and one way of choosing.
	for _, body := range []map[string]any{{"entity": "contacts"}, {"entity": "contacts", "ids": []string{arif}, "match": map[string]any{"matched": 54}},
		{"entity": "jobs", "match": map[string]any{"bucket": "dead", "matched": 1}}} {
		assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, waitingPath+"/leave-out", admin, body).Status, "%v", body)
	}
	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, waitingPath+"/leave-out", admin, map[string]any{"entity": "jobs", "ids": []string{arif}}).Status)

	// Two people at once: one of them does it.
	statuses := make([]int, 6)
	var wg sync.WaitGroup
	for i := range statuses {
		wg.Go(func() {
			statuses[i] = a.request(http.MethodPost, waitingPath+"/leave-out", admin, contacts(arif)).Status
		})
	}
	wg.Wait()
	assert.ElementsMatch(t, []int{200, 409, 409, 409, 409, 409}, statuses)

	// Not while an import, sorting or release runs, or waits to.
	conn, err := testutil.Current.Admin.Acquire(context.Background())
	require.NoError(t, err)
	defer conn.Release()
	_, err = conn.Exec(context.Background(), `SELECT pg_advisory_lock(hashtextextended('hp.jobadder-import:' || $1, 0))`, tenant.ID)
	require.NoError(t, err)
	changes := []*response{
		a.request(http.MethodPost, waitingPath+"/leave-out", admin, contacts(mei)), a.request(http.MethodPost, waitingPath+"/put-back", admin, contacts(dana)),
		a.request(http.MethodPatch, waitingPath+"/"+mei, admin, json.RawMessage(`{"version":0,"set":[{"field":"position","value":"Director"}]}`))}
	_, err = conn.Exec(context.Background(), `SELECT pg_advisory_unlock(hashtextextended('hp.jobadder-import:' || $1, 0))`, tenant.ID)
	require.NoError(t, err)
	run := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "release"})
	require.Equal(t, http.StatusAccepted, run.Status, "%s", run.Body)
	changes = append(changes, a.request(http.MethodPost, waitingPath+"/leave-out", admin, contacts(mei)),
		a.request(http.MethodPatch, waitingPath+"/"+mei, admin, json.RawMessage(`{"version":0,"set":[{"field":"position","value":"Director"}]}`)))
	for i, res := range changes {
		require.Equal(t, http.StatusConflict, res.Status, "%d: %s", i, res.Body)
		assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBUSY, res.Error().Error.Code)
	}
	assert.Equal(t, 2, leftOutNow(), "nothing half done")

	// Only for those who may, and never another company's.
	recruiter := tenant.Users[api.RoleRecruiter].Token
	other := testutil.Current.NewTenant(t, api.RoleAdmin)
	theirs := other.Users[api.RoleAdmin].Token
	for _, c := range []struct {
		method, path string
		body         any
	}{
		{http.MethodPost, "/leave-out/check", contacts(mei)}, {http.MethodPost, "/leave-out", contacts(mei)}, {http.MethodPost, "/put-back", contacts(dana)},
		{http.MethodPatch, "/" + mei, map[string]any{"version": 0, "reset": []string{"email"}}}, {http.MethodGet, "/choices?kind=companies", nil},
	} {
		assert.Equal(t, http.StatusForbidden, a.request(c.method, waitingPath+c.path, recruiter, c.body).Status, c.path)
		res := a.request(c.method, waitingPath+c.path, theirs, c.body)
		assert.Contains(t, []int{http.StatusConflict, http.StatusNotFound, http.StatusOK}, res.Status, c.path)
		assert.NotContains(t, string(res.Body), "Northwind")
		if c.method == http.MethodPatch {
			assert.Equal(t, http.StatusNotFound, res.Status, "not there at all, for them")
		}
	}
	assert.Equal(t, 2, leftOutNow())
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action LIKE 'jobadder.%'`, other.ID), "they changed nothing")
}

// A run being asked for and a change to the list never pass each other: the
// second waits until the first is kept, and then sees it.
func TestAChangeToTheJobAdderWaitingListAndARunTakeTurns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.holdJobAdder(tenant.ID, waitingAccount(), false)
	require.NoError(t, err)
	mei := map[string]any{"entity": "contacts", "ids": []string{waitingID(t, tenant.ID, "contacts", "1103")}}
	// asked is a request made while someone else's change or run (sql) is not kept yet: it waits for that.
	asked := func(path string, body map[string]any, sql ...string) *response {
		ctx := context.Background()
		tx, err := testutil.Current.Admin.Begin(ctx)
		require.NoError(t, err)
		defer func() { _ = tx.Rollback(ctx) }()
		for _, q := range append([]string{`SELECT pg_advisory_xact_lock(hashtextextended('hp.jobadder-waiting:' || $1, 0))`}, sql...) {
			_, err = tx.Exec(ctx, q, tenant.ID)
			require.NoError(t, err)
		}
		done := make(chan *response, 1)
		go func() { done <- a.request(http.MethodPost, path, admin, body) }()
		select {
		case res := <-done:
			assert.Fail(t, "it did not wait", "%s: %d %s", path, res.Status, res.Body)
			return res
		case <-time.After(400 * time.Millisecond):
		}
		require.NoError(t, tx.Commit(ctx))
		return <-done
	}

	res := asked(waitingPath+"/leave-out", mei)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	runs := "/v1/jobadder/transfer/runs"
	run := asked(runs, map[string]any{"action": "release"})
	require.Equal(t, http.StatusAccepted, run.Status, "%s", run.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Empty(t, recordTarget(t, tenant.ID, "contacts", "1103"), "left out first: not made live")

	res = asked(waitingPath+"/put-back", mei, `INSERT INTO jobadder_transfer_run (tenant_id, action, started_by) VALUES ($1, 'release', 'usr_x')`)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBUSY, res.Error().Error.Code, "a run asked for meanwhile is seen")
}
