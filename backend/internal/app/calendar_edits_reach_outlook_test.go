package app_test

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// savedInvite is an invite a recruiter saved on the Calendar page, to add to
// later. Outlook refuses a change to a version it no longer has, and writes a
// Teams meeting's join details under its text.
type savedInvite struct {
	t                 *testing.T
	a                 *testApp
	f                 *outlookFixture
	token, tenant, id string
	colleague         string // another user's token
	start             time.Time
}

func saveInvite(t *testing.T, fields map[string]any) savedInvite {
	t.Helper()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	f := setupOutlook(t, a)
	f.mu.Lock()
	f.strictMatch, f.joinDetails, f.trialJoinURL = true, true, trialJoin
	f.mu.Unlock()
	connectOutlook(t, a, token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	s := savedInvite{t: t, a: a, f: f, token: token, tenant: tenant.ID, colleague: tenant.Users[api.RoleAdmin].Token, start: time.Now().UTC().Add(48 * time.Hour).Truncate(time.Hour)}
	body := map[string]any{"title": "Catch-up with Maju Foods", "notes": "", "startsAt": s.start, "endsAt": s.start.Add(time.Hour)}
	for k, v := range fields {
		body[k] = v
	}
	s.id = createCalendarEvent(t, a, token, body).Id
	runCoreJobsUntilIdle(t, a, tenant.ID)
	return s
}

// list is the calendar around the invite.
func (s savedInvite) list() api.CalendarEventList {
	s.t.Helper()
	var list api.CalendarEventList
	res := s.a.request(http.MethodGet, calendarRange(s.start), s.token, nil)
	require.Equal(s.t, 200, res.Status, "%s", res.Body)
	res.JSON(&list)
	return list
}

func (s savedInvite) read() api.CalendarEvent {
	s.t.Helper()
	for _, e := range s.list().Items {
		if e.Id == s.id {
			return e
		}
	}
	s.t.Fatalf("invite %s is not on the calendar", s.id)
	return api.CalendarEvent{}
}

// form is what the invite's form sends: everything it has, with what was changed in it.
func (s savedInvite) form(e api.CalendarEvent, change map[string]any) map[string]any {
	in := map[string]any{"version": e.Version, "title": e.Title, "notes": e.Notes, "location": e.Location, "startsAt": e.StartsAt, "endsAt": e.EndsAt,
		"timeZone": e.TimeZone, "allDay": e.AllDay, "teams": e.Teams, "attendees": e.Attendees}
	for k, v := range change {
		in[k] = v
	}
	return in
}

// save saves the form without the change being sent yet.
func (s savedInvite) save(change map[string]any) api.CalendarEvent {
	s.t.Helper()
	res := s.a.request(http.MethodPut, "/v1/calendar/events/"+s.id, s.token, s.form(s.read(), change))
	require.Equal(s.t, 200, res.Status, "%s", res.Body)
	var e api.CalendarEvent
	res.JSON(&e)
	return e
}

// edit saves the form and lets the change go to Outlook.
func (s savedInvite) edit(change map[string]any) api.CalendarEvent {
	s.t.Helper()
	s.save(change)
	runCoreJobsUntilIdle(s.t, s.a, s.tenant)
	return s.read()
}

func (s savedInvite) press(action string) api.CalendarEvent {
	s.t.Helper()
	res := s.a.request(http.MethodPost, "/v1/calendar/events/"+s.id+"/"+action, s.token, map[string]any{"version": s.read().Version})
	require.Equal(s.t, 200, res.Status, "%s", res.Body)
	runCoreJobsUntilIdle(s.t, s.a, s.tenant)
	return s.read()
}

func (s savedInvite) refresh() api.CalendarEvent {
	s.t.Helper()
	refreshOutlook(s.t, s.a, s.token, s.tenant)
	return s.read()
}

// inOutlook changes the invite as Outlook has it, which gives it a new version there.
func (s savedInvite) inOutlook(change func(e map[string]any)) {
	s.f.mu.Lock()
	defer s.f.mu.Unlock()
	for id, e := range s.f.events {
		change(e)
		e["changeKey"] = fmt.Sprintf("outlook-%s-%d", id, time.Now().UnixNano())
	}
}

// touched is Outlook giving the invite a new version by itself (its Teams
// details filled in, a reply, a reminder dismissed): nothing of it changed.
func (s savedInvite) touched() { s.inOutlook(func(map[string]any) {}) }

type outlookCopy struct {
	title, place, body string
	people             []string
	online             bool
	start              string
}

// copy is the invite as Outlook has it now.
func (s savedInvite) copy() outlookCopy {
	s.t.Helper()
	s.f.mu.Lock()
	defer s.f.mu.Unlock()
	require.Len(s.t, s.f.events, 1, "one invite in Outlook")
	var out outlookCopy
	for _, e := range s.f.events {
		out.title, _ = e["subject"].(string)
		if place, ok := e["location"].(map[string]any); ok {
			out.place, _ = place["displayName"].(string)
		}
		out.body = bodyOf(e)
		for _, a := range e["attendees"].([]any) {
			out.people = append(out.people, a.(map[string]any)["emailAddress"].(map[string]any)["address"].(string))
		}
		out.online = e["onlineMeeting"] != nil
		out.start, _ = e["start"].(map[string]any)["dateTime"].(string)
	}
	return out
}

func invited(address string) map[string]any { return map[string]any{"email": address} }

func invitedAll(addresses ...string) []any {
	out := make([]any, 0, len(addresses))
	for _, a := range addresses {
		out = append(out, invited(a))
	}
	return out
}

func outlookPlain(at time.Time) string { return at.UTC().Format("2006-01-02T15:04:05") }

// The owner's report of 28 December: a Teams invite saved first, its text
// added later, was empty in Outlook. Text added or changed later goes there,
// above the join details, which stay.
func TestTextAddedLaterToATeamsMeetingReachesOutlook(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"teams": true})
	require.True(t, s.copy().online)

	got := s.edit(map[string]any{"notes": "Agenda: open roles", "notesHtml": "<p>Agenda: <b>open roles</b></p>", "attendees": invitedAll("hr@maju.test")})
	assert.EqualValues(t, "synced", got.SyncStatus, "%v", got.SyncError)
	there := s.copy()
	assert.Contains(t, there.body, "<p>Agenda: <b>open roles</b></p>", "the text reached Outlook")
	assert.Equal(t, 1, strings.Count(there.body, trialJoin), "with the join link still in it")
	assert.Less(t, strings.Index(there.body, "open roles"), strings.Index(there.body, "Microsoft Teams meeting"), "above the join details")
	assert.True(t, there.online, "still a Teams meeting")
	assert.Equal(t, []string{"hr@maju.test"}, there.people, "and the person added later is invited")

	got = s.edit(map[string]any{"notes": "Bring the fee table", "notesHtml": "<p>Bring the fee table</p>"})
	assert.EqualValues(t, "synced", got.SyncStatus)
	there = s.copy()
	assert.Contains(t, there.body, "Bring the fee table")
	assert.NotContains(t, there.body, "open roles", "the text before it is replaced, not kept beside it")
	assert.Equal(t, 1, strings.Count(there.body, trialJoin))
	assert.Equal(t, 2, strings.Count(there.body, underscores), "the join details are kept whole, once")
	assert.True(t, there.online)

	got = s.edit(map[string]any{"notes": "", "notesHtml": ""})
	assert.EqualValues(t, "synced", got.SyncStatus)
	there = s.copy()
	assert.NotContains(t, there.body, "fee table", "taken out in HyPlug, taken out in Outlook")
	assert.Contains(t, there.body, trialJoin)
	assert.True(t, there.online)
}

// Plain notes are written as they are typed: nothing in them is read as HTML.
func TestPlainTextAddedLaterToATeamsMeetingIsWrittenAsTyped(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"teams": true, "notes": "First <draft>"})
	s.edit(map[string]any{"notes": "Fees < 20% & no <b>bold</b>\nSecond line"})
	there := s.copy()
	assert.Contains(t, there.body, "Fees &lt; 20% &amp; no &lt;b&gt;bold&lt;/b&gt;<br>Second line")
	assert.NotContains(t, there.body, "draft")
	assert.True(t, there.online)
}

// The owner's other report: people added after the first save were never
// invited. Outlook gives an invite a new version by itself soon after it is
// saved; HyPlug's next change was refused for it and never sent.
func TestAnEditAfterOutlookTouchedTheInviteStillReachesIt(t *testing.T) {
	t.Parallel()
	for _, teams := range []bool{false, true} {
		t.Run(fmt.Sprintf("teams=%v", teams), func(t *testing.T) {
			t.Parallel()
			s := saveInvite(t, map[string]any{"teams": teams})
			s.touched()
			later := s.start.Add(2 * time.Hour)
			got := s.edit(map[string]any{"title": "Fees with Maju Foods", "location": "Level 12", "startsAt": later, "endsAt": later.Add(time.Hour),
				"notes": "Agenda", "notesHtml": "<p>Agenda</p>", "attendees": invitedAll("hr@maju.test", "boss@maju.test")})
			assert.EqualValues(t, "synced", got.SyncStatus, "%v", got.SyncError)
			there := s.copy()
			assert.Equal(t, "Fees with Maju Foods", there.title)
			assert.Equal(t, "Level 12", there.place)
			assert.Equal(t, outlookPlain(later), there.start)
			assert.ElementsMatch(t, []string{"hr@maju.test", "boss@maju.test"}, there.people)
			assert.Contains(t, there.body, "<p>Agenda</p>")
			assert.Equal(t, teams, there.online)
			assert.Equal(t, "Fees with Maju Foods", got.Title)
			assert.Len(t, got.Attendees, 2)
		})
	}
}

// Changed in Outlook and in HyPlug since they last agreed: each keeps what it
// changed, person by person, and HyPlug shows Outlook's part at once.
func TestWhatOutlookChangedMeanwhileIsKeptBesideHyPlugsEdit(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"attendees": invitedAll("hr@maju.test", "boss@maju.test"), "notes": "Agenda", "notesHtml": "<p><b>Agenda</b></p>"})
	s.inOutlook(func(e map[string]any) {
		e["subject"] = "Renamed in Outlook"
		e["location"] = map[string]any{"displayName": "Level 3"}
		e["attendees"] = append(e["attendees"].([]any), outlookAttendee("added.in.outlook@example.test", "required"))
	})
	later := s.start.Add(3 * time.Hour)
	// boss@ is taken off and finance@ added in HyPlug, whose form still has the old title and place.
	got := s.edit(map[string]any{"startsAt": later, "endsAt": later.Add(time.Hour), "attendees": invitedAll("hr@maju.test", "finance@maju.test")})
	assert.EqualValues(t, "synced", got.SyncStatus, "%v", got.SyncError)
	there := s.copy()
	assert.Equal(t, "Renamed in Outlook", there.title, "HyPlug did not change the title")
	assert.Equal(t, "Level 3", there.place)
	assert.Equal(t, outlookPlain(later), there.start, "HyPlug's new time is there")
	assert.ElementsMatch(t, []string{"hr@maju.test", "finance@maju.test", "added.in.outlook@example.test"}, there.people)
	assert.Contains(t, there.body, "<b>Agenda</b>")

	assert.Equal(t, "Renamed in Outlook", got.Title, "HyPlug shows what Outlook changed")
	assert.Equal(t, "Level 3", got.Location)
	assert.True(t, later.Equal(got.StartsAt))
	assert.ElementsMatch(t, []string{"hr@maju.test", "finance@maju.test", "added.in.outlook@example.test"}, emailsOf(got))
	assert.Equal(t, "<p><b>Agenda</b></p>", orEmpty(got.NotesHtml), "and its own formatted text")

	patches := s.f.patches
	got = s.refresh()
	assert.EqualValues(t, "synced", got.SyncStatus)
	assert.Equal(t, patches, s.f.patches, "nothing more is sent")
}

// The same field changed on both sides: what was saved in HyPlug goes to Outlook.
func TestHyPlugsSavedEditWinsOverTheSameFieldInOutlook(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"notes": "Agenda"})
	s.inOutlook(func(e map[string]any) {
		e["subject"] = "Renamed in Outlook"
		e["body"] = map[string]any{"contentType": "text", "content": "Typed in Outlook"}
		moveInOutlook(s.start.Add(5*time.Hour), s.start.Add(6*time.Hour))(e)
	})
	later := s.start.Add(time.Hour)
	got := s.edit(map[string]any{"title": "Renamed in HyPlug", "notes": "Typed in HyPlug", "startsAt": later, "endsAt": later.Add(time.Hour)})
	assert.EqualValues(t, "synced", got.SyncStatus, "%v", got.SyncError)
	there := s.copy()
	assert.Equal(t, "Renamed in HyPlug", there.title)
	assert.Equal(t, "Typed in HyPlug", there.body)
	assert.Equal(t, outlookPlain(later), there.start)
	assert.Equal(t, "Renamed in HyPlug", got.Title)
	assert.Equal(t, "Typed in HyPlug", got.Notes)
	assert.True(t, later.Equal(got.StartsAt))
}

// The join details Outlook writes under a Teams meeting's text are no change
// of the text: HyPlug keeps its own, formatted, and an open form still saves.
func TestOutlooksJoinDetailsLeaveTheFormattedTextAsItIs(t *testing.T) {
	t.Parallel()
	s := saveInvite(t, map[string]any{"title": "Catch-up", "notes": "Agenda: open roles", "notesHtml": "<p>Agenda: <b>open roles</b></p>"})
	open := s.read() // the form is open from here on
	s.inOutlook(func(e map[string]any) {
		e["location"] = map[string]any{"displayName": "Microsoft Teams Meeting"}
		s.f.makeOnline(e)
	})
	_, err := testutil.Current.Admin.Exec(t.Context(), "UPDATE calendar_event SET teams=true WHERE id=$1", s.id) // asked for with the first save, there only later
	require.NoError(t, err)
	got := s.refresh()
	assert.Equal(t, "<p>Agenda: <b>open roles</b></p>", orEmpty(got.NotesHtml), "still formatted")
	assert.Equal(t, "Agenda: open roles", got.Notes, "without the join details in the text")
	assert.Equal(t, trialJoin, orEmpty(got.JoinUrl), "the join link is taken")

	in := s.form(open, map[string]any{"attendees": invitedAll("hr@maju.test"), "teams": true})
	res := s.a.request(http.MethodPut, "/v1/calendar/events/"+s.id, s.token, in)
	require.Equal(t, 200, res.Status, "the form opened before still saves: %s", res.Body)
	runCoreJobsUntilIdle(t, s.a, s.tenant)
	there := s.copy()
	assert.Equal(t, []string{"hr@maju.test"}, there.people)
	assert.Contains(t, there.body, "<b>open roles</b>")
	assert.True(t, there.online)

	// Text typed in Outlook above the join details is taken, without them.
	s.inOutlook(func(e map[string]any) {
		e["body"] = map[string]any{"contentType": "html", "content": "<html><body><p>Typed in Outlook</p>" + strings.Replace(teamsBlock, "JOIN", trialJoin, 1) + "</body></html>"}
	})
	got = s.refresh()
	assert.Equal(t, "Typed in Outlook", got.Notes)
	assert.True(t, got.NotesHtml.IsNull())
}
