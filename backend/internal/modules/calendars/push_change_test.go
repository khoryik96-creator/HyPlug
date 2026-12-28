package calendars

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/calendars/internal/store"
)

func addressesOf(people []map[string]any) []string {
	out := []string{}
	for _, p := range people {
		out = append(out, p["emailAddress"].(map[string]string)["address"]+map[string]string{"optional": " (optional)", "resource": " (room)"}[p["type"].(string)])
	}
	return out
}

// People are put together person by person: those added or taken off on
// either side since the last receipt, those HyPlug cannot read, and rooms.
func TestPeopleOfBothSidesArePutTogether(t *testing.T) {
	known := syntheticOutlookEvent(t, `{"id":"e1","attendees":[{"emailAddress":{"address":"nadia@example.test"},"type":"required"},
		{"emailAddress":{"address":"guest@example.test"},"type":"optional"},{"emailAddress":{"address":"room4@example.test"},"type":"resource"},
		{"emailAddress":{"address":"not an address"},"type":"required"}]}`)
	const all = `{"email":"nadia@example.test"},{"email":"guest@example.test","optional":true},{"email":"room4@example.test"}`
	later := syntheticOutlookEvent(t, `{"id":"e1","attendees":[{"emailAddress":{"address":"Nadia@example.test"},"type":"required"},
		{"emailAddress":{"address":"room4@example.test"},"type":"resource"},{"emailAddress":{"address":"not an address"},"type":"required"},
		{"emailAddress":{"address":"added.there@example.test"},"type":"optional"}]}`) // the guest taken off, one added
	for _, source := range []string{"local", invitationSource} {
		for name, c := range map[string]struct {
			own     string
			latest  graphEvent
			changed bool
			want    []string
		}{
			"nothing changed":                 {all, known, false, nil},
			"changed in Outlook only":         {all, later, false, nil},
			"taken off here":                  {`{"email":"nadia@example.test"}`, known, true, []string{"nadia@example.test", "not an address"}},
			"added here":                      {all + `,{"email":"hr@example.test"}`, known, true, []string{"nadia@example.test", "guest@example.test (optional)", "room4@example.test (room)", "not an address", "hr@example.test"}},
			"made required here":              {`{"email":"nadia@example.test"},{"email":"guest@example.test"},{"email":"room4@example.test"}`, known, true, []string{"nadia@example.test", "guest@example.test", "room4@example.test (room)", "not an address"}},
			"added here, changed there too":   {all + `,{"email":"hr@example.test","optional":true}`, later, true, []string{"Nadia@example.test", "room4@example.test (room)", "not an address", "added.there@example.test (optional)", "hr@example.test (optional)"}},
			"added on both sides":             {all + `,{"email":"Added.There@example.test","optional":true}`, later, false, nil},
			"nobody left here, one there new": {``, later, true, []string{"not an address", "added.there@example.test (optional)"}},
		} {
			row := store.CalendarEvent{Source: source, Attendees: []byte("[" + c.own + "]")}
			people, changed, err := mergedPeople(row, &known, c.latest)
			require.NoError(t, err)
			assert.Equal(t, c.changed, changed, "%s, %s", source, name)
			if changed {
				assert.Equal(t, c.want, addressesOf(people), "%s, %s", source, name)
			}
		}
	}
	for _, source := range []string{"interview", "booking"} {
		_, changed, err := mergedPeople(store.CalendarEvent{Source: source, Attendees: []byte(`[]`)}, &known, known)
		require.NoError(t, err)
		assert.False(t, changed, "people added to a hold in Outlook stay there")
	}
	people, changed, err := mergedPeople(store.CalendarEvent{Source: "local", Attendees: []byte(`[{"email":"hr@example.test"}]`)}, nil, known)
	require.NoError(t, err)
	assert.True(t, changed)
	assert.Equal(t, []string{"not an address", "hr@example.test"}, addressesOf(people), "without a receipt, those of HyPlug")
}

// A change sends what HyPlug changed since the last receipt, and nothing Outlook has already.
func TestAChangeSendsOnlyWhatHyPlugChanged(t *testing.T) {
	start := time.Date(2026, 12, 30, 7, 0, 0, 0, time.UTC)
	row := store.CalendarEvent{Source: "local", Title: "Catch-up", Location: "Level 12", Notes: "Agenda", StartsAt: start, EndsAt: start.Add(time.Hour), TimeZone: "Asia/Kuala_Lumpur", Attendees: []byte(`[{"email":"nadia@example.test"}]`)}
	event := func(change func(e *graphEvent)) graphEvent {
		e := syntheticOutlookEvent(t, `{"id":"e1","subject":"Catch-up","location":{"displayName":"Level 12"},"body":{"contentType":"text","content":"Agenda"},
			"start":{"dateTime":"2026-12-30T07:00:00.0000000","timeZone":"UTC"},"end":{"dateTime":"2026-12-30T08:00:00.0000000","timeZone":"UTC"},"attendees":[{"emailAddress":{"address":"nadia@example.test"},"type":"required"}]}`)
		change(&e)
		return e
	}
	known := event(func(*graphEvent) {})
	keys := func(row store.CalendarEvent, known *graphEvent, latest graphEvent) []string {
		t.Helper()
		patch, _, err := changeFor(row, known, latest)
		require.NoError(t, err)
		out := []string{}
		for _, key := range []string{"subject", "location", "start", "end", "isAllDay", "body", "attendees", "isOnlineMeeting", "isReminderOn", "showAs", "transactionId"} {
			if _, ok := patch[key]; ok {
				out = append(out, key)
			}
		}
		return out
	}
	assert.Empty(t, keys(row, &known, known), "nothing changed")
	changed := event(func(e *graphEvent) {
		e.Subject, e.Location.DisplayName, e.Body.Content = "Renamed there", "Level 3", "Typed there"
		e.Start.DateTime, e.End.DateTime = "2026-12-30T09:00:00", "2026-12-30T10:00:00"
	})
	assert.Empty(t, keys(row, &known, changed), "all changed in Outlook: it stays so")

	edited := row
	edited.Title, edited.BodyDirty, edited.Notes = "Fees", true, "Bring the fee table"
	assert.Equal(t, []string{"subject", "body"}, keys(edited, &known, changed))
	assert.Empty(t, keys(edited, &known, event(func(e *graphEvent) { e.Subject, e.Body.Content = "Fees", "Bring the  fee table\r\n" })), "there already")
	edited = row
	edited.EndsAt = row.EndsAt.Add(time.Hour)
	assert.Equal(t, []string{"start", "end", "isAllDay"}, keys(edited, &known, known))
	assert.Equal(t, []string{"subject", "location", "start", "end", "isAllDay", "body"}, keys(row, nil, event(func(e *graphEvent) {
		e.Subject, e.Location.DisplayName, e.Body.Content, e.End.DateTime = "x", "x", "", "2026-12-30T07:30:00"
	})), "without a receipt, all that differs")

	// Outlook's own place of a Teams meeting is none of the person's.
	teams := row
	teams.Teams = true
	online := event(func(e *graphEvent) {
		e.OnlineMeeting, e.Location.DisplayName = &struct{ JoinURL string }{testJoin}, "Level 12; Microsoft Teams Meeting"
	})
	assert.Empty(t, keys(teams, &online, online))
	assert.Equal(t, []string{"isOnlineMeeting"}, keys(teams, &known, known), "asked for, and not there yet")
	assert.Empty(t, keys(teams, &online, known), "turned off in Outlook, it stays off")

	// A text Outlook never got goes with the next change, one taken out there does not come back.
	bare := event(func(e *graphEvent) {
		e.OnlineMeeting, e.Body.Content = online.OnlineMeeting, testRule+"\nMicrosoft Teams meeting\nClick here to join<"+testJoin+">\n"+testRule
	})
	assert.Equal(t, []string{"body"}, keys(teams, &bare, bare))
	assert.Empty(t, keys(teams, &online, bare))

	// Days: midnight in the row's zone here, midnight UTC in Outlook's answer.
	loc, err := time.LoadLocation("Asia/Kuala_Lumpur")
	require.NoError(t, err)
	day := row
	day.AllDay, day.StartsAt, day.EndsAt = true, time.Date(2026, 12, 30, 0, 0, 0, 0, loc), time.Date(2026, 12, 31, 0, 0, 0, 0, loc)
	whole := event(func(e *graphEvent) {
		e.IsAllDay, e.ShowAs, e.Start.DateTime, e.End.DateTime = true, showFree, "2026-12-30T00:00:00.0000000", "2026-12-31T00:00:00.0000000"
	})
	assert.Empty(t, keys(day, &whole, whole))
	day.StartsAt, day.EndsAt = time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC), time.Date(2026, 12, 31, 0, 0, 0, 0, time.UTC) // taken over from Outlook before
	assert.Empty(t, keys(day, &whole, whole))
	day.Title = "Leave"
	patch, _, err := changeFor(day, nil, event(func(*graphEvent) {}))
	require.NoError(t, err)
	assert.Equal(t, map[string]any{"dateTime": "2026-12-30T00:00:00", "timeZone": "Asia/Kuala_Lumpur"}, patch["start"], "always sent as midnight: Outlook takes no other")
	assert.Equal(t, map[string]any{"dateTime": "2026-12-31T00:00:00", "timeZone": "Asia/Kuala_Lumpur"}, patch["end"])
	assert.Equal(t, []string{"start", "end", "isAllDay", "showAs"}, keys(row, &whole, whole), "given a time, a free day is an appointment: Busy")
}

// A change waits for the person only when both sides changed the same thing
// and Outlook's is the later one, or the meeting is off there.
func TestWhenAChangeWaitsForThePerson(t *testing.T) {
	start := time.Date(2026, 12, 30, 7, 0, 0, 0, time.UTC)
	saved := time.Date(2026, 12, 28, 10, 0, 0, 0, time.UTC)
	at := func(hour, text, modified string) graphEvent {
		return syntheticOutlookEvent(t, `{"id":"e1","body":{"contentType":"text","content":"`+text+`"},"lastModifiedDateTime":"`+modified+`",
			"start":{"dateTime":"2026-12-30T`+hour+`:00:00","timeZone":"UTC"},"end":{"dateTime":"2026-12-30T`+hour+`:30:00","timeZone":"UTC"}}`)
	}
	known := at("07", "Agenda", "2026-12-28T09:00:00Z")
	row := store.CalendarEvent{Source: "local", Notes: "Agenda", StartsAt: start, EndsAt: start.Add(30 * time.Minute), TimeZone: "UTC", UpdatedAt: saved, Attendees: []byte(`[]`)}
	moved, typed := row, row
	moved.StartsAt, moved.EndsAt = start.Add(time.Hour), start.Add(90*time.Minute)
	typed.Notes, typed.BodyDirty = "Fees", true
	const before, after = "2026-12-28T09:59:00Z", "2026-12-28T10:01:00.5Z"
	assert.Empty(t, clash(moved, &known, at("07", "Agenda", after)), "touched there, not moved")
	assert.Empty(t, clash(moved, &known, at("09", "Agenda", before)), "moved there first: what was saved last goes")
	assert.Empty(t, clash(moved, &known, at("09", "Agenda", "")), "when it is not said")
	assert.Equal(t, movedInBoth, clash(moved, &known, at("09", "Agenda", after)))
	assert.Empty(t, clash(moved, &known, at("08", "Agenda", after)), "to the same time")
	assert.Empty(t, clash(row, &known, at("09", "Typed there", after)), "changed there only")
	assert.Empty(t, clash(typed, &known, at("09", "Typed there", before)))
	assert.Equal(t, textInBoth, clash(typed, &known, at("07", "Typed there", after)))
	assert.Empty(t, clash(typed, nil, at("09", "Typed there", after)), "no receipt to compare with")
	off := known
	off.IsCancelled = true
	assert.Equal(t, cancelledInOutlook, clash(typed, &known, off))
	for _, source := range []string{"interview", "booking", invitationSource} {
		moved.Source = source
		assert.Equal(t, movedInBoth, clash(moved, &known, at("09", "Agenda", before)), "others follow the time of an interview")
		assert.Empty(t, clash(moved, &known, at("07", "Agenda", after)))
	}
}

func TestWordsAreFoundHoweverOutlookWritesThem(t *testing.T) {
	there := "Agenda: open roles\r\n* Fees 18% (see https://example.test/fees<https://example.test/fees>)\r\nDana’s notes"
	row := store.CalendarEvent{NotesHtml: ptr(`<p>Agenda: <b>open</b> ro<i>les</i></p><ul><li>Fees&nbsp;18% (see <a href="https://example.test/fees">https://example.test/fees</a>)</li></ul><p>Dana’s notes</p>`)}
	assert.True(t, hasWords(there, ownWords(row)))
	assert.True(t, hasWords(there, ""), "no text is missing nothing")
	assert.False(t, hasWords(there, "Agenda: open roles, timeline"))
	assert.False(t, hasWords("", "Agenda"))
	snapshot, err := json.Marshal(syntheticOutlookEvent(t, `{"id":"e1","body":{"contentType":"text","content":"Agenda\n\nTyped below"}}`))
	require.NoError(t, err)
	assert.False(t, textDiffers(store.CalendarEvent{Notes: "agenda typed  below", RemoteSnapshot: snapshot}))
	assert.True(t, textDiffers(store.CalendarEvent{Notes: "Agenda", RemoteSnapshot: snapshot}))
	assert.True(t, textDiffers(store.CalendarEvent{Notes: "Agenda, typed below, fees", RemoteSnapshot: snapshot}))
}
