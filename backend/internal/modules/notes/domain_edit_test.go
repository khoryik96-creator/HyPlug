package notes

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestOnlyWrittenNotesAreEditable(t *testing.T) {
	for _, kind := range []string{"general", "call", "screening", "reference", "interview", "bd_call", "update_call", "internal_interview", "client_meeting"} {
		assert.True(t, Editable(kind), kind)
	}
	assert.False(t, Editable(KindTranscript), "a whole call as recorded")
	assert.False(t, Editable(KindWhatsApp), "messages brought in")
	n := Note{AuthorID: "usr_a"}
	assert.True(t, MayEdit(n, "usr_a", false))
	assert.False(t, MayEdit(n, "usr_b", false))
	assert.True(t, MayEdit(n, "usr_b", true))
}

func TestAnEditKeepsTheCallsDayAndCaller(t *testing.T) {
	held := "Call on 8 Nov 2026 by Hafiz\n\n"
	assert.Equal(t, "RFL: regional", EditedBody("RFL: local", "  RFL: regional \n"), "no line: trimmed only")
	assert.Equal(t, held+"RFL: regional", EditedBody(held+"RFL: local", "RFL: regional"), "put back")
	assert.Equal(t, held+"RFL: regional", EditedBody(held+"RFL: local", held+"RFL: regional"), "sent back as it was: once")
	assert.Equal(t, held+"Call on 1 Jan 2020 by X\n\nRFL", EditedBody(held+"RFL", "Call on 1 Jan 2020 by X\n\nRFL"), "another day is only words")
	assert.Equal(t, "", EditedBody(held+"RFL", held), "nothing but the line")
}

func TestCheckEdit(t *testing.T) {
	body := func(s string) *string { return &s }
	ids := func(n int) *[]string {
		out := make([]string, n)
		for i := range out {
			out[i] = "usr_" + strings.Repeat("a", i+1)
		}
		return &out
	}
	assert.NoError(t, CheckEdit("general", body("ok"), ids(2), nil).Err())
	assert.NoError(t, CheckEdit("general", nil, nil, nil).Err(), "nothing sent")
	assert.Equal(t, "body", CheckEdit("general", body(""), nil, nil)[0].Field)
	assert.Equal(t, "body", CheckEdit("general", body("Call on 8 Nov 2026 by Hafiz\n\n"), nil, nil)[0].Field, "the line alone")
	assert.Equal(t, "body", CheckEdit("general", body(strings.Repeat("a", 30201)), nil, nil)[0].Field)
	assert.NoError(t, CheckEdit(KindCall, body(strings.Repeat("a", 30201)), nil, nil).Err(), "a call note may be longer")
	assert.Equal(t, "mentions", CheckEdit("general", nil, ids(21), nil)[0].Field)
	assert.Equal(t, "attendees", CheckEdit("bd_call", nil, nil, ids(1))[0].Field, "only a meeting or interview")
	assert.NoError(t, CheckEdit("bd_call", nil, nil, ids(0)).Err(), "none is fine")
	assert.Equal(t, "attendees", CheckEdit(KindClientMeeting, nil, nil, ids(11))[0].Field)
	assert.NoError(t, CheckEdit(KindInternalInterview, nil, nil, ids(3)).Err())
}

func TestEditChangesNameThePartsNeverTheWords(t *testing.T) {
	added, removed := Diff([]string{"a", "b"}, []string{"b", "c"})
	assert.Equal(t, []string{"c"}, added)
	assert.Equal(t, []string{"a"}, removed)
	c := EditChanges("note_x", "update_call", true, []string{"c"}, nil, AttendeesChange([]string{"a"}, []string{"b"}), nil)
	assert.Equal(t, []string{"body", "mentions", "attendees"}, c["changed"])
	assert.Equal(t, []string{"c"}, c["tagged"])
	assert.Equal(t, []string{"b"}, c["added"])
	assert.Equal(t, []string{"a"}, c["removed"])
	assert.Equal(t, "note_x", c["noteId"])
	assert.NotContains(t, c, "body")
	assert.Equal(t, []string{}, EditChanges("note_x", "general", false, nil, nil, nil, nil)["changed"])
}

func TestAnEditsRemindersAreNamedByDayOnly(t *testing.T) {
	c := EditChanges("note_x", "general", false, nil, nil, nil, []string{"2026-12-20"})
	assert.Equal(t, []string{"reminders"}, c["changed"])
	assert.Equal(t, []string{"2026-12-20"}, c["reminders"])
	assert.NotContains(t, EditChanges("note_x", "general", true, nil, nil, nil, nil), "reminders")
}
