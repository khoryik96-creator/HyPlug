package app_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// tomorrowInKL is the whole of tomorrow in Kuala Lumpur, as an all-day event has it.
func tomorrowInKL(t *testing.T) time.Time {
	t.Helper()
	y, m, d := time.Now().In(kualaLumpur(t)).Date()
	return time.Date(y, m, d+1, 0, 0, 0, 0, kualaLumpur(t))
}

func allDayEvent(day time.Time, free bool) map[string]any {
	return map[string]any{"title": "Dana Lim: Chase for documents", "notes": "A reminder Bola set for you.", "startsAt": day, "endsAt": day.AddDate(0, 0, 1),
		"timeZone": "Asia/Kuala_Lumpur", "allDay": true, "free": free}
}

// A reminder Bola puts on the calendar for a whole day (1.253.11) is there to be
// seen: it takes no booking slot and is no interview clash. A day off made in
// HyPlug still is.
func TestAnAllDayReminderNeverMakesTheRecruiterLookBusy(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	user := tenant.Users[api.RoleRecruiter]
	link := openBookingLink(t, a, user.Token, tenant.ID)
	day := tomorrowInKL(t)
	slots := func() (n int) {
		for _, s := range a.publicBooking(link).Slots {
			if !s.Before(day) && s.Before(day.AddDate(0, 0, 1)) {
				n++
			}
		}
		return n
	}
	before := slots()
	require.NotZero(t, before, "tomorrow is open for bookings")

	reminder := createCalendarEvent(t, a, user.Token, allDayEvent(day, true))
	assert.True(t, reminder.AllDay)
	assert.Equal(t, before, slots(), "a reminder takes no slot")
	scheduleInterview(t, a, user.Token, "Arif", day.Add(10*time.Hour), []string{user.ID}) // 201: no clash

	// Given a time, it is an appointment: busy then.
	timed := allDayEvent(day, true)
	delete(timed, "free")
	timed["startsAt"], timed["endsAt"], timed["allDay"] = day.Add(15*time.Hour), day.Add(16*time.Hour), false
	timed["version"], timed["teams"], timed["attendees"] = reminder.Version, false, []any{}
	free := slots()
	res := a.request(http.MethodPut, "/v1/calendar/events/"+reminder.Id, user.Token, timed)
	require.Equal(t, 200, res.Status, "%s", res.Body)
	assert.Equal(t, free-2, slots(), "3pm and half past are taken")

	createCalendarEvent(t, a, user.Token, allDayEvent(day, false))
	assert.Zero(t, slots(), "a whole day that is not free still blocks it")
}

// In Outlook the all-day reminder is Free too, and stays so through a refresh;
// from then on Outlook's own Show as decides, as a person may change it there.
func TestAnAllDayReminderIsFreeInOutlookAndStaysSo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	day := tomorrowInKL(t)
	event := createCalendarEvent(t, a, token, allDayEvent(day, true))
	runCoreJobsUntilIdle(t, a, tenant.ID)

	inOutlook := func(change func(e map[string]any)) (showAs any) {
		f.mu.Lock()
		defer f.mu.Unlock()
		require.Len(t, f.events, 1)
		for _, e := range f.events {
			if change != nil {
				change(e)
			}
			showAs = e["showAs"]
		}
		return showAs
	}
	busy := func() (n int) {
		require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*) FROM outlook_busy WHERE tenant_id = $1`, tenant.ID).Scan(&n))
		return n
	}
	edit := func(change map[string]any) {
		body := allDayEvent(day, true)
		delete(body, "free")
		body["teams"], body["attendees"] = false, []any{}
		body["version"], _ = calendarEventState(t, event.Id)
		for k, v := range change {
			body[k] = v
		}
		res := a.request(http.MethodPut, "/v1/calendar/events/"+event.Id, token, body)
		require.Equal(t, 200, res.Status, "%s", res.Body)
	}
	assert.Equal(t, "free", inOutlook(nil), "made as Free")
	assert.Zero(t, busy())

	// Refreshed, also after a change made in Outlook: still free, in both.
	inOutlook(func(e map[string]any) { e["location"], e["changeKey"] = map[string]any{"displayName": "Desk"}, "moved" })
	refreshOutlook(t, a, token, tenant.ID)
	assert.Zero(t, busy())
	edit(map[string]any{"title": "Dana Lim: Chase for documents again"})
	assert.Zero(t, busy(), "changed in HyPlug, on its way to Outlook")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, "free", inOutlook(nil))
	f.mu.Lock()
	assert.NotContains(t, f.lastPatch, "showAs", "said once, when it was made")
	f.mu.Unlock()

	// A person shows it as Busy in Outlook: HyPlug takes that, and never sets it back.
	inOutlook(func(e map[string]any) { e["showAs"], e["changeKey"] = "busy", "busy now" })
	refreshOutlook(t, a, token, tenant.ID)
	assert.Equal(t, 1, busy())
	edit(map[string]any{"title": "Dana Lim: Chase for documents"})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, "busy", inOutlook(nil))

	// Free again there, then given a time in HyPlug: an appointment, so Busy.
	inOutlook(func(e map[string]any) { e["showAs"], e["changeKey"] = "free", "free now" })
	refreshOutlook(t, a, token, tenant.ID)
	assert.Zero(t, busy())
	edit(map[string]any{"startsAt": day.Add(15 * time.Hour), "endsAt": day.Add(16 * time.Hour), "allDay": false})
	assert.Equal(t, 1, busy())
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, "busy", inOutlook(nil))
	refreshOutlook(t, a, token, tenant.ID)
	assert.Equal(t, 1, busy())
}
