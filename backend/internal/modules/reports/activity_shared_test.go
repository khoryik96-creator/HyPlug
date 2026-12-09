package reports

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

// A client meeting three people joined, and an internal interview its writer
// listed themselves on: each person credited once, each meeting once in a
// total.
func TestEveryoneWhoJoinedIsCreditedAndTotalsCountAMeetingOnce(t *testing.T) {
	at := time.Date(2026, 12, 8, 3, 0, 0, 0, time.UTC)
	utcDay := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	f := Facts{CallNotes: []CallNote{
		{ID: "note_m", Kind: KindClientMeeting, By: "usr_a", With: []string{"usr_b", "usr_c"}, At: at, SubjectType: "contact", SubjectID: "cont_1"},
		{ID: "note_i", Kind: KindInternalInterview, By: "usr_b", With: []string{"usr_b"}, At: at, SubjectType: "candidate", SubjectID: "cand_1"},
		{ID: "note_c", Kind: "bd_call", By: "usr_a", At: at, SubjectType: "contact", SubjectID: "cont_1"},
	}}
	assert.Equal(t, []string{"usr_b"}, Credited(f.CallNotes[1]), "the writer listed too counts once")

	counts := CountActivity(f, utcDay)
	for _, who := range []string{"usr_a", "usr_b", "usr_c"} {
		assert.Equal(t, 1, counts[who].ClientMeetings, "%s joined the meeting: credited as its writer is", who)
	}
	assert.Equal(t, 1, counts["usr_b"].InternalInterviews)
	assert.Equal(t, 1, counts["usr_a"].ClientCalls)

	items := ItemsOf(f, utcDay)
	assert.Equal(t, []Shared{{Activity: ActClientMeetings, UserIDs: []string{"usr_a", "usr_b", "usr_c"}}}, SharedOf(items), "only what several share")
	for _, it := range items {
		if it.NoteID == "note_m" && it.By == "usr_b" {
			assert.Equal(t, []string{"usr_a", "usr_c"}, it.With, "with the others")
		}
	}
	once := OncePerNote(append([]Item{}, items...))
	assert.Len(t, once, 3, "everyone's list: each meeting once")
	assert.Equal(t, "usr_a", once[0].By, "under its writer")

	// The performance report for all three together, and for the team: the meeting once.
	day := Bucket{From: utcDay(at), To: utcDay(at)}
	everyone := func(string) bool { return true }
	together := func(id string) bool { return id == "usr_b" || id == "usr_c" }
	rows, total := Performance(PerfFacts{Activity: f}, []Bucket{day}, utcDay, everyone)
	assert.Equal(t, 1, rows[0].Meetings)
	assert.Equal(t, 1, total.Meetings, "the team's total: once, not once per person")
	assert.Equal(t, 1, total.Internal)
	_, total = Performance(PerfFacts{Activity: f}, []Bucket{day}, utcDay, together)
	assert.Equal(t, 1, total.Meetings, "two of them together: once")
	_, total = Performance(PerfFacts{Activity: f}, []Bucket{day}, utcDay, func(id string) bool { return id == "usr_c" })
	assert.Equal(t, [2]int{1, 0}, [2]int{total.Meetings, total.Clients}, "one who joined: the meeting is theirs, the call is not")
}
