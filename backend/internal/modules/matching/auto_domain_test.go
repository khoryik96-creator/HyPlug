package matching

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestTheShortlistKeepsTheClosestJobsAtTheirLevelAndFunction(t *testing.T) {
	assert.InDelta(t, 0.7, ShortlistScore(0.7, true, 0, 1), 1e-9, "by meaning")
	assert.InDelta(t, wordsLow+(wordsHigh-wordsLow)*0.5, ShortlistScore(0, false, 0.5, 1), 1e-9, "by words alone")
	assert.InDelta(t, 0, ShortlistScore(0, false, 0.1, 1), 1e-9, "too few of the job's words")
	assert.InDelta(t, 0.7+bothWays, ShortlistScore(0.7, true, 0.4, 1), 1e-9, "both ways: a little more")
	md, _ := Guard("SAP FICO Business Analyst", "Managing Director")
	assert.Less(t, ShortlistScore(0.8, true, 0.9, md), shortlistFloor, "a managing director is not sent for an analyst role")

	var fits []JobFit
	for i, s := range []float64{0.2, 0.9, 0.5, 0.39, 0.37, 0.6, 0.7, 0.8, 0.45, 0.55, 0.65, 0.75, 0.85} {
		fits = append(fits, JobFit{JobID: string(rune('a' + i)), Score: s})
	}
	got := Shortlist(fits)
	assert.Len(t, got, autoJobsPerProfile, "at most 10")
	assert.Equal(t, "b", got[0].JobID, "best first")
	for _, f := range got {
		assert.GreaterOrEqual(t, f.Score, shortlistFloor)
	}
	assert.Empty(t, Shortlist([]JobFit{{JobID: "x", Score: 0.1}}))
}

func TestWordShareWeighsTheJobsWordsFoundInTheCV(t *testing.T) {
	terms := []SearchTerm{{Text: "SAP FICO", Weight: 6}, {Text: "general ledger", Weight: 2.5}, {Text: "C++", Weight: 1.5}}
	assert.InDelta(t, 1, WordShare(terms, wordsOf("Configured SAP FICO; the General Ledger; C++ tools.")), 1e-9)
	assert.InDelta(t, 0.6, WordShare(terms, wordsOf("SAP FICO roll-out")), 1e-9)
	assert.InDelta(t, 0, WordShare(terms, wordsOf("SAPFICO ledgers")), 1e-9, "whole words only")
	assert.InDelta(t, 0, WordShare(nil, wordsOf("anything")), 1e-9)
}

func TestAPairIsCheckedOncePerVersionOfItsTexts(t *testing.T) {
	read := []PairCheck{{JobHash: "j1", CVHash: "c1"}}
	assert.True(t, Checked(read, "j1", "c1"))
	assert.False(t, Checked(read, "j2", "c1"), "the job's text changed")
	assert.False(t, Checked(read, "j1", "c2"), "a new CV")
	assert.False(t, Checked(nil, "j1", "c1"))
}

func TestWhenANewJobsTopPossibleCandidatesAreDue(t *testing.T) {
	check, note := AutoJobDue("", "h1")
	assert.True(t, check, "opened since 1.252.0 (or not checked yet: it was off, or over the cap)")
	assert.False(t, note)
	check, note = AutoJobDue(openBefore, "h1")
	assert.False(t, check, "open before the automatic check: noted, not checked")
	assert.True(t, note)
	check, note = AutoJobDue("h1", "h1")
	assert.False(t, check || note, "the same text")
	check, _ = AutoJobDue("h1", "h2")
	assert.True(t, check, "its description changed")
}

// Only what a job asks for makes it a new job to check: its title,
// description and ad; not its client's name, place or work type, nor a
// salary line.
func TestAJobsVersionIsWhatItAsksFor(t *testing.T) {
	s := func(v string) *string { return &v }
	base := Job{ID: "jo_1", Title: "SAP FICO Business Analyst", CompanyName: "Northwind Trading Sdn Bhd",
		Location: s("Petaling Jaya"), WorkType: s("full_time"), Description: s("Configure SAP FI and CO.\nSalary: RM 9,000")}
	v := JobVersion(base)
	same := base
	same.CompanyName, same.Location, same.WorkArrangement = "Northwind Holdings Berhad", s("Kuala Lumpur"), s("hybrid")
	assert.Equal(t, v, JobVersion(same), "the client renamed, the place or arrangement changed")
	same.Description = s("Configure SAP FI and CO.\nSalary: RM 10,000")
	assert.Equal(t, v, JobVersion(same), "only its salary changed")
	for _, changed := range []func(j *Job){
		func(j *Job) { j.Title = "Senior SAP FICO Business Analyst" },
		func(j *Job) { j.Description = s("Configure SAP FI and CO. Lead the S/4HANA migration.") },
		func(j *Job) { j.AdText = s("Join our finance systems team.") },
	} {
		j := base
		changed(&j)
		assert.NotEqual(t, v, JobVersion(j))
	}
}
