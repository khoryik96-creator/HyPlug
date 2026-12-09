package notes

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAttendeesOnceEachWithoutTheWriter(t *testing.T) {
	assert.Equal(t, []string{"usr_b", "usr_c"}, Attendees([]string{"usr_b", "usr_a", "", "usr_c", "usr_b"}, "usr_a"), "the writer is credited already")
	assert.Equal(t, []string{}, Attendees(nil, "usr_a"))
}

func TestOnlyMeetingsAndInternalInterviewsHaveAttendees(t *testing.T) {
	assert.Empty(t, CheckAttendees(KindClientMeeting, []string{"usr_b"}))
	assert.Empty(t, CheckAttendees(KindInternalInterview, []string{"usr_b"}))
	assert.Empty(t, CheckAttendees("bd_call", nil), "none listed: any kind")
	for _, kind := range []string{"general", "call", "bd_call", "update_call", "screening", KindTranscript} {
		errs := CheckAttendees(kind, []string{"usr_b"})
		if assert.Len(t, errs, 1, kind) {
			assert.Equal(t, "attendees", errs[0].Field)
		}
	}
	ten := strings.Split("a b c d e f g h i j", " ")
	assert.Empty(t, CheckAttendees(KindClientMeeting, ten), "up to ten")
	errs := CheckAttendees(KindClientMeeting, append(ten, "k"))
	if assert.Len(t, errs, 1) {
		assert.Contains(t, errs[0].Message, "at most 10")
	}
}

func TestAttendeesChangeSaysWhoWasAddedAndTakenOff(t *testing.T) {
	assert.Nil(t, AttendeesChange([]string{"usr_a"}, []string{"usr_a"}))
	assert.Nil(t, AttendeesChange(nil, []string{}))
	assert.Equal(t, map[string]any{
		"attendees": map[string]any{"from": []string{"usr_a", "usr_b"}, "to": []string{"usr_b", "usr_c"}},
		"added":     []string{"usr_c"}, "removed": []string{"usr_a"},
	}, AttendeesChange([]string{"usr_a", "usr_b"}, []string{"usr_b", "usr_c"}))
	assert.Equal(t, map[string]any{"attendees": map[string]any{"from": []string{}, "to": []string{"usr_c"}}, "added": []string{"usr_c"}},
		AttendeesChange(nil, []string{"usr_c"}))
}
