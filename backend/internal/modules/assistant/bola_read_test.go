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

func TestBolaKnowsANameTypedWithoutItsApostrophe(t *testing.T) {
	runs := NameRuns("whats dana lims salary")
	assert.Contains(t, runs, "dana lim")
	assert.Contains(t, runs, "dana lims", "it may be the name itself")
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

// readFlow is aboutThem as chatSections reaches it: Resolve, the candidates
// it reads, and who withRefs says is meant.
func readFlow(question string, prev Focus, q Question) bool {
	ref := Resolve(question, prev, true, q, false)
	r := readOf(ref.IDs...)
	if ref.OnPage {
		r.People = append(r.People, ReadPerson{Candidate: Candidate{ID: q.OnPage}})
		r.OnPage = q.OnPage
	}
	withRefs(r, ref)
	return aboutThem(r, question)
}

func TestBolaSearchesWhenOnlyTheTopicPointsAtSomeone(t *testing.T) {
	q := "is there a good fit for the Northwind Senior Auditor job?"
	assert.False(t, readFlow(q, Focus{}, Question{OnPage: dana}), "on Dana's page: still a search")
	assert.False(t, readFlow(q, Focus{Candidates: []string{dana}}, Question{}), "with a fresh focus on Dana: still a search")
	assert.False(t, readFlow("Is this a fit for the auditor job?", Focus{}, Question{OnPage: dana}), "the one on screen, but not pointed at")
	assert.True(t, readFlow("Is she a fit for the auditor job?", Focus{}, Question{OnPage: dana}))
	assert.True(t, readFlow("is she a fit for the auditor job?", Focus{Candidates: []string{dana}}, Question{}))
	assert.True(t, readFlow("is the one I dropped a fit for the auditor job?", Focus{Dropped: &FocusRecord{Kind: "candidate", ID: dana}}, Question{}))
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
	for _, s := range readSections(r, labels, catchUpText{}) {
		all.WriteString(s.Title + "\n" + s.Text + "\n")
	}
	got := all.String()
	assert.Contains(t, got, "Read for this question: Candidate 2, Candidate 3 (their profile, work history, education and their newest CV's text)")
	assert.Contains(t, got, "Candidate 3 is the candidate open on the recruiter's screen")
	assert.Contains(t, got, "Candidate 2: CV text (contact details and name removed)\nCandidate 2. Kubernetes on AWS.")
	for _, gone := range []string{"Cara", "Bea", "12,000", "cara@example.com"} {
		assert.NotContains(t, got, gone)
	}
	assert.Empty(t, readSections(&Read{}, labels, catchUpText{}), "nobody read: nothing")
	assert.Equal(t, []string{"cand_a", "cand_b"}, readIDs(r))

	r.NoCV = true
	r.Job = &Job{Title: "DevOps Engineer", CompanyName: "Bluewater Logistics", Status: "open", Openings: 1}
	all.Reset()
	for _, s := range readSections(r, labels, catchUpText{}) {
		all.WriteString(s.Title + "\n" + s.Text + "\n")
	}
	assert.Contains(t, all.String(), "not their CVs: the recruiter may not read CVs")
	assert.Contains(t, all.String(), "The job asked about: Job\nTitle: DevOps Engineer")
}

// Who "her" or "them" means (1.241.0) is said where the candidates read start.
func TestBolaSaysWhoTheQuestionMeans(t *testing.T) {
	labels := Labels{"cand_a", "cand_b", "cand_c"}
	text := func(r *Read) string { return readSections(r, labels, catchUpText{})[0].Text }
	two := []ReadPerson{{Candidate: Candidate{ID: "cand_a"}}, {Candidate: Candidate{ID: "cand_b"}}}

	dropped := text(&Read{People: two[:1], Meant: "cand_a", MeantWhy: whyDropped})
	assert.Contains(t, dropped, "\nCandidate 1 is who \"this candidate\", \"him\" or \"her\" means (the one the recruiter dropped on Bola).")

	also := text(&Read{People: two, OnPage: "cand_b", Meant: "cand_a", MeantWhy: whyChat, Also: "cand_b", AlsoWhy: whyScreen})
	assert.Contains(t, also, "Candidate 1 is who \"this candidate\", \"him\" or \"her\" means (the candidate this chat is about).")
	assert.Contains(t, also, "\nCandidate 2 is also read (open on the recruiter's screen): if the question plainly follows on from them, answer about them, and say which candidate you mean.")
	assert.NotContains(t, also, "means them.", "never two people for \"her\"")

	plural := text(&Read{People: append(two, ReadPerson{Candidate: Candidate{ID: "cand_c"}}), Plural: []string{"cand_a", "cand_b", "cand_c"}})
	assert.Contains(t, plural, "\n\"Them\", \"both\" or \"which one\" means Candidate 1, Candidate 2 and Candidate 3 (who this chat is about).")

	onPage := text(&Read{People: two[1:], OnPage: "cand_b", Meant: "cand_b", MeantWhy: whyScreen})
	assert.True(t, strings.HasSuffix(onPage, "Answer about them by these labels.\nCandidate 2 is the candidate open on the recruiter's screen: \"this candidate\", \"him\" or \"her\" means them."), "unchanged, byte for byte: %q", onPage)
	assert.Equal(t, onPage, text(&Read{People: two[1:], OnPage: "cand_b"}))
}
