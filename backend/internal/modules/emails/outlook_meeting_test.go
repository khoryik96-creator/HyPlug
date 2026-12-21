package emails

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func eventMessage(t *testing.T, raw string) outlookEventMessage {
	t.Helper()
	var m outlookEventMessage
	require.NoError(t, json.Unmarshal([]byte(raw), &m))
	return m
}

func TestMeetingOfAnAllDayInvitationAlreadyAnswered(t *testing.T) {
	m := eventMessage(t, `{"@odata.type":"#microsoft.graph.eventMessageRequest","meetingMessageType":"meetingRequest","subject":"Offsite",
		"startDateTime":{"dateTime":"2026-12-22T00:00:00.0000000","timeZone":"UTC"},"endDateTime":{"dateTime":"2026-12-23T00:00:00.0000000","timeZone":"UTC"},
		"from":{"emailAddress":{"name":"Arif Rahman","address":"arif@northwind.test"}},
		"event":{"id":"e1","subject":"Team offsite","isAllDay":true,"start":{"dateTime":"2026-12-22T00:00:00.0000000","timeZone":"UTC"},
		"end":{"dateTime":"2026-12-23T00:00:00.0000000","timeZone":"UTC"},"responseStatus":{"response":"tentativelyAccepted"}}}`)
	meeting, id, err := meetingOf(m)
	require.NoError(t, err)
	require.NotNil(t, meeting)
	assert.Equal(t, "e1", id)
	assert.True(t, meeting.AllDay)
	assert.Equal(t, time.Date(2026, 12, 22, 0, 0, 0, 0, time.UTC), meeting.Start, "an all-day meeting starts at midnight UTC of its day")
	assert.Equal(t, "Team offsite", meeting.Title, "the calendar's title over the message's")
	assert.Equal(t, api.OutlookMeetingResponseTentative, meeting.Response)
	assert.Equal(t, api.OutlookPerson{Name: "Arif Rahman", Address: "arif@northwind.test"}, meeting.Organizer.MustGet(), "the sender, when the calendar names no organiser")
}

func TestMeetingOfOnlyInvitationsAndCancellations(t *testing.T) {
	for raw, want := range map[string]string{
		`{"@odata.type":"#microsoft.graph.eventMessageRequest"}`:                                         "request",
		`{"@odata.type":"#microsoft.graph.eventMessage","meetingMessageType":"meetingCancelled"}`:        "cancellation",
		`{"@odata.type":"#microsoft.graph.eventMessageResponse","meetingMessageType":"meetingAccepted"}`: "",
		`{"@odata.type":"#microsoft.graph.eventMessage","meetingMessageType":"meetingDeclined"}`:         "",
		`{"meetingMessageType":"meetingRequest"}`:                                                        "",
	} {
		m := eventMessage(t, raw)
		m.StartDateTime, m.EndDateTime = graphMeetingTime{"2026-12-22T02:30:00", "UTC"}, graphMeetingTime{"2026-12-22T03:30:00", "UTC"}
		meeting, _, err := meetingOf(m)
		require.NoError(t, err, raw)
		if want == "" {
			assert.Nil(t, meeting, raw)
			continue
		}
		require.NotNil(t, meeting, raw)
		assert.Equal(t, want, string(meeting.Kind), raw)
		assert.False(t, meeting.InCalendar, "no meeting in the calendar: %s", raw)
	}
}
