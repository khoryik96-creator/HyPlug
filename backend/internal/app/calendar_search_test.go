package app_test

// Searching your calendar for invites, past and upcoming: every word typed
// is found in the title, place, notes or a person's name or email; newest
// first; only your own calendar.

import (
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func calendarSearch(t *testing.T, a *testApp, token, q string) (int, api.CalendarEventSearch) {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/calendar/events/search?q="+url.QueryEscape(q), token, nil)
	var out api.CalendarEventSearch
	if res.Status == http.StatusOK {
		res.JSON(&out)
	}
	return res.Status, out
}

func titlesOf(items []api.CalendarEvent) []string {
	out := []string{}
	for _, e := range items {
		out = append(out, e.Title)
	}
	return out
}

func TestCalendarSearchFindsPastAndUpcomingInvitesByAnyWordTyped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	setupOutlook(t, a)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	me := tenant.Users[api.RoleRecruiter].Token
	connectOutlook(t, a, me)
	start := time.Now().UTC().Truncate(time.Hour)
	create := func(title, notes, location string, at time.Time, attendees []any) api.CalendarEvent {
		in := calendarInput(at)
		in["title"], in["notes"], in["location"], in["attendees"] = title, notes, location, attendees
		res := a.request(http.MethodPost, "/v1/calendar/events", me, in)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var e api.CalendarEvent
		res.JSON(&e)
		return e
	}
	create("Contoh Fintech intake call", "Two roles", "Teams", start.Add(48*time.Hour),
		[]any{map[string]any{"email": "siti.aminah@contohfintech.example", "name": "Siti Aminah"}})
	create("Screening call", "Applied for the Contoh role", "Phone", start.Add(24*time.Hour), []any{})
	create("Dentist", "", "Bangsar", start.Add(72*time.Hour), []any{})
	old := create("Contoh kickoff", "", "Office, Kuala Lumpur", start.Add(26*time.Hour), []any{})
	_, err := testutil.Current.Admin.Exec(t.Context(), // kept from months ago, long outside Outlook's window
		`UPDATE calendar_event SET starts_at = starts_at - interval '200 days', ends_at = ends_at - interval '200 days' WHERE id = $1`, old.Id)
	require.NoError(t, err)
	gone := create("Contoh lunch (called off)", "", "", start.Add(30*time.Hour), []any{})
	res := a.request(http.MethodPost, "/v1/calendar/events/"+gone.Id+"/cancel", me, map[string]any{"version": gone.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE calendar_event SET sync_status = 'synced' WHERE id = $1`, gone.Id) // Outlook confirmed it
	require.NoError(t, err)

	status, found := calendarSearch(t, a, me, "contoh")
	require.Equal(t, http.StatusOK, status)
	assert.Equal(t, []string{"Contoh Fintech intake call", "Screening call", "Contoh kickoff"}, titlesOf(found.Items),
		"newest first: by title, by notes, and one from 200 days ago; not the cancelled one")
	assert.False(t, found.More)

	_, found = calendarSearch(t, a, me, "SITI contoh")
	assert.Equal(t, []string{"Contoh Fintech intake call"}, titlesOf(found.Items), "every word: one by a person's name, any case")
	_, found = calendarSearch(t, a, me, "contohfintech.example")
	assert.Equal(t, []string{"Contoh Fintech intake call"}, titlesOf(found.Items), "by a person's email")
	_, found = calendarSearch(t, a, me, "kuala")
	assert.Equal(t, []string{"Contoh kickoff"}, titlesOf(found.Items), "by place")
	_, found = calendarSearch(t, a, me, "%%")
	assert.Empty(t, found.Items, "a wildcard typed is looked for as typed")

	status, _ = calendarSearch(t, a, me, "c")
	assert.Equal(t, http.StatusBadRequest, status, "at least 2 letters")
	status, _ = calendarSearch(t, a, tenant.Users[api.RoleViewer].Token, "contoh")
	assert.Equal(t, http.StatusForbidden, status)
	colleague := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, found = calendarSearch(t, a, colleague.Users[api.RoleRecruiter].Token, "contoh")
	assert.Empty(t, found.Items, "another person's calendar is not searched")
}

func TestCalendarSearchListsFiftyAndSaysThereAreMore(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	me := tenant.Users[api.RoleRecruiter].Token
	start := time.Now().UTC().Truncate(time.Hour).Add(time.Hour)
	for i := range 51 {
		in := calendarInput(start.Add(time.Duration(i) * time.Hour))
		in["title"] = "Weekly catch-up"
		require.Equal(t, http.StatusCreated, a.request(http.MethodPost, "/v1/calendar/events", me, in).Status)
	}
	_, found := calendarSearch(t, a, me, "catch-up")
	assert.Len(t, found.Items, 50)
	assert.True(t, found.More)
}
