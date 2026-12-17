package assistant

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var deskNow = time.Date(2026, 12, 17, 3, 0, 0, 0, time.UTC)

// A job with many applicants: each with a name, applied a day apart.
func busyJob(jobID string, n int) Desk {
	d := Desk{Jobs: []DeskJob{{ID: jobID, Title: "Finance Manager", Company: "Northwind", Opened: deskNow.AddDate(0, -1, 0)}}, Names: map[string]string{}}
	for i := range n {
		id := fmt.Sprintf("can_%s_%03d", jobID, i)
		d.Apps = append(d.Apps, DeskApp{CandidateID: id, JobID: jobID, Stage: "applied", Since: deskNow.AddDate(0, 0, -n+i)})
		d.Names[id] = fmt.Sprintf("Person%03d Surname%03d", i, i)
	}
	return d
}

func deskWords(sections []Section) string {
	var b strings.Builder
	for _, s := range sections {
		b.WriteString(s.Text + "\n")
	}
	return b.String()
}

func TestBolaLabelsOnlyWhoItWritesOutAndStaysWithinWhatAnAnswerKeeps(t *testing.T) {
	d := busyJob("job_1", 500)
	_, labels := DeskSections(d, nil, deskNow, time.UTC)
	assert.Len(t, labels, deskPerJob, "a job's 500 applicants are not 500 labels: the answer keeps at most 400")

	// Labels near the limit start again rather than pass it, and say so.
	var known Labels
	for i := range deskPeopleMax - 5 {
		known = append(known, fmt.Sprintf("can_old_%03d", i))
	}
	_, labels = DeskSections(d, known, deskNow, time.UTC)
	assert.LessOrEqual(t, len(labels), deskPeopleMax)
	assert.Len(t, labels, deskPerJob, "started again from the desk's own")
	assert.True(t, Restarted(known, labels))

	_, labels = DeskSections(d, known[:10], deskNow, time.UTC)
	assert.Equal(t, known[:10], labels[:10], "the earlier ones kept")
	assert.False(t, Restarted(known[:10], labels))
}

func TestBolaNeverNamesACandidateItDoesNotListByName(t *testing.T) {
	d := busyJob("job_1", 30)
	_, labels := DeskSections(d, nil, deskNow, time.UTC)
	// The newest applicants are listed; the oldest is read but not written out.
	assert.Equal(t, "Where is a candidate at?", LabelNames("Where is Person000 Surname000 at?", d, labels))
	assert.Equal(t, "Where is Candidate 1 at?", LabelNames("Where is Person029 Surname029 at?", d, labels))
}

func TestBolaTakesNameWordsTwoCandidatesShareOutOfAQuestion(t *testing.T) {
	d := Desk{Names: map[string]string{"can_1": "Wei Tan", "can_2": "Siti Tan"}}
	labels := Labels{"can_1", "can_2"}
	assert.Equal(t, "Has a candidate replied?", LabelNames("Has Tan replied?", d, labels))
	assert.Equal(t, "Did Candidate 1 reply, and Candidate 2?", LabelNames("Did Wei Tan reply, and Siti?", d, labels))
	assert.Equal(t, "Send the top 3", LabelNames("Send the top 3", d, labels), "a question keeps its numbers")
}

func TestBolaListsEachJobsFurthestAlongCandidatesFirst(t *testing.T) {
	d := busyJob("job_1", 20)
	d.Apps = append(d.Apps, DeskApp{CandidateID: "can_offer", JobID: "job_1", Stage: "offer", Since: deskNow.AddDate(0, 0, -40)})
	d.Names["can_offer"] = "Mei Lin"
	sections, labels := DeskSections(d, nil, deskNow, time.UTC)
	require.NotEmpty(t, labels)
	assert.Equal(t, "can_offer", labels[0], "the candidate at Offer is listed, though applied first")
	assert.Contains(t, deskWords(sections), "Candidates: Candidate 1 (Offer since")
	assert.Contains(t, deskWords(sections), "and 9 more")
}

func TestBolaLabelsEveryCandidateATodayRowNames(t *testing.T) {
	d := Desk{
		Today: []ToDo{{Kind: "no_feedback", Text: "2 candidates have been at Submitted for 7+ days · HR Executive · Petronas",
			Why: "Daniel Ong (9 days), Siti Aminah (8 days)", CandidateIDs: []string{"can_1", "can_2"}}},
		Names: map[string]string{"can_1": "Daniel Ong", "can_2": "Siti Aminah"},
	}
	sections, labels := DeskSections(d, nil, deskNow, time.UTC)
	assert.Equal(t, Labels{"can_1", "can_2"}, labels)
	text := deskWords(sections)
	assert.Contains(t, text, "(Candidate 1 (")
	assert.Contains(t, text, "Candidate 2 (")
	for _, name := range []string{"Daniel", "Ong", "Siti", "Aminah"} {
		assert.NotContains(t, text, name)
	}
}

func TestBolaTakesANameTypedInSmallLettersOutOfAQuestion(t *testing.T) {
	d := Desk{Names: map[string]string{"can_1": "Dana Lim", "can_2": "Arif Rahman"}}
	labels := Labels{"can_1", "can_2"}
	assert.Equal(t, "where is Candidate 1 at? and Candidate 2?", LabelNames("where is dana at? and arif rahman?", d, labels))
}

func TestBolaReadsTheTodayListsDaysAndTimes(t *testing.T) {
	d := Desk{
		Today: []ToDo{
			{Kind: "interview", Text: "Dana Lim · 1st interview for Finance Manager at Northwind", Why: "Today, 3:00 PM", CandidateIDs: []string{"can_1"}},
			{Kind: "no_feedback", Text: "Dana Lim has been at Submitted for 9 days · Finance Manager", Why: "No answer from the client yet", CandidateIDs: []string{"can_1"}},
			{Kind: "task", Text: "Call back about the RM 8,500 offer", Why: "Due today"},
		},
		Names: map[string]string{"can_1": "Dana Lim"},
	}
	sections, _ := DeskSections(d, nil, deskNow, time.UTC)
	text := deskWords(sections)
	assert.Contains(t, text, "- Candidate 1 · 1st interview for Finance Manager at Northwind (Today, 3:00 PM)")
	assert.Contains(t, text, "- Candidate 1 has been at Submitted for 9 days")
	assert.NotContains(t, text, "8,500", "never an amount")
	assert.NotContains(t, text, "Dana")
}
