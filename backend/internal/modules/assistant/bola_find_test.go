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
	for _, q := range []string{"Which old candidates are there for the Driver job?", "Who can I call again for the Driver role?", "anyone ready to move, for Driver?"} { // 1.278.0
		asks, outright := AsksToFind(q)
		assert.True(t, asks, q)
		assert.False(t, outright, "%s: only with a job named", q)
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
		{Asked: true, JobID: "jo", JobTitle: "Driver", NeedsText: true}:                                                                  "None looked for: Driver has no description, ad or job brief to match on.",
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

// Those worth a call again (1.278.0) are said to be, with since when and
// when anybody was last in touch, never where they work; more of them than
// the list shows come after it.
func TestBolaSaysWhoIsWorthACallAgain(t *testing.T) {
	called := deskNow.AddDate(-1, 0, 0)
	f := &Found{Asked: true, JobID: "jo_1", JobTitle: "Finance Manager", Company: "Northwind", Names: map[string]string{"can_a": "Farah Aziz"},
		Candidates: []FoundCandidate{{ID: "can_a", Title: "Finance Manager", Strength: "strong", Again: &AgainFound{Since: "2021-03", LastContact: &called}}, {ID: "can_b", Title: "Accountant"}},
		Again:      []FoundCandidate{{ID: "can_c", Title: "Finance Lead", Strength: "good", Again: &AgainFound{Looking: true}}},
	}
	sections, labels := DeskSections(Desk{Found: f, Names: f.Names}, nil, deskNow, time.UTC)
	text := deskWords(sections)
	assert.Equal(t, Labels{"can_a", "can_b", "can_c"}, labels)
	assert.Contains(t, text, "- Candidate 1: Finance Manager; strong match by meaning; worth a call again (in the same role since 2021-03, last contact Wed 17 Dec 2025)")
	assert.Contains(t, text, "- Candidate 2: Accountant\n")
	assert.Contains(t, text, "Also a fit, further down the job's best matches, and worth a call again:\n- Candidate 3: Finance Lead; good match by meaning; worth a call again (marked Looking out, no contact recorded)")
	assert.Contains(t, text, "Suggest these when asked who to call again")

	// Those of the list after the first ten come before those further down, five at most.
	f = &Found{Asked: true, JobID: "jo_1", JobTitle: "Driver"}
	for i := range 13 {
		c := FoundCandidate{ID: string(rune('a' + i)), Title: "Driver"}
		if i > 10 {
			c.Again = &AgainFound{Since: "2020"}
		}
		f.Candidates = append(f.Candidates, c)
	}
	for i := range 6 {
		f.Again = append(f.Again, FoundCandidate{ID: string(rune('t' + i)), Title: "Driver", Again: &AgainFound{Since: "2020"}})
	}
	assert.Equal(t, []string{"a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "l", "m", "t", "u", "v"}, foundIDs(f))

	sections, _ = DeskSections(Desk{Found: &Found{Asked: true, JobID: "jo", JobTitle: "Driver", Candidates: []FoundCandidate{{ID: "can_a"}}}}, nil, deskNow, time.UTC)
	assert.NotContains(t, deskWords(sections), "call again", "nobody is: nothing is said of it")
}
