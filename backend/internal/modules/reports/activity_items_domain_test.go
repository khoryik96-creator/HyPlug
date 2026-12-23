package reports

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestItemsOfAreWhatIsCounted(t *testing.T) {
	at := time.Date(2026, 11, 30, 3, 0, 0, 0, time.UTC)
	utcDay := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	note := "note_1"
	f := Facts{
		ScreeningCalls: []ScreeningCall{{Kind: KindScreening, By: "usr_a", CandidateID: "cand_1", Day: utcDay(at), LoggedAt: at, NoteID: &note}},
		CallNotes: []CallNote{
			{ID: note, Kind: "screening", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_1"}, // the call above
			{ID: "note_2", Kind: "call", By: "usr_a", At: at, SubjectType: "contact", SubjectID: "cont_1"},
			{ID: "note_3", Kind: "update_call", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_1"},
			{ID: "note_4", Kind: "bd_call", By: "usr_a", At: at, SubjectType: "contact", SubjectID: "cont_1"},
			{ID: "note_5", Kind: "internal_interview", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_2"},
			{ID: "note_6", Kind: "client_meeting", By: "usr_a", At: at, SubjectType: "contact", SubjectID: "cont_1"},
		},
		ScreeningNotes: map[string]bool{note: true},
		Submitted:      []CVSent{{By: "usr_a", CandidateID: "cand_1", At: at, ApplicationID: "appl_1", JobID: "job_1"}},
		Emailed: []CVSent{
			{By: "usr_a", CandidateID: "cand_1", At: at.Add(time.Hour)}, // the same CV, the same day
			{By: "usr_a", CandidateID: "cand_2", At: at},
		},
		Interviews:    []Done{{By: "usr_a", At: at, ApplicationID: "appl_2", When: at.AddDate(0, 0, 3)}, {By: "system", At: at}},
		CategoryMoves: []CategoryMove{{By: "usr_a", CandidateID: "cand_2", Category: "interview", At: at}, {By: "usr_a", CandidateID: "cand_2", Category: "interview", At: at}},
	}
	items := ItemsOf(f, utcDay)
	kinds := map[string][]string{}
	for _, it := range items {
		kinds[it.Activity] = append(kinds[it.Activity], it.Kind)
	}
	assert.Equal(t, []string{"screening", "update_call"}, kinds[ActCalls], "a screening call's note is the call; calls with candidates")
	assert.Equal(t, []string{"call", "bd_call"}, kinds[ActClientCalls], "calls with clients' contacts, apart")
	assert.Equal(t, []string{"internal_interview"}, kinds[ActInternalInterviews])
	assert.Equal(t, []string{"client_meeting"}, kinds[ActClientMeetings], "a meeting is not one of the calls")
	assert.Equal(t, []string{"both", "emailed"}, kinds[ActCVsSent], "moved and emailed the same day: once, both")
	assert.Len(t, kinds[ActInterviews], 1, "the app's own work is no one's")
	assert.Len(t, kinds["category:interview"], 1, "a candidate once per category")
	cv := items[6]
	assert.Equal(t, Ref{"candidate", "cand_1"}, cv.Subject)
	assert.Equal(t, "job_1", cv.JobID, "the job from the move")

	c := CountActivity(f, utcDay)["usr_a"]
	assert.Equal(t, Counts{Calls: 2, ClientCalls: 2, ClientMeetings: 1, InternalInterviews: 1, CVsSent: 2, Interviews: 1, Categories: map[string]int{"interview": 1}}, *c, "the numbers are the lists' lengths")

	assert.True(t, ValidActivity("category:interview", []string{"interview"}))
	assert.False(t, ValidActivity("category:offer", []string{"interview"}))
	assert.False(t, ValidActivity("emails", nil))
	assert.True(t, ValidActivity(ActClientCalls, nil))
	assert.True(t, ValidActivity(ActInternalInterviews, nil))
	assert.True(t, ValidActivity(ActClientMeetings, nil))
}

// An update call recorded with the notice period and salary (1.257.0) is one
// update call, its note too: at its time when logged on the day it was made,
// else at that day, for whoever made it.
func TestAnUpdateCallAndItsNoteAreOneUpdateCall(t *testing.T) {
	utcDay := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	at := time.Date(2026, 11, 30, 3, 0, 0, 0, time.UTC)
	same, late := "note_1", "note_2"
	f := Facts{
		ScreeningCalls: []ScreeningCall{
			{Kind: KindUpdateCall, By: "usr_a", CandidateID: "cand_1", Day: utcDay(at), LoggedAt: at, NoteID: &same},
			{Kind: KindUpdateCall, By: "usr_b", CandidateID: "cand_1", Day: utcDay(at).AddDate(0, 0, -2), LoggedAt: at, NoteID: &late},
		},
		CallNotes: []CallNote{
			{ID: same, Kind: "update_call", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_1"},
			{ID: late, Kind: "update_call", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_1"},
			{ID: "note_3", Kind: "update_call", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_1"}, // a note alone
		},
		ScreeningNotes: map[string]bool{same: true, late: true},
	}
	items := ItemsOf(f, utcDay)
	assert.Len(t, items, 3)
	for _, it := range items {
		assert.Equal(t, "update_call", it.Kind)
		assert.Equal(t, ActCalls, it.Activity)
	}
	assert.Equal(t, at, items[0].At, "logged as it was made: with its time")
	assert.False(t, items[0].DayOnly)
	assert.Equal(t, utcDay(at).AddDate(0, 0, -2), items[1].At, "logged later: its day")
	assert.True(t, items[1].DayOnly)
	assert.Equal(t, "usr_b", items[1].By, "whoever made it")
}
