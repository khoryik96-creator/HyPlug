package app_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola's reminders on the calendar (1.253.11): one placeholder an offer,
// however often it is asked for, gone with the note it reminds of.

// offeredChat is a chat answer of user's whose offers are these, as Bola made them.
type offeredChat struct {
	a             *testApp
	token, answer string
}

func bolaOffered(t *testing.T, a *testApp, tenant string, user testutil.User, offers ...map[string]any) offeredChat {
	t.Helper()
	actions, err := json.Marshal(offers)
	require.NoError(t, err)
	c := offeredChat{a: a, token: user.Token}
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `INSERT INTO assistant_answer (tenant_id, user_id, subject_type, subject_id, kind, question, status, answer, actions, answered_at)
		VALUES ($1, $2, 'chat', $2, 'question', 'Remind me', 'done', 'I can set that up for you.', $3, now()) RETURNING id`, tenant, user.ID, actions).Scan(&c.answer))
	return c
}

func offerOf(kind, candidateID, text string) map[string]any {
	return map[string]any{"kind": kind, "label": "", "candidateId": candidateID, "text": text, "due": time.Now().AddDate(0, 0, 2).Format(time.DateOnly), "at": "15:00"}
}

func (c offeredChat) post(index int, what string, body map[string]any) *response {
	return c.a.request(http.MethodPost, fmt.Sprintf("/v1/assistant/answers/%s/actions/%d/%s", c.answer, index, what), c.token, body)
}

// placeholderOf is what the card asks for: the reminder's words at 3pm the day after tomorrow.
func placeholderOf(title string) map[string]any {
	at := time.Now().Add(48 * time.Hour).Truncate(time.Hour)
	return map[string]any{"title": title, "notes": "A reminder Bola set for you.\n" + title, "startsAt": at, "endsAt": at.Add(30 * time.Minute),
		"timeZone": "Asia/Kuala_Lumpur", "allDay": false, "free": false, "teams": false, "attendees": []any{}}
}

// remindOf presses Set reminder on offer index, about a candidate: its note, the mark, its placeholder.
func (c offeredChat) remindOf(index int, candidateID, title string) (note api.Note, event map[string]any) {
	t := c.a.t
	t.Helper()
	res := c.a.noteWith(c.token, map[string]any{"subjectType": "candidate", "subjectId": candidateID, "body": title, "reminders": []string{time.Now().AddDate(0, 0, 2).Format(time.DateOnly)}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res.JSON(&note)
	res = c.post(index, "done", map[string]any{"said": "Reminder set", "onCalendar": false, "noteId": note.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	event = placeholderOf(title)
	res = c.post(index, "calendar", map[string]any{"event": event})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	return note, event
}

// onCalendar are the titles on a user's calendar for the week.
func (a *testApp) onCalendar(token string) []string {
	a.t.Helper()
	from := time.Now().Add(-24 * time.Hour).UTC()
	res := a.request(http.MethodGet, "/v1/calendar/events?from="+from.Format("2006-01-02T15:04:05Z")+"&to="+from.AddDate(0, 0, 8).Format("2006-01-02T15:04:05Z"), token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.CalendarEventList
	res.JSON(&list)
	titles := []string{}
	for _, e := range list.Items {
		titles = append(titles, e.Title)
	}
	return titles
}

// calendarRowsWith counts the tenant's calendar rows (and busy times) holding a word anywhere.
func calendarRowsWith(t *testing.T, tenant, word string) (n int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*) FROM calendar_event e WHERE tenant_id = $1 AND strpos(lower(e::text), lower($2)) > 0`, tenant, word).Scan(&n))
	return n
}

func busyRows(t *testing.T, tenant string) (n int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*) FROM outlook_busy WHERE tenant_id = $1`, tenant).Scan(&n))
	return n
}

// The answer to a press can be lost, and a card can be open on two devices:
// asked again, there is still one placeholder, and the answer says it is there.
func TestABolaReminderIsPutOnTheCalendarOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	me := tenant.Users[api.RoleRecruiter]
	dana := a.createCandidate(me.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	c := bolaOffered(t, a, tenant.ID, me, offerOf("remind", dana.Id, "Chase for documents"), offerOf("remind_me", "", "Talk to the team"), offerOf("note", dana.Id, "Met today"))
	saved := func(i int) api.AssistantAction { return a.answers(me.Token, "chat", "me")[0].Actions[i] }

	_, event := c.remindOf(0, dana.Id, "Dana Lim: Chase for documents")
	require.Equal(t, []string{"Dana Lim: Chase for documents"}, a.onCalendar(me.Token))
	assert.Equal(t, "Reminder set", *saved(0).Done)
	assert.True(t, *saved(0).OnCalendar, "marked with the placeholder, not by a second call that can be lost")

	var again sync.WaitGroup
	for range 4 { // a stale card pressed on other devices, at the same moment
		again.Add(1)
		go func() {
			defer again.Done()
			assert.Equal(t, http.StatusOK, c.post(0, "calendar", map[string]any{"event": event}).Status)
		}()
	}
	again.Wait()
	assert.Len(t, a.onCalendar(me.Token), 1, "still one")
	assert.Equal(t, 1, busyRows(t, tenant.ID))

	// Taken off the calendar by hand, then asked for again: back, once.
	var id string
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT id FROM calendar_event WHERE tenant_id = $1`, tenant.ID).Scan(&id))
	res := a.request(http.MethodPost, "/v1/calendar/events/"+id+"/cancel", me.Token, map[string]any{"version": 1})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Empty(t, a.onCalendar(me.Token))
	for range 2 {
		require.Equal(t, http.StatusOK, c.post(0, "calendar", map[string]any{"event": event}).Status)
	}
	assert.Len(t, a.onCalendar(me.Token), 1)

	// The recruiter's own, whose first mark was lost: set, and on the calendar.
	res = c.post(1, "calendar", map[string]any{"event": placeholderOf("Talk to the team")})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "Reminder set", *saved(1).Done)
	assert.True(t, *saved(1).OnCalendar)
	assert.ElementsMatch(t, []string{"Dana Lim: Chase for documents", "Talk to the team"}, a.onCalendar(me.Token))
	assert.Equal(t, http.StatusConflict, c.post(1, "done", map[string]any{"said": "Reminder set", "onCalendar": false}).Status, "never undone by a late mark")

	var entries string
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND (action LIKE 'assistant.%' OR action LIKE 'calendar.%')`, tenant.ID).Scan(&entries))
	assert.Contains(t, entries, `"onCalendar": true`)
	assert.NotContains(t, entries, "documents", "never the words")
}

func TestOnlyYourOwnReminderGoesOnTheCalendarWithItsNote(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	me, admin := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	dana := a.createCandidate(me.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	c := bolaOffered(t, a, tenant.ID, me, offerOf("remind", dana.Id, "Chase for documents"), offerOf("note", dana.Id, "Met today"))
	body := func(more map[string]any) map[string]any {
		out := map[string]any{"event": placeholderOf("Dana Lim: Chase for documents")}
		for k, v := range more {
			out[k] = v
		}
		return out
	}
	note := func(token string) string {
		res := a.noteWith(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Chase for documents"})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var n api.Note
		res.JSON(&n)
		return n.Id
	}
	assert.Equal(t, http.StatusNotFound, c.post(1, "calendar", body(nil)).Status, "a note is no reminder")
	assert.Equal(t, http.StatusNotFound, c.post(4, "calendar", body(nil)).Status, "no such offer")
	assert.Equal(t, http.StatusNotFound, offeredChat{a, admin.Token, c.answer}.post(0, "calendar", body(nil)).Status, "someone else's answer")
	assert.Equal(t, http.StatusBadRequest, c.post(0, "calendar", body(nil)).Status, "nothing would take it off with the candidate")
	assert.Equal(t, http.StatusNotFound, c.post(0, "calendar", body(map[string]any{"noteId": note(admin.Token)})).Status, "someone else's note")
	mine := note(me.Token)
	require.Equal(t, http.StatusOK, c.post(0, "done", map[string]any{"said": "Reminder set", "onCalendar": false, "noteId": mine}).Status)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+mine, me.Token, nil).Status)
	res := c.post(0, "calendar", body(nil))
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "note was deleted")
	assert.Empty(t, a.onCalendar(me.Token))
	assert.False(t, *a.answers(me.Token, "chat", "me")[0].Actions[0].OnCalendar)
}

// Deleting the note deletes its reminder: also the placeholder, whoever deletes it.
func TestADeletedNoteTakesItsReminderOffTheCalendar(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	me := tenant.Users[api.RoleRecruiter]
	dana := a.createCandidate(me.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	c := bolaOffered(t, a, tenant.ID, me, offerOf("remind", dana.Id, "Chase for documents"), offerOf("remind", dana.Id, "Call about the offer"))
	gone, _ := c.remindOf(0, dana.Id, "Dana Lim: Chase for documents")
	c.remindOf(1, dana.Id, "Dana Lim: Call about the offer")
	require.Equal(t, 2, busyRows(t, tenant.ID))

	res := a.request(http.MethodDelete, "/v1/notes/"+gone.Id, tenant.Users[api.RoleAdmin].Token, nil)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"Dana Lim: Call about the offer"}, a.onCalendar(me.Token), "the other note's stays")
	assert.Equal(t, 1, busyRows(t, tenant.ID), "its half hour is free again")
	assert.Zero(t, calendarRowsWith(t, tenant.ID, "documents"), "nothing it said is kept")
}

// A candidate deleted for good is on nobody's calendar, in HyPlug or Outlook:
// also reminders set on a duplicate since merged into them, one Outlook made
// but never confirmed, and one a recruiter changed there. Others' stay.
func TestACandidateDeletedForGoodLeavesNoReminderOnAnyCalendar(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	me, admin := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	f := setupOutlook(t, a)
	connectOutlook(t, a, me.Token)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	mei := a.createCandidate(admin.Token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	twice := a.createCandidate(admin.Token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	arif := a.createCandidate(admin.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	c := bolaOffered(t, a, tenant.ID, me, offerOf("remind", mei.Id, "Chase"), offerOf("remind", twice.Id, "Call"), offerOf("remind", mei.Id, "Meet"), offerOf("remind", arif.Id, "Chase"))
	c.remindOf(0, mei.Id, "Mei Tan: Chase for her notice period")
	c.remindOf(1, twice.Id, "Mei Tan: Call about the offer")
	c.remindOf(3, arif.Id, "Arif Rahman: Chase for documents")
	theirs := bolaOffered(t, a, tenant.ID, admin, offerOf("remind", mei.Id, "Chase"))
	theirs.remindOf(0, mei.Id, "Mei Tan: Ask for her payslips") // no Outlook
	runCoreJobsUntilIdle(t, a, tenant.ID)
	res := a.mergeInto(admin.Token, mei, twice.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	subjects := func() (out []string) {
		f.mu.Lock()
		defer f.mu.Unlock()
		for _, e := range f.events {
			out = append(out, fmt.Sprint(e["subject"]))
		}
		return out
	}
	require.Len(t, subjects(), 3)
	f.mu.Lock()
	for _, e := range f.events { // changed in Outlook since: deleted there all the same
		e["changeKey"], e["location"] = "moved by hand", map[string]any{"displayName": "Client office"}
	}
	f.strictMatch, f.loseCreateAnswer = true, 1 // and one made there whose answer is lost
	f.mu.Unlock()
	c.remindOf(2, mei.Id, "Mei Tan: Meet her on Friday")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Len(t, subjects(), 4)

	require.Equal(t, http.StatusCreated, a.bin(admin.Token, map[string]any{"kind": "candidate", "id": mei.Id}).Status)
	purgeNow(t, a, tenant.ID)
	assert.Zero(t, calendarRowsWith(t, tenant.ID, "Mei Tan"), "no name, no words, no address")
	assert.Zero(t, calendarRowsWith(t, tenant.ID, "payslips"))
	assert.Empty(t, a.onCalendar(admin.Token))
	runPostponedCalendarJobs(t, a, tenant.ID)
	refreshOutlook(t, a, me.Token, tenant.ID)

	assert.Equal(t, []string{"Arif Rahman: Chase for documents"}, subjects(), "nor in Outlook")
	assert.Equal(t, []string{"Arif Rahman: Chase for documents"}, a.onCalendar(me.Token))
	assert.Zero(t, calendarRowsWith(t, tenant.ID, "Mei Tan"), "nor read back from it")
	assert.Equal(t, 1, busyRows(t, tenant.ID))
}

// An Outlook that could not be reached then deletes its copy once it is connected again.
func TestAReminderForgottenWhileOutlookIsOffLeavesItWhenReconnected(t *testing.T) {
	t.Parallel()
	for name, off := range map[string]func(t *testing.T, a *testApp, f *outlookFixture, token string){
		"disconnected": func(t *testing.T, a *testApp, _ *outlookFixture, token string) {
			require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/calendar/connection", token, nil).Status)
		},
		"refused": func(_ *testing.T, _ *testApp, f *outlookFixture, _ string) {
			f.mu.Lock()
			f.deleteStatus = http.StatusUnauthorized
			f.mu.Unlock()
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t, assistantOn)
			tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
			me := tenant.Users[api.RoleRecruiter]
			f := setupOutlook(t, a)
			connectOutlook(t, a, me.Token)
			dana := a.createCandidate(me.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
			c := bolaOffered(t, a, tenant.ID, me, offerOf("remind", dana.Id, "Chase for documents"))
			note, _ := c.remindOf(0, dana.Id, "Dana Lim: Chase for documents")
			runCoreJobsUntilIdle(t, a, tenant.ID)
			copies := func() int { f.mu.Lock(); defer f.mu.Unlock(); return len(f.events) }
			require.Equal(t, 1, copies())

			off(t, a, f, me.Token)
			require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+note.Id, me.Token, nil).Status)
			runCoreJobsUntilIdle(t, a, tenant.ID)
			assert.Zero(t, calendarRowsWith(t, tenant.ID, "Dana Lim"))
			require.Equal(t, 1, copies(), "HyPlug cannot reach it")

			f.mu.Lock()
			f.deleteStatus = 0
			f.mu.Unlock()
			connectOutlook(t, a, me.Token)
			runCoreJobsUntilIdle(t, a, tenant.ID)
			assert.Zero(t, copies())
			assert.Empty(t, a.onCalendar(me.Token))
		})
	}
}

// Deleted at the very moment Outlook takes it: what Outlook answers is not
// kept, and its copy is deleted next, whatever is done to it there meanwhile.
func TestAReminderForgottenOnItsWayToOutlookIsDeletedThereToo(t *testing.T) {
	t.Parallel()
	for name, changed := range map[string]bool{"made": false, "changed": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t, assistantOn)
			tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
			me := tenant.Users[api.RoleRecruiter]
			f := setupOutlook(t, a)
			connectOutlook(t, a, me.Token)
			runCoreJobsUntilIdle(t, a, tenant.ID)
			dana := a.createCandidate(me.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
			c := bolaOffered(t, a, tenant.ID, me, offerOf("remind", dana.Id, "Chase for documents"))
			note, event := c.remindOf(0, dana.Id, "Dana Lim: Chase for documents")
			if changed { // its first push done: the one caught is a change, which Outlook refuses
				runCoreJobsUntilIdle(t, a, tenant.ID)
				var id string
				require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT id FROM calendar_event WHERE tenant_id = $1`, tenant.ID).Scan(&id))
				event["title"], event["version"] = "Dana Lim: Chase again", 1
				delete(event, "free")
				res := a.request(http.MethodPut, "/v1/calendar/events/"+id, me.Token, event)
				require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			}
			f.mu.Lock()
			f.deleteStatus, f.strictMatch = http.StatusServiceUnavailable, true
			f.onWrite = func() {
				f.onWrite = nil
				assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+note.Id, me.Token, nil).Status)
				if changed {
					f.writeStatus = http.StatusNotFound
				}
			}
			f.mu.Unlock()
			runCoreJobsUntilIdle(t, a, tenant.ID)
			assert.Zero(t, calendarRowsWith(t, tenant.ID, "Dana Lim"))
			assert.Zero(t, busyRows(t, tenant.ID))

			f.mu.Lock()
			require.Len(t, f.events, 1, "Outlook was busy")
			for _, e := range f.events {
				e["changeKey"] = "moved by hand"
			}
			f.deleteStatus = 0
			f.mu.Unlock()
			runPostponedCalendarJobs(t, a, tenant.ID)
			f.mu.Lock()
			defer f.mu.Unlock()
			assert.Empty(t, f.events)
		})
	}
}
