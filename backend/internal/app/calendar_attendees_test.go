package app_test

// An invite's attendee box remembers people as Outlook does: those on your
// own appointments, most invited first, by part of an address or a name;
// never someone else's calendar, nor your own address.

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

func calendarAttendees(t *testing.T, a *testApp, token, q string) []api.CalendarPerson {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/calendar/attendees?q="+url.QueryEscape(q), token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.CalendarPeople
	res.JSON(&out)
	return out.Items
}

func peopleOf(items []api.CalendarPerson) []string {
	out := []string{}
	for _, p := range items {
		name := ""
		if p.Name.IsSpecified() && !p.Name.IsNull() {
			name = p.Name.MustGet()
		}
		out = append(out, p.Email+" "+name)
	}
	return out
}

func TestCalendarAttendeesRemembersThePeopleYouInvite(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	setupOutlook(t, a)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	me := tenant.Users[api.RoleRecruiter].Token
	colleague := tenant.Users[api.RoleAdmin].Token
	connectOutlook(t, a, me)
	start := time.Now().UTC().Truncate(time.Hour)
	invite := func(token, title string, at time.Time, attendees ...map[string]any) {
		in := calendarInput(at)
		people := []any{}
		for _, p := range attendees {
			people = append(people, p)
		}
		in["title"], in["attendees"] = title, people
		res := a.request(http.MethodPost, "/v1/calendar/events", token, in)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	siti := map[string]any{"email": "Siti.Aminah@contohfintech.example", "name": "Siti Aminah"}
	invite(me, "Intake call", start.Add(24*time.Hour), siti, map[string]any{"email": "synthetic-account@example.test"})
	invite(me, "Shortlist review", start.Add(48*time.Hour), siti,
		map[string]any{"email": "farid@majufoods.example", "name": "Farid Hassan", "optional": true})
	invite(me, "Offer call", start.Add(72*time.Hour), map[string]any{"email": "hr@contohfintech.example"})

	assert.Equal(t, []string{"siti.aminah@contohfintech.example Siti Aminah", "hr@contohfintech.example ", "farid@majufoods.example Farid Hassan"},
		peopleOf(calendarAttendees(t, a, me, "")),
		"most invited first, then the latest; optional ones too; in lower case; never your own address")
	assert.Equal(t, []string{"siti.aminah@contohfintech.example Siti Aminah", "hr@contohfintech.example "},
		peopleOf(calendarAttendees(t, a, me, "CONTOH")), "by part of an address, any case")
	assert.Equal(t, []string{"farid@majufoods.example Farid Hassan"}, peopleOf(calendarAttendees(t, a, me, "hass")), "by part of a name")
	assert.Empty(t, calendarAttendees(t, a, me, "nobody"))

	assert.Empty(t, calendarAttendees(t, a, colleague, ""), "a colleague is never offered the people on your calendar")
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	assert.Empty(t, calendarAttendees(t, a, other.Users[api.RoleRecruiter].Token, ""), "nor another company")

	_, err := testutil.Current.Admin.Exec(t.Context(), // an invite from three years ago is forgotten
		`UPDATE calendar_event SET starts_at = starts_at - interval '3 years', ends_at = ends_at - interval '3 years' WHERE title = 'Offer call' AND tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	assert.NotContains(t, peopleOf(calendarAttendees(t, a, me, "")), "hr@contohfintech.example ")
}
