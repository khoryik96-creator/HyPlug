package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const calendarTriesAgain = ", so HyPlug kept the busy times it had. It tries again by itself every few minutes."

func seedOutlookMeetings(f *outlookFixture, n int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	for i := range n {
		start := time.Now().UTC().Add(time.Duration(24*(i+1)) * time.Hour).Truncate(time.Minute)
		id := fmt.Sprintf("meeting-%02d", i)
		f.events[id] = map[string]any{"id": id, "subject": "Northwind Trading Sdn Bhd", "showAs": "busy", "changeKey": "v1",
			"start": map[string]string{"dateTime": start.Format(time.RFC3339), "timeZone": "UTC"}, "end": map[string]string{"dateTime": start.Add(time.Hour).Format(time.RFC3339), "timeZone": "UTC"}}
	}
}

// inPages gives the meetings of the period asked for three at a time, by links
// written as Graph may write them.
func inPages(r *http.Request, items []map[string]any) ([]map[string]any, string) {
	items = inPeriod(r, items)
	q := r.URL.Query()
	at, _ := strconv.Atoi(q.Get("$skip"))
	end := min(at+3, len(items))
	if end == len(items) {
		return items[at:], ""
	}
	q.Set("$skip", strconv.Itoa(end))
	return items[at:end], "http://" + r.Host + "/users('0f1e-aaaa')/calendars('default')/calendarView?" + q.Encode()
}

// inPeriod is the meetings that start in the period asked for, in one order.
func inPeriod(r *http.Request, items []map[string]any) []map[string]any {
	q := r.URL.Query()
	items = slices.DeleteFunc(items, func(e map[string]any) bool {
		at, _ := e["start"].(map[string]string)
		return at != nil && (at["dateTime"] < q.Get("startDateTime") || at["dateTime"] >= q.Get("endDateTime"))
	})
	slices.SortFunc(items, func(a, b map[string]any) int {
		return strings.Compare(fmt.Sprint(a["id"]), fmt.Sprint(b["id"]))
	})
	return items
}

// passingOver is inPages, with one meeting passed over between the pages of the
// whole calendar. A reading of its own day has it.
func passingOver(id string) func(*http.Request, []map[string]any) ([]map[string]any, string) {
	return func(r *http.Request, items []map[string]any) ([]map[string]any, string) {
		from, _ := time.Parse(time.RFC3339, r.URL.Query().Get("startDateTime"))
		to, _ := time.Parse(time.RFC3339, r.URL.Query().Get("endDateTime"))
		if to.Sub(from) > 48*time.Hour {
			items = slices.DeleteFunc(items, func(e map[string]any) bool { return e["id"] == id })
		}
		return inPages(r, items)
	}
}

func busyTimes(t *testing.T, tenant string) (count int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), "SELECT count(*) FROM outlook_busy WHERE tenant_id=$1", tenant).Scan(&count))
	return count
}

func outlookStatus(t *testing.T, a *testApp, token string) (status, message string) {
	t.Helper()
	r := a.request("GET", "/v1/calendar/connection", token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var c api.OutlookConnection
	r.JSON(&c)
	message, _ = c.Error.Get()
	return string(c.Status), message
}

// A calendar of more than one page never synced when Outlook named the
// calendar in its own way in the link to the next page.
func TestACalendarOfManyPagesIsTakenInWhole(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	seedOutlookMeetings(f, 11)
	f.pages = inPages
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	status, message := outlookStatus(t, a, token)
	assert.Equal(t, "ok", status)
	assert.Empty(t, message)
	assert.Equal(t, 11, busyTimes(t, tenant.ID), "each meeting once, to the last page")

	// One the pages passed over, as when another is deleted while they are
	// read, is looked for at its time: it stays busy until it is really gone.
	f.mu.Lock()
	f.pages = passingOver("meeting-05")
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	assert.Equal(t, 11, busyTimes(t, tenant.ID), "still in Outlook")
	f.mu.Lock()
	delete(f.events, "meeting-05")
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	assert.Equal(t, 10, busyTimes(t, tenant.ID), "deleted in Outlook")

	// One in Deleted Items is no longer in the calendar, though its id may
	// still find it: it came back as busy at every refresh.
	f.mu.Lock()
	f.outsideWindow = map[string]bool{"meeting-07": true}
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	assert.Equal(t, 9, busyTimes(t, tenant.ID), "put in Deleted Items")
}

// shiftingPages gives the meetings of the period asked for two at a time, in
// an order that shifts between requests: the second page gives a meeting again
// and passes another over.
func shiftingPages(r *http.Request, items []map[string]any) ([]map[string]any, string) {
	q := r.URL.Query()
	items = inPeriod(r, items)
	switch {
	case len(items) <= 2:
		return items, ""
	case q.Get("$skip") == "":
		q.Set("$skip", "2")
		return items[:2], "http://" + r.Host + r.URL.Path + "?" + q.Encode()
	default:
		return append([]map[string]any{items[1]}, items[3:]...), ""
	}
}

// A meeting given twice was taken for a harmless repeat, while the one passed
// over in its place was deleted here with its busy time, and the page said
// that all was well.
func TestAMeetingOutlooksPagesPassOverKeepsItsBusyTime(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	seedOutlookMeetings(f, 4)
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Equal(t, 4, busyTimes(t, tenant.ID))

	seedOutlookMeetings(f, 5) // and one HyPlug does not know yet
	f.mu.Lock()
	f.pages = shiftingPages
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	status, _ := outlookStatus(t, a, token)
	assert.Equal(t, "ok", status)
	assert.Equal(t, 5, busyTimes(t, tenant.ID), "all of them, the new one too")
}

// A sign-in about to end is renewed before a refresh, which may take three
// minutes: one that ended half-way read as access refused, and the calendar
// stopped until the person pressed Reconnect.
func TestASignInAboutToEndIsRenewedBeforeARefresh(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	seedOutlookMeetings(f, 7)
	f.pages, f.signInLasts = inPages, 170 // seconds: less than a refresh may take
	connectOutlook(t, a, token)
	f.mu.Lock()
	f.endsMidRead = true
	f.mu.Unlock()
	runCoreJobsUntilIdle(t, a, tenant.ID)
	status, message := outlookStatus(t, a, token)
	assert.Equal(t, "ok", status, message)
	assert.Equal(t, 7, busyTimes(t, tenant.ID))
	f.mu.Lock()
	defer f.mu.Unlock()
	assert.Equal(t, 1, f.refreshes, "renewed once")
}

// A refresh that failed says so in plain words, keeps the busy times, tries
// again by itself, and once that works nothing is left of the failure.
func TestAFailedCalendarRefreshSaysSoAndMendsItself(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	seedOutlookMeetings(f, 2)
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Equal(t, 2, busyTimes(t, tenant.ID))

	seedOutlookMeetings(f, 5)
	f.mu.Lock()
	f.brokenPages = true
	f.mu.Unlock()
	runPostponedCalendarJobs(t, a, tenant.ID)
	status, message := outlookStatus(t, a, token)
	assert.Equal(t, "failed", status)
	assert.Equal(t, "Outlook did not give your whole calendar"+calendarTriesAgain, message)
	assert.Equal(t, 2, busyTimes(t, tenant.ID), "the busy times it had")

	f.mu.Lock()
	f.brokenPages = false
	f.mu.Unlock()
	runPostponedCalendarJobs(t, a, tenant.ID) // nobody pressed Refresh
	status, message = outlookStatus(t, a, token)
	assert.Equal(t, "ok", status, "Sync needs attention goes")
	assert.Empty(t, message)
	assert.Equal(t, 5, busyTimes(t, tenant.ID))
}

// A refresh whose time runs out says so as well, and the next one is queued
// (its outcome could not be saved once its time was up).
func TestACalendarRefreshOutOfTimeSaysSo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var payload json.RawMessage
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), "SELECT payload FROM job WHERE tenant_id=$1 AND kind='calendar.refresh' AND status='pending'", tenant.ID).Scan(&payload))
	f.mu.Lock()
	f.hang = true
	f.mu.Unlock()
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	refresh := a.modules.Calendars.OutsideJobHandlers()[api.JobKindCalendarRefresh]
	require.NoError(t, refresh(ctx, jobqueue.Job{TenantID: tenant.ID, Kind: api.JobKindCalendarRefresh, Payload: payload}))
	status, message := outlookStatus(t, a, token)
	assert.Equal(t, "failed", status)
	assert.Equal(t, "Outlook took too long to give your calendar"+calendarTriesAgain, message)
	var queued int
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*) FROM job j JOIN calendar_connection c ON c.tenant_id = j.tenant_id
		WHERE j.tenant_id=$1 AND j.kind='calendar.refresh' AND j.status='pending' AND (j.payload->>'sequence')::int = c.sync_sequence`, tenant.ID).Scan(&queued))
	assert.Equal(t, 1, queued, "the next refresh")
}

// An appointment Outlook would not take says so on its card in plain words.
func TestAnAppointmentOutlookRefusesSaysWhatToDo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	f.mu.Lock()
	f.writeStatus = 400
	f.mu.Unlock()
	r := a.request("POST", "/v1/calendar/events", token, calendarInput(time.Now().UTC().Add(48*time.Hour)))
	require.Equal(t, 201, r.Status, "%s", r.Body)
	var event api.CalendarEvent
	r.JSON(&event)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var why string
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT sync_error FROM calendar_event WHERE id = $1`, event.Id).Scan(&why))
	assert.Equal(t, "Outlook answered with an error (400), so this appointment may not be up to date there. Check it, then send it again.", why)
}
