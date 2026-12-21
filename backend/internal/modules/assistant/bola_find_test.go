package assistant

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestBolaKnowsWhenItIsAskedToFindCandidates(t *testing.T) {
	for _, q := range []string{"Find me candidates for the Finance Manager job", "who fits the Driver role?", "Any matches for Accountant?",
		"shortlist for Senior Auditor", "candidates for the Driver job", "Tolong cari calon untuk Driver", "Can you source a Finance Manager?"} {
		asks, _ := AsksToFind(q)
		assert.True(t, asks, q)
	}
	for _, q := range []string{"What should I do today?", "Where is Candidate 2 at?", "Who should I call first?", "Finder fee for Northwind?"} {
		asks, _ := AsksToFind(q)
		assert.False(t, asks, q)
	}
	for q, want := range map[string]bool{"Find me candidates": true, "anyone for the Driver job?": true, "cari calon": true,
		"What do you recommend I do first today?": false, "Is Candidate 2 a good fit?": false} {
		_, outright := AsksToFind(q)
		assert.Equal(t, want, outright, "%s: asked outright, or only with a job named", q)
	}
}

func TestBolaKnowsWhichJobItIsAskedToFindFor(t *testing.T) {
	jobs := []OpenJobRef{
		{ID: "jo_1", Title: "Finance Manager", Company: "Northwind Trading Sdn Bhd"},
		{ID: "jo_2", Title: "Finance Manager", Company: "Bluewater Logistics"},
		{ID: "jo_3", Title: "Senior Finance Manager", Company: "Bluewater Logistics"},
		{ID: "jo_4", Title: "Driver", Company: "Bluewater Logistics"},
		{ID: "jo_5", Title: "Admin Executive", Company: "Global Logistics Sdn Bhd"},
		{ID: "jo_6", Title: "Admin Executive", Company: "Global Trading Sdn Bhd"},
	}
	cases := map[string]string{
		"Find candidates for the Finance Manager job":      "jo_1", // the newest of the same title
		"Find candidates for Bluewater's finance manager":  "jo_2", // the client named too
		"find someone for the senior finance manager role": "jo_3", // the longest title it holds
		"who fits driver?":                           "jo_4",
		"find an admin executive for Global Trading": "jo_6", // its whole name: "Global" alone names both
		"find an admin executive for Global":         "jo_5", // names neither: the newest
		"find me an accountant":                      "",
		"Find candidates for the Finance job":        "", // a whole title only
	}
	for q, want := range cases {
		assert.Equal(t, want, JobAsked(q, jobs), q)
	}
}

func TestBolaWritesOutTheCandidatesFoundAsLabelsWithWhy(t *testing.T) {
	fit := 82
	turned := deskNow.AddDate(0, -2, 0)
	f := &Found{Asked: true, JobID: "jo_1", JobTitle: "Finance Manager RM15,000", Company: "Northwind", Names: map[string]string{"can_a": "Farah Aziz", "can_b": "Arif Rahman"},
		Candidates: []FoundCandidate{
			{ID: "can_a", Title: "Finance Manager", Strength: "strong", MatchedTitle: "Finance Manager", TitleWhen: "now", Level: "senior",
				Words: []string{"IFRS", "budgeting"}, Fit: &fit, Verdict: "good", Reasons: []string{"Led IFRS reporting for Farah Aziz's team"}, Gaps: []string{"no SAP"}},
			{ID: "can_b", Title: "Accountant", ByWords: true, TurnedDown: &turned},
		}}
	d := Desk{Found: f, Names: f.Names}
	sections, labels := DeskSections(d, nil, deskNow, time.UTC)
	assert.Equal(t, Labels{"can_a", "can_b"}, labels, "the candidates found are labelled")
	text := deskWords(sections)
	assert.Contains(t, text, "For Finance Manager [amount removed] at Northwind, best first")
	assert.Contains(t, text, "- Candidate 1: Finance Manager; strong match by meaning (as Finance Manager, now, senior); the job's words in their CV: IFRS, budgeting; AI check: fit 82 (good); for: Led IFRS reporting for Candidate 1's team; gaps: no SAP")
	assert.Contains(t, text, "- Candidate 2: Accountant; their CV has the job's words; this client turned them down before (Sat 17 Oct 2026)")
	assert.NotContains(t, text, "Farah")

	for f, want := range map[*Found]string{
		{Asked: true}:                "None looked for: the question names none of the open jobs by its title. If it asks for people by what they are (a title, skills, tools, a place), offer a search of HyPlug's candidates (a DO search line) instead. Only if it asks to find candidates",
		{Asked: true, NotRead: true}: "(not read: the recruiter may not read CVs or the pipeline",
		{Asked: true, JobID: "jo", JobTitle: "Driver", NeedsText: true}:                                                                  "None looked for: Driver has no description to match on.",
		{Asked: true, JobID: "jo", JobTitle: "Driver"}:                                                                                   "For Driver: nobody in the database matches it",
		{Asked: true, JobID: "jo", JobTitle: "Driver", MeaningReading: true}:                                                             "For Driver: none found yet by the job's words in their CVs; HyPlug is still reading the job by meaning",
		{Asked: true, JobID: "jo", JobTitle: "Driver", MeaningReading: true, Candidates: []FoundCandidate{{ID: "can_a", ByWords: true}}}: "these are found by the job's words only, for now",
	} {
		sections, _ := DeskSections(Desk{Found: f}, nil, deskNow, time.UTC)
		assert.Contains(t, deskWords(sections), want)
	}
	sections, _ = DeskSections(Desk{Found: &Found{}}, nil, deskNow, time.UTC)
	assert.NotContains(t, deskWords(sections), "None looked for", "not asked: no section")
}

// "Which one fits the Northwind job?" names no title: the client's only open
// job (1.241.0); none when the client has two; a title still wins.
func TestJobAskedByClientWithOneOpenJob(t *testing.T) {
	jobs := []OpenJobRef{
		{ID: "jo_1", Title: "Finance Manager", Company: "Northwind Trading Sdn Bhd"},
		{ID: "jo_2", Title: "Driver", Company: "Bluewater Logistics"},
		{ID: "jo_3", Title: "Accounts Executive", Company: "Bluewater Logistics"},
	}
	assert.Equal(t, "jo_1", JobAsked("which one fits the Northwind Trading Sdn Bhd job better?", jobs))
	assert.Equal(t, "", JobAsked("which one fits the Bluewater Logistics job better?", jobs), "two open jobs: none")
	assert.Equal(t, "jo_3", JobAsked("is she a fit for Bluewater Logistics' accounts executive role?", jobs), "a title still wins")
	assert.Equal(t, "", JobAsked("which one fits better?", jobs))
}

// A client named without a job asked about ("find me an auditor for
// Northwind") is no job of theirs; and a title alone (what the finder reads
// before the job open on screen) never falls back to the client's only job.
func TestClientsOnlyJobNeedsAJobAskedAbout(t *testing.T) {
	jobs := []OpenJobRef{{ID: "jo_1", Title: "Finance Manager", Company: "Northwind Trading Sdn Bhd"}}
	assert.Equal(t, "", JobAsked("find me an auditor for Northwind Trading Sdn Bhd", jobs), "no job asked about")
	assert.Equal(t, "", ClientsOnlyJob("how is Northwind Trading Sdn Bhd doing?", jobs))
	assert.Equal(t, "jo_1", ClientsOnlyJob("find more for the Northwind Trading Sdn Bhd job", jobs))
	assert.Equal(t, "", JobTitled("find more for the Northwind Trading Sdn Bhd job", jobs), "a title only")
	assert.Equal(t, "jo_1", JobTitled("find more for the finance manager job", jobs))
}
