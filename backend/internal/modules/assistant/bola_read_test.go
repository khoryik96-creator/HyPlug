package assistant

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestBolaLooksForWholeNamesInAQuestion(t *testing.T) {
	runs := NameRuns("Is aina-yusof tan's CV good, or Siti Nur Aisyah binti Ahmad?")
	assert.Contains(t, runs, "aina-yusof tan", "a name's own hyphen kept, its 's and commas left off")
	assert.Contains(t, runs, "Siti Nur Aisyah binti Ahmad")
	assert.NotContains(t, runs, "Is", "never a single word")
	assert.Empty(t, NameRuns("Dana"), "one word names nobody for sure")
	long := strings.Repeat("word ", 500)
	assert.LessOrEqual(t, len(NameRuns(long)), 3*nameWords*(nameRunMax-1), "a long question is looked at only so far")
}

func TestBolaLooksForANameSaidSurnameFirst(t *testing.T) {
	assert.Contains(t, NameRuns("Is Tan Mei Ling a fit?"), "Mei Ling Tan", "kept as Mei Ling / Tan, asked surname first")
	assert.Contains(t, NameRuns("Is Mei Ling Tan a fit?"), "Tan Mei Ling", "kept as Tan / Mei Ling, asked surname last")
}

func TestBolaKnowsAQuestionAboutTheCandidateOnScreen(t *testing.T) {
	for _, q := range []string{"Is she a fit for the DevOps role?", "What are this candidate's gaps?", "calon ini sesuai?", "Summarise the experience", "Any gaps in the CV?", "Tell me about the profile"} {
		assert.True(t, OnPageAsked(q), q)
	}
	for _, q := range []string{"How many jobs are open?", "Who fits the Senior Auditor job?", "What should I do today?", "Which candidates have SAP experience?"} {
		assert.False(t, OnPageAsked(q), q)
	}
	assert.True(t, AboutThisOne("is he any good?"))
	assert.False(t, AboutThisOne("Who is the best candidate for the auditor job?"), "the best candidate is no one on screen")
}

func TestBolaSearchesUnlessTheQuestionIsAboutWhoItRead(t *testing.T) {
	onPage := &Read{People: []ReadPerson{{Candidate: Candidate{ID: "cand_a"}}}, OnPage: "cand_a"}
	assert.False(t, aboutThem(nil, "who fits the auditor job?"))
	assert.False(t, aboutThem(onPage, "Is this a fit for the auditor job?"), "the one on screen, but not pointed at")
	assert.True(t, aboutThem(onPage, "Is she a fit for the auditor job?"))
	assert.True(t, aboutThem(&Read{People: onPage.People, Named: true}, "Is Dana Lim a fit for the auditor job?"))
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
