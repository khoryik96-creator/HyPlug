package app_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// guests are n people as Outlook lists them.
func guests(n int) []any {
	out := make([]any, n)
	for i := range out {
		out[i] = outlookAttendee(fmt.Sprintf("guest%03d@example.test", i), "required")
	}
	return out
}

// eventsByTitle is what the Calendar page shows of the next twelve days.
func eventsByTitle(t *testing.T, a *testApp, token string) map[string]api.CalendarEvent {
	t.Helper()
	now := time.Now().UTC()
	r := a.request(http.MethodGet, "/v1/calendar/events?from="+now.Format("2006-01-02T15:04:05Z")+"&to="+now.AddDate(0, 0, 12).Format("2006-01-02T15:04:05Z"), token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var list api.CalendarEventList
	r.JSON(&list)
	out := map[string]api.CalendarEvent{}
	for _, e := range list.Items {
		out[e.Title] = e
	}
	return out
}

func busyAt(t *testing.T, tenant string, start time.Time) (n int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), "SELECT count(*) FROM outlook_busy WHERE tenant_id=$1 AND starts_at<$3 AND ends_at>$2", tenant, start, start.Add(time.Hour)).Scan(&n))
	return n
}

// One appointment of no minutes, one with more than 100 people or one whose
// time makes no sense stopped every refresh of the whole calendar for good.
func TestOneOddAppointmentNeverStopsTheRestOfTheCalendar(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	seedOutlookMeetings(f, 7) // one a day, an hour each, "Northwind Trading Sdn Bhd"
	titles := []string{"Reminder", "Turned round", "Town hall", "Dana Lim", "No time", "Mei Tan", "Farah Aziz"}
	at := make([]time.Time, len(titles))
	id := func(i int) string { return fmt.Sprintf("meeting-%02d", i) }
	f.mu.Lock()
	f.pages = inPages
	for i, title := range titles {
		at[i], _ = time.Parse(time.RFC3339, f.events[id(i)]["start"].(map[string]string)["dateTime"])
		f.events[id(i)]["subject"] = title
	}
	f.events[id(4)]["start"], f.events[id(4)]["end"] = map[string]any{"dateTime": "sometime"}, nil // never read before
	f.mu.Unlock()
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assertOK := func(busy int) map[string]api.CalendarEvent {
		t.Helper()
		status, message := outlookStatus(t, a, token)
		assert.Equal(t, "ok", status)
		assert.Empty(t, message, "nothing alarming about the one left out")
		assert.Equal(t, busy, busyTimes(t, tenant.ID))
		return eventsByTitle(t, a, token)
	}
	shown := assertOK(6)
	assert.NotContains(t, shown, "No time")
	assert.Len(t, shown, 6)

	f.mu.Lock()
	f.events[id(0)]["end"] = outlookTime(at[0])                     // no minutes
	f.events[id(1)]["end"] = outlookTime(at[1].Add(-2 * time.Hour)) // ends before it starts
	f.events[id(2)]["attendees"] = guests(150)
	f.events[id(3)]["subject"] = "Dana\x00 Lim" // the database holds no such character
	f.events[id(5)]["start"] = map[string]any{"dateTime": "sometime"}
	f.pages = passingOver(id(5)) // so looked for at the time HyPlug has
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	shown = assertOK(5)
	assert.Len(t, shown, 6, "each is still there")
	reminder := shown["Reminder"]
	assert.True(t, at[0].Equal(reminder.StartsAt), "on the calendar at its time")
	assert.Less(t, reminder.EndsAt.Sub(reminder.StartsAt), time.Minute)
	assert.Zero(t, busyAt(t, tenant.ID, at[0]), "but never busy")
	for _, i := range []int{1, 5} {
		assert.True(t, at[i].Equal(shown[titles[i]].StartsAt), "as HyPlug had it")
		assert.Equal(t, 1, busyAt(t, tenant.ID, at[i]), "and not offered as free")
	}
	assert.Len(t, shown["Town hall"].Attendees, 100, "the first of its people")
	assert.Equal(t, 1, busyAt(t, tenant.ID, at[2]))

	f.mu.Lock() // cancelled or deleted, an odd one goes as any other
	f.events[id(1)]["isCancelled"] = true
	delete(f.events, id(5))
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	shown = assertOK(3)
	assert.NotContains(t, shown, "Turned round")
	assert.NotContains(t, shown, "Mei Tan")
}

// HyPlug's own appointment keeps everyone Outlook has on it, however many, and
// a later change sent from HyPlug never takes one of them off.
func TestHyPlugsOwnAppointmentNeverLosesPeopleAddedInOutlook(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	connectOutlook(t, a, token)
	start := time.Now().UTC().Add(48 * time.Hour).Truncate(time.Hour)
	input := calendarInput(start)
	input["attendees"] = []any{map[string]any{"email": "guest000@example.test"}}
	event := createCalendarEvent(t, a, token, input)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	f.mu.Lock()
	require.Len(t, f.events, 1)
	for _, e := range f.events { // 150 people, one of them with no address HyPlug can read, and no minutes
		e["attendees"] = append(guests(149), outlookAttendee("/O=NORTHWIND/CN=ARIF RAHMAN", "required"))
		e["end"], e["changeKey"] = e["start"], "crowded"
	}
	f.mu.Unlock()
	refreshOutlook(t, a, token, tenant.ID)
	status, message := outlookStatus(t, a, token)
	assert.Equal(t, "ok", status, message)
	event = eventsByTitle(t, a, token)[event.Title]
	assert.Len(t, event.Attendees, 149, "everyone, not a first hundred")
	assert.Zero(t, busyAt(t, tenant.ID, start))

	r := a.request(http.MethodPost, "/v1/calendar/events/"+event.Id+"/retry", token, map[string]any{"version": event.Version})
	require.Equal(t, 200, r.Status, "%s", r.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	f.mu.Lock()
	assert.Zero(t, f.patches, "nothing of it changed in HyPlug, so nobody is mailed")
	for _, e := range f.events {
		assert.Len(t, e["attendees"], 150)
		e["attendees"] = append(guests(40), outlookAttendee("/O=NORTHWIND/CN=ARIF RAHMAN", "required"))
		e["changeKey"] = "smaller"
	}
	f.mu.Unlock()

	// An edit in HyPlug, which knows nothing of the one it cannot read.
	refreshOutlook(t, a, token, tenant.ID)
	event = eventsByTitle(t, a, token)[event.Title]
	require.Len(t, event.Attendees, 40)
	input = map[string]any{"version": event.Version, "title": "Contoh town hall", "notes": event.Notes, "location": event.Location, "startsAt": event.StartsAt,
		"endsAt": event.EndsAt, "timeZone": event.TimeZone, "allDay": event.AllDay, "teams": event.Teams, "attendees": event.Attendees}
	r = a.request(http.MethodPut, "/v1/calendar/events/"+event.Id, token, input)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	f.mu.Lock()
	defer f.mu.Unlock()
	assert.Equal(t, 1, f.patches)
	assert.Equal(t, map[string]any{"subject": "Contoh town hall"}, f.lastPatch, "its people and its time stay as Outlook has them")
	for _, e := range f.events {
		assert.Len(t, e["attendees"], 41)
	}
}
