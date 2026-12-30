package assistant

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The questions the web sends when a record is dropped on Bola (1.225.0):
// the wording decides what Bola reads, so changing them changes these tests.
const (
	droppedCandidate = "Summarise this candidate and match them to my open jobs"
	droppedCV        = "Summarise this CV and match this candidate to my open jobs"
	droppedJob       = "Find candidates for this job"
)

func TestBolaKnowsAQuestionAskingWhichJobsSuitTheCandidate(t *testing.T) {
	for _, q := range []string{droppedCandidate, droppedCV, "which of my jobs suit her?", "Which open jobs would fit him?", "any jobs for this candidate?", "match her against my roles"} {
		assert.True(t, AsksJobsFor(q), q)
	}
	for _, q := range []string{droppedJob, "how many jobs are open?", "who fits the auditor job?", "Is she a fit for the auditor job?", "match candidates to the auditor job"} {
		assert.False(t, AsksJobsFor(q), q)
	}
}

func TestBolaReadsTheDroppedCandidateForTheCannedQuestions(t *testing.T) {
	for _, q := range []string{droppedCandidate, droppedCV} {
		assert.True(t, AboutThisOne(q), q)
		assert.True(t, OnPageAsked(q), q)
		assert.False(t, forOthers.MatchString(q), "never reads as a search for others: "+q)
		_, outright := AsksToFind(q)
		assert.False(t, outright, "never an outright search: "+q)
	}
	asks, outright := AsksToFind(droppedJob)
	assert.True(t, asks && outright, "a dropped job finds its candidates")
}

func TestBolaWeighsTheJobTheQuestionNamesFirst(t *testing.T) {
	auditor := Job{ID: "jo_a", Title: "Senior Auditor", Status: "open"}
	listed := func(jf JobsFor) []string {
		var ids []string
		for _, m := range jf.Jobs {
			ids = append(ids, m.Job.ID)
		}
		return ids
	}
	var full []JobToMatch
	for _, id := range []string{"jo_1", "jo_2", "jo_3", "jo_4", "jo_5", "jo_6", "jo_7", "jo_8"} {
		full = append(full, JobToMatch{Job: Job{ID: id}})
	}
	got := JobsFor{Jobs: full}.withNamed(&auditor)
	assert.Equal(t, []string{"jo_a", "jo_1", "jo_2", "jo_3", "jo_4", "jo_5", "jo_6", "jo_7"}, listed(got), "first, and still at most JobsToMatch")
	got = JobsFor{Jobs: []JobToMatch{{Job: Job{ID: "jo_1"}}, {Job: auditor, Noted: true}}}.withNamed(&auditor)
	assert.Equal(t, []string{"jo_a", "jo_1"}, listed(got), "listed once")
	assert.True(t, got.Jobs[0].Noted, "keeping the hourly check's note")
	on := JobsFor{On: []JobOn{{ID: "jo_a", Title: "Senior Auditor", Stage: "interview"}}, Jobs: []JobToMatch{{Job: Job{ID: "jo_1"}}}}
	assert.Equal(t, []string{"jo_1"}, listed(on.withNamed(&auditor)), "not when they are on it already")
	assert.Empty(t, JobsFor{NotRead: true}.withNamed(&auditor).Jobs, "nor when no jobs were read")
	assert.Equal(t, []string{"jo_1"}, listed(JobsFor{Jobs: full[:1]}.withNamed(nil)), "none named: as read")
}

func TestBolaWritesTheJobsToMatchACandidateAgainst(t *testing.T) {
	loc, desc := "Kuala Lumpur", strings.Repeat("Audit planning and IFRS reporting. ", 80)+"Salary RM 9,000 - RM 12,000 a month. Email hr@northwind.example or call +60 12-345 6789."
	pay := "Pay: RM 8,500 per month, bonus MYR 20k.\nLead the audit team, bonus up to RM 3,000."
	jf := &JobsFor{
		CandidateID: "cand_b",
		On:          []JobOn{{Title: "Finance Manager", Company: "Bluewater Logistics", Stage: "interview"}},
		Jobs: []JobToMatch{
			{Job: Job{ID: "jo_1", Title: "Senior Auditor", CompanyName: "Northwind Trading Sdn Bhd", Status: "open", Location: &loc, Description: &desc, Openings: 2}, Noted: true},
			{Job: Job{ID: "jo_2", Title: "Audit Lead", CompanyName: "", Status: "on_hold", Description: &pay, Openings: 1}},
		},
	}
	got := jobsForSection(jf, Labels{"cand_a", "cand_b"}, catchUpText{})
	require.Len(t, got, 1)
	s := got[0]
	assert.Equal(t, "Open jobs to match Candidate 2 against", s.Title)
	assert.Contains(t, s.Text, "Candidate 2 is already on these jobs")
	assert.Contains(t, s.Text, "- Finance Manager at Bluewater Logistics: Interview")
	assert.Contains(t, s.Text, "1. Senior Auditor at Northwind Trading Sdn Bhd (status open; location Kuala Lumpur; openings 2); noted as a strong or good match by the hourly check")
	assert.Contains(t, s.Text, "2. Audit Lead at an unknown client (status on hold; openings 1)\n")
	assert.Contains(t, s.Text, "[... cut here]", "a long description is clipped")
	assert.Contains(t, s.Text, "Lead the audit team")
	for _, no := range []string{"RM", "MYR", "9,000", "8,500", "20k", "3,000", "hr@", "345 6789", "cand_", "jo_"} {
		assert.NotContains(t, s.Text, no)
	}
	first := s.Text[strings.Index(s.Text, "Description: "):]
	first = first[:strings.Index(first, "[... cut here]")]
	assert.LessOrEqual(t, len([]rune(first)), len("Description: ")+jobForDescription+1, "the line break before the cut")

	assert.Contains(t, jobsForSection(&JobsFor{CandidateID: "cand_a", NotRead: true}, Labels{"cand_a"}, catchUpText{})[0].Text, "may not see jobs")
	assert.Contains(t, jobsForSection(&JobsFor{CandidateID: "cand_a"}, Labels{"cand_a"}, catchUpText{})[0].Text, "No other open jobs")
	assert.Nil(t, jobsForSection(nil, nil, catchUpText{}))
}
