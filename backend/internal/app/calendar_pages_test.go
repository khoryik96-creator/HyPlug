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

// inPages gives a calendar three events at a time, the last of a page again
// on the next, by links written as Graph may write them.
func inPages(r *http.Request, items []map[string]any) ([]map[string]any, string) {
	slices.SortFunc(items, func(a, b map[string]any) int {
		return strings.Compare(fmt.Sprint(a["id"]), fmt.Sprint(b["id"]))
	})
	at, _ := strconv.Atoi(r.URL.Query().Get("$skip"))
	end := min(at+3, len(items))
	if end == len(items) {
		return items[at:], ""
	}
	return items[at:end], "http://" + r.Host + "/users('0f1e-aaaa')/calendars('default')/calendarView?$skip=" + strconv.Itoa(end-1)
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
