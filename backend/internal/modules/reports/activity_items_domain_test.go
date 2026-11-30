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
		ScreeningCalls: []ScreeningCall{{By: "usr_a", CandidateID: "cand_1", Day: utcDay(at), NoteID: &note}},
		CallNotes: []CallNote{
			{ID: note, Kind: "screening", By: "usr_a", At: at, SubjectType: "candidate", SubjectID: "cand_1"}, // the call above
			{ID: "note_2", Kind: "call", By: "usr_a", At: at, SubjectType: "contact", SubjectID: "cont_1"},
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
	assert.Equal(t, []string{"screening", "call"}, kinds[ActCalls], "a screening call's note is the call")
	assert.Equal(t, []string{"both", "emailed"}, kinds[ActCVsSent], "moved and emailed the same day: once, both")
	assert.Len(t, kinds[ActInterviews], 1, "the app's own work is no one's")
	assert.Len(t, kinds["category:interview"], 1, "a candidate once per category")
	cv := items[2]
	assert.Equal(t, Ref{"candidate", "cand_1"}, cv.Subject)
	assert.Equal(t, "job_1", cv.JobID, "the job from the move")

	c := CountActivity(f, utcDay)["usr_a"]
	assert.Equal(t, Counts{Calls: 2, CVsSent: 2, Interviews: 1, Categories: map[string]int{"interview": 1}}, *c, "the numbers are the lists' lengths")

	assert.True(t, ValidActivity("category:interview", []string{"interview"}))
	assert.False(t, ValidActivity("category:offer", []string{"interview"}))
	assert.False(t, ValidActivity("emails", nil))
}
