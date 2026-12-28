package app_test

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Nothing is called sent that is not in Outlook: what did not get there, or
// not all of it, is named on the Calendar page with its reason until it is.

// outlook changes how the stand-in for Outlook behaves.
func (s savedInvite) outlook(change func(f *outlookFixture)) {
	s.f.mu.Lock()
	defer s.f.mu.Unlock()
	change(s.f)
}

func (s savedInvite) writes() (creates, patches int) {
	s.f.mu.Lock()
	defer s.f.mu.Unlock()
	return s.f.creates, s.f.patches
}

// named asserts that the invite is among those not in Outlook, saying why.
func (s savedInvite) named(status, why string) {
	s.t.Helper()
	unsent := s.list().Unsent
	require.Len(s.t, unsent, 1)
	assert.Equal(s.t, s.id, unsent[0].Id)
	assert.EqualValues(s.t, status, unsent[0].SyncStatus)
	assert.Contains(s.t, orEmpty(unsent[0].SyncError), why)
}

// sent asserts that the invite is in Outlook as it is in HyPlug.
func (s savedInvite) sent() {
	s.t.Helper()
	got := s.read()
	assert.EqualValues(s.t, "synced", got.SyncStatus)
	assert.True(s.t, got.SyncError.IsNull(), "%v", got.SyncError)
	assert.Empty(s.t, s.list().Unsent)
}

func TestAnInviteOutlookKeptOnlyPartOfIsNamedUntilAllOfItIsThere(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		loses func(f *outlookFixture, on bool)
		says  string
	}{
		"text":   {func(f *outlookFixture, on bool) { f.dropsText = on }, "Outlook did not keep the text of this invite."},
		"people": {func(f *outlookFixture, on bool) { f.dropsPeople = on }, "nobody was invited"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := saveInvite(t, nil)
			s.sent()
			s.outlook(func(f *outlookFixture) { c.loses(f, true) })
			s.edit(map[string]any{"notes": "Agenda: open roles", "attendees": invitedAll("hr@maju.test")})
			s.named("failed", c.says)

			got := s.refresh()
			s.named("failed", c.says)
			assert.Equal(t, "Agenda: open roles", got.Notes, "what is saved in HyPlug stays")
			assert.Equal(t, []string{"hr@maju.test"}, emailsOf(got))

			s.outlook(func(f *outlookFixture) { c.loses(f, false) })
			s.press("retry")
			s.sent()
			assert.Equal(t, "Agenda: open roles", s.copy().body)
			assert.Equal(t, []string{"hr@maju.test"}, s.copy().people)
		})
	}
}

// Before 1.292.2 a text added to a Teams meeting later stayed in HyPlug, and
// the invite was called sent. An upcoming one is found at the next refresh.
// Its people are mailed only when its owner asks for it; one nobody else is
// invited to mends itself.
func TestAnOlderInviteWithoutItsTextInOutlookIsFound(t *testing.T) {
	t.Parallel()
	for _, people := range []int{0, 1} {
		t.Run(fmt.Sprintf("people=%d", people), func(t *testing.T) {
			t.Parallel()
			s := saveInvite(t, map[string]any{"teams": true, "attendees": invitedAll([]string{"hr@maju.test"}[:people]...)})
			_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE calendar_event SET notes='Agenda: open roles',notes_html='<p>Agenda: <b>open roles</b></p>',
				remote_snapshot=remote_snapshot-'hyplugTextSent' WHERE id=$1`, s.id)
			require.NoError(t, err)
			s.refresh()
			if people > 0 {
				s.named("failed", "Some of this invite's text is not in Outlook.")
				_, patches := s.writes()
				assert.Zero(t, patches, "nobody is mailed by itself")
				s.press("retry")
			}
			s.sent()
			there := s.copy()
			assert.Contains(t, there.body, "<b>open roles</b>")
			assert.Contains(t, there.body, trialJoin)
			assert.True(t, there.online)
			_, patches := s.writes()
			s.refresh()
			_, after := s.writes()
			assert.Equal(t, patches, after, "sent once")
		})
	}
}

// Changed in Outlook without being sent to its people from there.
func TestAnInviteOutlookHoldsAsADraftIsNamedAndSentOn(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test")})
	s.inOutlook(func(e map[string]any) { e["isDraft"] = true })
	s.refresh()
	s.named("failed", "were not sent to its people")
	s.press("retry")
	s.sent()
	s.outlook(func(f *outlookFixture) {
		assert.Equal(t, map[string]any{"subject": "Catch-up with Maju Foods"}, f.lastPatch)
		for _, e := range f.events {
			assert.Equal(t, false, e["isDraft"])
		}
	})

	// Sent from Outlook itself, it is named no more.
	s.inOutlook(func(e map[string]any) { e["isDraft"] = true })
	s.refresh()
	s.named("failed", "were not sent to its people")
	s.inOutlook(func(e map[string]any) { e["isDraft"] = false })
	s.refresh()
	s.sent()
}

func TestCancellingReachesOutlookAfterItTouchedTheInvite(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test")})
	s.touched()
	res := s.a.request(http.MethodPost, "/v1/calendar/events/"+s.id+"/cancel", s.token, map[string]any{"version": s.read().Version})
	require.Equal(t, 200, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(t, s.a, s.tenant)
	s.outlook(func(f *outlookFixture) { assert.Empty(t, f.events, "its people are told") })
	assert.Empty(t, s.list().Unsent)
}

// Deleted or cancelled in Outlook, an invite is not put back by an edit: only
// Send again does that, with a new one.
func TestAnInviteGoneFromOutlookIsMadeAnewOnlyWhenAsked(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		gone func(f *outlookFixture)
		says string
	}{
		"deleted": {func(f *outlookFixture) { clear(f.events) }, "This was deleted in Outlook"},
		"cancelled": {func(f *outlookFixture) {
			for _, e := range f.events {
				e["isCancelled"], e["changeKey"] = true, "off"
			}
		}, "This meeting was cancelled in Outlook"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test")})
			s.outlook(c.gone)
			s.edit(map[string]any{"title": "Fees with Maju Foods"})
			s.named("conflict", c.says)
			creates, _ := s.writes()
			assert.Equal(t, 1, creates)

			s.press("retry")
			s.sent()
			s.refresh()
			s.sent()
			creates, _ = s.writes()
			assert.Equal(t, 2, creates)
			var titles []string
			s.outlook(func(f *outlookFixture) {
				for _, e := range f.events {
					if e["isCancelled"] != true {
						titles = append(titles, e["subject"].(string))
					}
				}
			})
			assert.Equal(t, []string{"Fees with Maju Foods"}, titles)
		})
	}
}

// Saved while the Outlook sign-in had ended: it goes once the person connects
// the same account again, without being asked for.
func TestWhatFailedForWantOfASignInGoesOnceReconnected(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test")})
	s.outlook(func(f *outlookFixture) { f.refusesRenewal = true })
	connectOutlook(t, s.a, s.token) // for a second
	runCoreJobsUntilIdle(t, s.a, s.tenant)
	s.edit(map[string]any{"notes": "Agenda: open roles"})
	s.named("failed", "Your Outlook sign-in has ended.")
	assert.EqualValues(t, "reconnect", s.list().Connection.Status)

	s.outlook(func(f *outlookFixture) { f.refusesRenewal = false })
	connectOutlook(t, s.a, s.token)
	runCoreJobsUntilIdle(t, s.a, s.tenant)
	s.sent()
	assert.Equal(t, "Agenda: open roles", s.copy().body)
	creates, _ := s.writes()
	assert.Equal(t, 1, creates)
}

// Outlook gives an all-day event's days at midnight UTC, and refuses one that
// begins at another hour.
func TestAnAllDayInviteKeepsItsDaysWhenOutlookTouchesIt(t *testing.T) {
	t.Parallel()
	zone, day := kualaLumpur(t), tomorrowInKL(t)
	days := func(from time.Time) (start, end map[string]any) {
		at := func(t time.Time) map[string]any {
			return map[string]any{"dateTime": t.Format(time.DateOnly) + "T00:00:00.0000000", "timeZone": "UTC"}
		}
		return at(from), at(from.AddDate(0, 0, 1))
	}
	s := saveInvite(t, map[string]any{"allDay": true, "timeZone": zone.String(), "startsAt": day, "endsAt": day.AddDate(0, 0, 1)})
	s.start = day
	s.inOutlook(func(e map[string]any) { e["start"], e["end"] = days(day) })
	got := s.refresh()
	assert.True(t, day.Equal(got.StartsAt), "%s", got.StartsAt)
	assert.True(t, day.AddDate(0, 0, 1).Equal(got.EndsAt), "%s", got.EndsAt)

	s.edit(map[string]any{"title": "Career fair"})
	s.sent()
	s.outlook(func(f *outlookFixture) { assert.Equal(t, map[string]any{"subject": "Career fair"}, f.lastPatch) })

	next := day.AddDate(0, 0, 1)
	s.start = next.Add(-time.Hour) // a day in which both are
	s.edit(map[string]any{"startsAt": next, "endsAt": next.AddDate(0, 0, 1)})
	s.sent()
	s.outlook(func(f *outlookFixture) {
		assert.Equal(t, map[string]any{"dateTime": next.Format(time.DateOnly) + "T00:00:00", "timeZone": zone.String()}, f.lastPatch["start"])
		assert.Equal(t, map[string]any{"dateTime": next.AddDate(0, 0, 1).Format(time.DateOnly) + "T00:00:00", "timeZone": zone.String()}, f.lastPatch["end"])
	})
}

// Moved in both while HyPlug's change was on its way, in Outlook last: neither
// is taken without asking.
func TestALaterMoveInOutlookWaitsForThePerson(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test")})
	ours, theirs := s.start.Add(time.Hour), s.start.Add(5*time.Hour)
	s.save(map[string]any{"startsAt": ours, "endsAt": ours.Add(time.Hour)})
	s.inOutlook(func(e map[string]any) {
		moveInOutlook(theirs, theirs.Add(time.Hour))(e)
		e["lastModifiedDateTime"] = time.Now().Add(time.Minute).UTC().Format(time.RFC3339Nano)
	})
	runCoreJobsUntilIdle(t, s.a, s.tenant)
	s.named("conflict", "Its time was changed in both Outlook and HyPlug.")
	assert.Equal(t, outlookTime(theirs)["dateTime"], s.copy().start)
	s.press("retry")
	s.sent()
	assert.Equal(t, outlookPlain(ours), s.copy().start)
}

// An Outlook that is busy is tried again by itself; an invite waiting for it
// for long is named, too.
func TestAnInviteWaitingLongForOutlookIsNamed(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, nil)
	s.outlook(func(f *outlookFixture) { f.writeStatus = 503 })
	got := s.edit(map[string]any{"title": "Fees with Maju Foods"})
	assert.EqualValues(t, "pending", got.SyncStatus)
	assert.Empty(t, s.list().Unsent, "just saved")
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE calendar_event SET updated_at=now()-interval '11 minutes' WHERE id=$1`, s.id)
	require.NoError(t, err)
	s.named("pending", "")
	s.outlook(func(f *outlookFixture) { f.writeStatus = 0 })
	runPostponedCalendarJobs(t, s.a, s.tenant)
	s.sent()
	assert.Equal(t, "Fees with Maju Foods", s.copy().title)
}

// Before 1.292.2 the join details Outlook writes under a Teams meeting's text
// could be taken into its notes: they are no text of the person's to edit.
func TestTeamsDetailsOnceTakenIntoTheNotesAreNotShown(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"teams": true, "notes": "Agenda: open roles"})
	asText := httptest.NewRequest(http.MethodGet, "/", nil)
	asText.Header.Set("Prefer", `outlook.body-content-type="text"`)
	s.outlook(func(f *outlookFixture) {
		for _, e := range f.events {
			_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE calendar_event SET notes=$2,notes_html=NULL WHERE id=$1`, s.id, bodyOf(answered(asText, e)))
			require.NoError(t, err)
		}
	})
	assert.Equal(t, "Agenda: open roles", s.read().Notes)
}

func TestOneEventIsReadByItsOwnerOnly(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"notes": "Agenda: open roles"})
	res := s.a.request(http.MethodGet, "/v1/calendar/events/"+s.id, s.token, nil)
	require.Equal(t, 200, res.Status, "%s", res.Body)
	var got api.CalendarEvent
	res.JSON(&got)
	assert.Equal(t, s.read(), got)
	res = s.a.request(http.MethodGet, "/v1/calendar/events/"+s.id, s.colleague, nil)
	assert.Equal(t, 404, res.Status, "%s", res.Body)
}
