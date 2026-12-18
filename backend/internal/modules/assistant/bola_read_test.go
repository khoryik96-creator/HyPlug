package assistant

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestBolaLooksForWholeNamesInAQuestion(t *testing.T) {
	runs := NameRuns("Is ho kheng-yee's CV good, or Siti Nur Aisyah binti Ahmad?")
	assert.Contains(t, runs, "ho kheng-yee", "a name's own hyphen kept, its 's and commas left off")
	assert.Contains(t, runs, "Siti Nur Aisyah binti Ahmad")
	assert.NotContains(t, runs, "Is", "never a single word")
	assert.Empty(t, NameRuns("Dana"), "one word names nobody for sure")
	long := strings.Repeat("word ", 500)
	assert.LessOrEqual(t, len(NameRuns(long)), nameWords*(nameRunMax-1), "a long question is looked at only so far")
}

func TestBolaKnowsTheLabelsAQuestionNames(t *testing.T) {
	labels := Labels{"cand_a", "cand_b", "cand_c"}
	assert.Equal(t, []string{"cand_c", "cand_a"}, LabelledIn("Compare candidate 3 with Candidate 1, and Candidate 3 again", labels))
	assert.Empty(t, LabelledIn("Candidate 9 and candidate 0", labels), "labels the chat never gave name nobody")
}

func TestBolaWritesOutTheCandidatesItRead(t *testing.T) {
	title := "SRE"
	r := &Read{
		People: []ReadPerson{
			{Candidate: Candidate{ID: "cand_a", Name: "Cara Tan", Email: "cara@example.com", CurrentTitle: &title}, CVText: "Cara Tan. Kubernetes on AWS. Expected RM 12,000."},
			{Candidate: Candidate{ID: "cand_b", Name: "Bea Lim"}},
		},
		OnPage: "cand_b",
	}
	labels := Labels{"cand_x", "cand_a", "cand_b"}
	var all strings.Builder
	for _, s := range readSections(r, labels) {
		all.WriteString(s.Title + "\n" + s.Text + "\n")
	}
	got := all.String()
	assert.Contains(t, got, "Read for this question: Candidate 2, Candidate 3 (their profile, work history, education and their newest CV's text)")
	assert.Contains(t, got, "Candidate 3 is the candidate open on the recruiter's screen")
	assert.Contains(t, got, "Candidate 2: CV text (contact details and name removed)\nCandidate 2. Kubernetes on AWS.")
	for _, gone := range []string{"Cara", "Bea", "12,000", "cara@example.com"} {
		assert.NotContains(t, got, gone)
	}
	assert.Empty(t, readSections(&Read{}, labels), "nobody read: nothing")
	assert.Equal(t, []string{"cand_a", "cand_b"}, readIDs(r))

	r.NoCV = true
	r.Job = &Job{Title: "DevOps Engineer", CompanyName: "Bluewater Logistics", Status: "open", Openings: 1}
	all.Reset()
	for _, s := range readSections(r, labels) {
		all.WriteString(s.Title + "\n" + s.Text + "\n")
	}
	assert.Contains(t, all.String(), "not their CVs: the recruiter may not read CVs")
	assert.Contains(t, all.String(), "The job asked about: Job\nTitle: DevOps Engineer")
}
