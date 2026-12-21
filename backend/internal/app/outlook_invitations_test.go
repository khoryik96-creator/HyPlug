package app_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// inviteGraph is Microsoft for a mailbox holding a meeting invitation from
// Dana Lim (made-up people and places only), and the calendar it is in.
type inviteGraph struct {
	mu       sync.Mutex
	kind     string         // the message: "request" (default), "cancellation", "response" or "plain"
	event    map[string]any // the meeting as the calendar holds it; nil: no longer there
	expanded int            // invitations read with their meeting
	answers  []inviteAnswer // answers Microsoft took, in order
	status   int            // the answer to an answer, when not 0 (Microsoft refusing, or the meeting gone)
	failRead int            // the answer to reading the meeting, when not 0 (Outlook busy)
	start    time.Time
	calendar *outlookFixture // the calendar's Microsoft, once connected
}

type inviteAnswer struct {
	path string
	body map[string]any
}

const inviteEventID = "evt-northwind-review"

func newInviteGraph() *inviteGraph {
	start := time.Now().UTC().Add(48 * time.Hour).Truncate(time.Hour).Add(30 * time.Minute)
	g := &inviteGraph{start: start}
	g.event = map[string]any{
		"id": inviteEventID, "subject": "Quarterly review with Northwind Trading Sdn Bhd", "start": outlookTime(start), "end": outlookTime(start.Add(time.Hour)),
		"isAllDay": false, "isCancelled": false, "responseRequested": true, "originalStartTimeZone": "Singapore Standard Time",
		"location":       map[string]any{"displayName": "Level 3 Café"},
		"organizer":      map[string]any{"emailAddress": map[string]string{"name": "Dana Lim", "address": "dana.lim@northwind.test"}},
		"responseStatus": map[string]any{"response": "notResponded"}, "showAs": "tentative", "_account": "recruiter",
	}
	return g
}

func (g *inviteGraph) odataType() string {
	switch g.kind {
	case "cancellation":
		return "#microsoft.graph.eventMessage"
	case "response":
		return "#microsoft.graph.eventMessageResponse"
	case "plain":
		return ""
	}
	return "#microsoft.graph.eventMessageRequest"
}

// mail serves the mailbox: the invitation, read as any message and with its meeting.
func (g *inviteGraph) mail(f *outlookMailFixture) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/me/messages/remote-message" || r.Method != http.MethodGet {
			f.serve(w, r)
			return
		}
		g.mu.Lock()
		defer g.mu.Unlock()
		message := map[string]any{
			"subject": "Quarterly review with Northwind Trading Sdn Bhd",
			"body":    map[string]string{"contentType": "html", "content": "<p>Agenda: hiring plan for 2027.</p>"},
			"from":    map[string]any{"emailAddress": map[string]string{"name": "Dana Lim", "address": "dana.lim@northwind.test"}},
		}
		if t := g.odataType(); t != "" {
			message["@odata.type"] = t
		}
		if r.URL.Query().Get("$expand") == "microsoft.graph.eventMessage/event" {
			g.expanded++
			if g.failRead != 0 {
				w.WriteHeader(g.failRead)
				return
			}
			types := map[string]string{"request": "meetingRequest", "cancellation": "meetingCancelled", "response": "meetingAccepted"}
			message["meetingMessageType"] = types[g.kind]
			if g.kind == "" {
				message["meetingMessageType"] = "meetingRequest"
			}
			message["startDateTime"], message["endDateTime"] = outlookTime(g.start), outlookTime(g.start.Add(time.Hour))
			message["location"] = map[string]any{"displayName": "Level 3 Café"}
			if g.event != nil {
				message["event"] = g.event
			}
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(message)
	}
}

// connectInviteCalendar connects the user's Outlook calendar as account
// (its address account@example.test), the meeting in it, answers taken.
func (g *inviteGraph) connectCalendar(t *testing.T, a *testApp, token, account string) {
	t.Helper()
	cal := &outlookFixture{events: map[string]map[string]any{}, account: account}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/me/events/"), "/")
		if r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/me/events/") && len(parts) == 2 {
			var body map[string]any
			_ = json.NewDecoder(r.Body).Decode(&body)
			g.mu.Lock()
			g.answers = append(g.answers, inviteAnswer{path: r.URL.Path, body: body})
			status := g.status
			if g.event != nil && g.event["responseRequested"] == false && body["sendResponse"] != false {
				status = http.StatusBadRequest // as Microsoft: no answer may be sent to a meeting that asked for none
			}
			g.mu.Unlock()
			if status != 0 {
				w.WriteHeader(status)
				return
			}
			responses := map[string]string{"accept": "accepted", "tentativelyAccept": "tentativelyAccepted", "decline": "declined"}
			cal.mu.Lock()
			if e := cal.events[parts[0]]; e != nil {
				e["responseStatus"] = map[string]any{"response": responses[parts[1]]}
			}
			if parts[1] == "decline" { // as Exchange: a declined meeting leaves the calendar
				delete(cal.events, parts[0])
			}
			cal.mu.Unlock()
			if parts[1] == "decline" {
				g.mu.Lock()
				g.event = nil
				g.mu.Unlock()
			}
			w.WriteHeader(http.StatusAccepted)
			return
		}
		cal.serve(w, r)
	}))
	t.Cleanup(server.Close)
	cal.config = calendars.Config{KeysSecret: []byte("synthetic-calendar-key-01234567890123456789"), PublicURL: "http://app.test", HTTP: server.Client(),
		Provider: calendars.Provider{AuthorizeURL: server.URL + "/authorize", TokenURL: server.URL + "/token", GraphURL: server.URL}}
	a.modules.Calendars.ConnectOutlookWith(calendars.Deps{Apps: calendarTestApps{}}, cal.config)
	connectOutlook(t, a, token)
	g.calendar = cal
}

// inviteSetup is a recruiter whose mailbox holds the invitation.
func inviteSetup(t *testing.T) (*testApp, testutil.Tenant, string, *inviteGraph, string) {
	t.Helper()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token := tenant.Users[api.RoleRecruiter].Token
	g := newInviteGraph()
	connectTestOutlook(t, a, token, g.mail(&outlookMailFixture{folder: "inbox"}))
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var mail api.OutlookMailPage
	a.request("GET", "/v1/outlook/mail", token, nil).JSON(&mail)
	require.Len(t, mail.Items, 1)
	return a, tenant, token, g, mail.Items[0].Id
}

func readInvite(t *testing.T, a *testApp, token, id string) api.OutlookMessageBody {
	t.Helper()
	r := a.request("GET", "/v1/outlook/messages/"+id, token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var body api.OutlookMessageBody
	r.JSON(&body)
	return body
}

func answerInvite(a *testApp, token, id, answer, comment string) *response {
	body := map[string]any{"answer": answer}
	if comment != "" {
		body["comment"] = comment
	}
	return a.request("POST", "/v1/outlook/messages/"+id+"/invitation", token, body)
}

func calendarMeetings(t *testing.T, a *testApp, token string, around time.Time) []api.CalendarEvent {
	t.Helper()
	r := a.request(http.MethodGet, "/v1/calendar/events?from="+url.QueryEscape(around.Add(-24*time.Hour).Format(time.RFC3339))+
		"&to="+url.QueryEscape(around.Add(24*time.Hour).Format(time.RFC3339)), token, nil)
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var list api.CalendarEventList
	r.JSON(&list)
	var out []api.CalendarEvent
	for _, e := range list.Items {
		if strings.Contains(e.Title, "Northwind") {
			out = append(out, e)
		}
	}
	return out
}

func TestOutlookMeetingInvitationShowsItsMeetingAndIsAnswered(t *testing.T) {
	t.Parallel()
	a, tenant, token, g, id := inviteSetup(t)

	// The invitation shows its meeting: when, where, who organises it, the answer so far.
	body := readInvite(t, a, token, id)
	meeting := body.Meeting.MustGet()
	assert.Equal(t, api.OutlookMeetingKindRequest, meeting.Kind)
	assert.Equal(t, "Quarterly review with Northwind Trading Sdn Bhd", meeting.Title)
	assert.True(t, meeting.Start.Equal(g.start), "%s", meeting.Start)
	assert.True(t, meeting.End.Equal(g.start.Add(time.Hour)), "%s", meeting.End)
	assert.False(t, meeting.AllDay)
	assert.Equal(t, "Singapore Standard Time", meeting.TimeZone)
	assert.Equal(t, "Level 3 Café", meeting.Location)
	assert.Equal(t, api.OutlookPerson{Name: "Dana Lim", Address: "dana.lim@northwind.test"}, meeting.Organizer.MustGet())
	assert.True(t, meeting.ResponseRequested)
	assert.Equal(t, api.OutlookMeetingResponseNone, meeting.Response)
	assert.True(t, meeting.InCalendar)
	assert.False(t, meeting.Cancelled)
	assert.Contains(t, body.Text, "Agenda", "the message itself still shows")

	// Outlook put the invitation in the calendar; the calendar connection answers it.
	g.connectCalendar(t, a, token, "recruiter")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	g.calendar.mu.Lock()
	g.calendar.events[inviteEventID] = g.event
	g.calendar.mu.Unlock()
	assert.Empty(t, calendarMeetings(t, a, token, g.start), "not refreshed yet")

	r := answerInvite(a, token, id, "accept", "See you there. Arif Rahman")
	require.Equal(t, 200, r.Status, "%s", r.Body)
	var answered api.OutlookMeeting
	r.JSON(&answered)
	assert.Equal(t, api.OutlookMeetingResponseAccepted, answered.Response)
	assert.Equal(t, "Level 3 Café", answered.Location)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Len(t, calendarMeetings(t, a, token, g.start), 1, "the accepted meeting shows in the calendar after the refresh it asked for")

	r = answerInvite(a, token, id, "tentative", "")
	require.Equal(t, 200, r.Status, "%s", r.Body)
	r.JSON(&answered)
	assert.True(t, answered.InCalendar, "a tentative answer can be changed")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Len(t, calendarMeetings(t, a, token, g.start), 1, "answering again never duplicates it")

	// Declined: Outlook takes it out of the calendar, so there is nothing left to answer.
	r = answerInvite(a, token, id, "decline", "Sorry, clashing with an interview.")
	require.Equal(t, 200, r.Status, "%s", r.Body)
	r.JSON(&answered)
	assert.Equal(t, api.OutlookMeetingResponseDeclined, answered.Response)
	assert.False(t, answered.InCalendar, "no Change response after a decline")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Empty(t, calendarMeetings(t, a, token, g.start), "the declined meeting leaves the calendar")
	assert.False(t, readInvite(t, a, token, id).Meeting.MustGet().InCalendar)

	g.mu.Lock()
	require.Len(t, g.answers, 3)
	assert.Equal(t, "/me/events/"+inviteEventID+"/accept", g.answers[0].path)
	assert.Equal(t, map[string]any{"comment": "See you there. Arif Rahman", "sendResponse": true}, g.answers[0].body)
	assert.Equal(t, "/me/events/"+inviteEventID+"/tentativelyAccept", g.answers[1].path)
	assert.Equal(t, map[string]any{"comment": "", "sendResponse": true}, g.answers[1].body)
	assert.Equal(t, "/me/events/"+inviteEventID+"/decline", g.answers[2].path)
	g.mu.Unlock()

	// The audit holds the answer alone: no note, meeting or names.
	var entries string
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(),
		`SELECT string_agg(changes::text, ' ' ORDER BY id) FROM audit_log WHERE tenant_id = $1 AND action = 'outlook.invitation_answered'`, tenant.ID).Scan(&entries))
	for _, answer := range []string{"accepted", "tentative", "declined"} {
		assert.Contains(t, entries, answer)
	}
	for _, secret := range []string{"Arif", "See you", "Sorry", "Northwind", "Dana", "Level 3"} {
		assert.NotContains(t, entries, secret)
	}
}

func TestOutlookMeetingInvitationErrorsSayWhy(t *testing.T) {
	t.Parallel()
	a, tenant, token, g, id := inviteSetup(t)
	code := func(r *response) api.ErrorCode {
		t.Helper()
		return r.Error().Error.Code
	}

	// No calendar connection: it says to connect Outlook in Calendar.
	r := answerInvite(a, token, id, "accept", "")
	assert.Equal(t, 409, r.Status, "%s", r.Body)
	assert.Equal(t, api.ErrorCodeOUTLOOKNOCALENDAR, code(r))
	// No mailbox: as any Outlook Mail action.
	coworker := tenant.Users[api.RoleOwner].Token
	assert.Equal(t, api.ErrorCodeOUTLOOKNOTCONNECTED, code(answerInvite(a, coworker, id, "accept", "")))
	// A note past the limit, an answer Outlook has not.
	assert.Equal(t, 400, answerInvite(a, token, id, "accept", strings.Repeat("x", 1001)).Status)
	assert.Equal(t, 400, answerInvite(a, token, id, "maybe", "").Status)

	g.connectCalendar(t, a, token, "recruiter")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	g.calendar.mu.Lock()
	g.calendar.events[inviteEventID] = g.event
	g.calendar.mu.Unlock()

	// Microsoft refusing, and the meeting gone by the time it is answered.
	g.mu.Lock()
	g.status = http.StatusBadRequest
	g.mu.Unlock()
	r = answerInvite(a, token, id, "accept", "")
	assert.Equal(t, 409, r.Status, "%s", r.Body)
	assert.Equal(t, api.ErrorCodeOUTLOOKMEETINGREFUSED, code(r))
	// No answer from Microsoft: it may have been sent, so it says to check Outlook.
	g.mu.Lock()
	g.status = http.StatusServiceUnavailable
	g.mu.Unlock()
	r = answerInvite(a, token, id, "accept", "")
	assert.Equal(t, 503, r.Status, "%s", r.Body)
	assert.Equal(t, api.ErrorCodeOUTLOOKUNAVAILABLE, code(r))
	assert.Contains(t, r.Error().Error.Message, "did not confirm")
	g.mu.Lock()
	g.status = http.StatusNotFound
	g.mu.Unlock()
	r = answerInvite(a, token, id, "accept", "")
	assert.Equal(t, 410, r.Status, "%s", r.Body)
	assert.Equal(t, api.ErrorCodeOUTLOOKMEETINGGONE, code(r))

	// Cancelled by the organiser, or no longer in the calendar: not sent to Microsoft.
	g.mu.Lock()
	g.status = 0
	g.event["isCancelled"] = true
	asked := len(g.answers)
	g.mu.Unlock()
	assert.True(t, readInvite(t, a, token, id).Meeting.MustGet().Cancelled)
	assert.Equal(t, api.ErrorCodeOUTLOOKMEETINGCANCELLED, code(answerInvite(a, token, id, "accept", "")))
	g.mu.Lock()
	g.event = nil
	g.mu.Unlock()
	assert.False(t, readInvite(t, a, token, id).Meeting.MustGet().InCalendar)
	assert.Equal(t, api.ErrorCodeOUTLOOKMEETINGGONE, code(answerInvite(a, token, id, "accept", "")))
	g.mu.Lock()
	assert.Len(t, g.answers, asked, "neither reached Microsoft")
	g.mu.Unlock()

	// A cancellation shows as one, with nothing to answer.
	g.mu.Lock()
	g.kind, g.event = "cancellation", newInviteGraph().event
	g.event["isCancelled"] = true
	g.mu.Unlock()
	cancelled := readInvite(t, a, token, id).Meeting.MustGet()
	assert.Equal(t, api.OutlookMeetingKindCancellation, cancelled.Kind)
	assert.True(t, cancelled.Cancelled)
	assert.Equal(t, 400, answerInvite(a, token, id, "accept", "").Status)

	// An answer to an invitation, and any other message, show no meeting (and are not read twice).
	for _, kind := range []string{"response", "plain"} {
		g.mu.Lock()
		g.kind = kind
		before := g.expanded
		g.mu.Unlock()
		assert.True(t, readInvite(t, a, token, id).Meeting.IsNull(), kind)
		g.mu.Lock()
		assert.Equal(t, before, g.expanded, kind)
		g.mu.Unlock()
	}
}

func TestOutlookMeetingInvitationNeedsTheMailboxsCalendar(t *testing.T) {
	t.Parallel()
	a, tenant, token, g, id := inviteSetup(t)
	g.connectCalendar(t, a, token, "someone-else")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	r := answerInvite(a, token, id, "accept", "")
	assert.Equal(t, 409, r.Status, "%s", r.Body)
	assert.Equal(t, api.ErrorCodeOUTLOOKNOCALENDAR, r.Error().Error.Code)
	assert.Contains(t, r.Error().Error.Message, "someone-else@example.test")
	g.mu.Lock()
	assert.Empty(t, g.answers, "another account's calendar is never asked")
	g.mu.Unlock()
}

func TestOutlookMeetingInvitationAskingNoAnswersIsAnsweredQuietly(t *testing.T) {
	t.Parallel()
	a, tenant, token, g, id := inviteSetup(t)
	g.connectCalendar(t, a, token, "recruiter")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	g.mu.Lock()
	g.event["responseRequested"] = false // a town hall: the organiser asked for no answers
	g.mu.Unlock()
	g.calendar.mu.Lock()
	g.calendar.events[inviteEventID] = g.event
	g.calendar.mu.Unlock()
	assert.False(t, readInvite(t, a, token, id).Meeting.MustGet().ResponseRequested)

	r := answerInvite(a, token, id, "accept", "Count me in.")
	require.Equal(t, 200, r.Status, "%s", r.Body)
	g.mu.Lock()
	require.Len(t, g.answers, 1)
	assert.Equal(t, map[string]any{"sendResponse": false}, g.answers[0].body, "the calendar changes; nothing is sent to the organiser")
	g.mu.Unlock()
}

func TestOutlookMeetingNotReadIsSaidSoTheMessageIsReadAgain(t *testing.T) {
	t.Parallel()
	a, _, token, g, id := inviteSetup(t)
	assert.Nil(t, readInvite(t, a, token, id).MeetingUnread, "read: nothing to say")
	g.mu.Lock()
	g.failRead = http.StatusBadRequest
	g.mu.Unlock()
	body := readInvite(t, a, token, id)
	assert.True(t, body.Meeting.IsNull())
	require.NotNil(t, body.MeetingUnread, "an invitation whose meeting was not read says so")
	assert.True(t, *body.MeetingUnread)
	assert.Contains(t, body.Text, "Agenda", "the message itself still opens")
	g.mu.Lock()
	g.kind = "plain"
	g.mu.Unlock()
	assert.Nil(t, readInvite(t, a, token, id).MeetingUnread, "any other message is not read for a meeting")
}
