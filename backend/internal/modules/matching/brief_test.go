package matching

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// A business development call as its page writes it: each section with what
// was typed under it, then other notes. Names and figures are out already.
const briefBDCall = `Hiring needs (roles, headcount, seniority): Finance Manager x1, replacement
- 8 years or more, at least 3 in manufacturing; must close the month in 5 days
- SAP FICO
- ACCA or CPA
How they hire now (in-house, agencies): Two agencies on retainer, slow
Challenges: Stock variances at the Klang plant
Fees and terms: Agreed 18% with a 60 day guarantee
Decision makers: [name removed] signs off
Timing: Start by March
Next steps: Send three CVs by Friday

Call her again next week. [name removed] wants a hands-on person, not only a reviewer.`

func briefOf(notes ...string) []BriefCall {
	out := make([]BriefCall, len(notes))
	for i, n := range notes {
		out[i] = BriefCall{When: "Client meeting, 29 December 2026", Said: n, Text: n}
	}
	return out
}

func TestACallsHeadingsSayWhatItsLinesAreReadFor(t *testing.T) {
	for heading, want := range map[string]briefUse{
		// The sections the calls have from the start (settings).
		"Hiring needs (roles, headcount, seniority)": briefNeed,
		"How they hire now (in-house, agencies)":     briefForNobody,
		"Challenges":                                 briefForTheAI,
		"Fees and terms":                             briefForNobody,
		"Decision makers":                            briefForNobody,
		"Timing":                                     briefForTheAI,
		"Next steps":                                 briefForNobody,
		"Roles update":                               briefNeed,
		"Roles discussed":                            briefNeed,
		"New needs":                                  briefNeed,
		"Company news":                               briefForTheAI,
		"Feedback on candidates":                     briefForTheAI,
		"Who attended":                               briefForNobody,
		"Agenda":                                     briefForNobody,
		// A company's own.
		"Must have":                       briefNeed,
		"Requirements":                    briefNeed,
		"JD":                              briefNeed,
		"Budget":                          briefForNobody,
		"Interview process":               briefForNobody,
		"Location":                        briefForTheAI,
		"Hiring manager":                  briefForTheAI,
		"Reports to":                      briefForTheAI,
		"Industry":                        briefMaybeNeed,
		"Budget for the role":             briefMaybeNeed,
		"Compensation & Benefits Manager": briefNeed,
		"Business Analyst":                briefNeed,
		"Accountants":                     briefNeed,
	} {
		assert.Equal(t, want, briefPart{heading: heading}.use(), heading)
	}
	assert.Equal(t, briefMaybeNeed, briefPart{}.use(), "under no heading")
}

func TestACallsNotesAreReadByHeading(t *testing.T) {
	for name, c := range map[string]struct {
		notes string
		want  []briefPart
	}{
		"points under a heading, up to the blank line": {"Must have: SAP\n- ACCA\n* Audit\n\nNice person to deal with", []briefPart{
			{"Must have", []string{"SAP", "ACCA", "Audit"}}, {"", []string{"Nice person to deal with"}},
		}},
		"a heading alone, its points after a blank line": {"Fees:\n\n- twenty of the first year\n- 60 days\n\nHands-on", []briefPart{
			{"Fees", []string{"twenty of the first year", "60 days"}}, {"", []string{"Hands-on"}},
		}},
		"a role with its points below it": {"Roles discussed:\nFinance Manager\n- IFRS 16\nHR Executive\n1. payroll", []briefPart{
			{"Finance Manager", []string{"IFRS 16"}}, {"HR Executive", []string{"payroll"}},
		}},
		"what comes next stays there, points or not": {"Next steps:\nSend CVs\n- by Friday", []briefPart{
			{"Next steps", []string{"Send CVs", "by Friday"}},
		}},
		"a time is no heading, nor is a point of a list": {"- Systems: SAP\nMeet at 10:30 again", []briefPart{
			{"", []string{"Systems: SAP", "Meet at 10:30 again"}},
		}},
		"nothing said":     {"Challenges: n/a\nTiming: -\nNew needs: None.\nRoles: TBC", nil},
		"a full-width one": {"需要：SAP", []briefPart{{"需要", []string{"SAP"}}}},
	} {
		got := briefParts(c.notes)
		if len(got) == 0 {
			got = nil
		}
		assert.Equal(t, c.want, got, name)
	}
}

func TestTheAIReadsOfABriefWhatSaysWhoFits(t *testing.T) {
	b := ReadBrief(Job{Title: "Finance Manager"}, briefOf(briefBDCall))
	assert.Equal(t, `Job brief from calls with the client (newest first):

[Client meeting, 29 December 2026]
Hiring needs (roles, headcount, seniority):
- Finance Manager x1, replacement
- 8 years or more, at least 3 in manufacturing; must close the month in 5 days
- SAP FICO
- ACCA or CPA
Challenges: Stock variances at the Klang plant
Timing: Start by March
Call her again next week. [name removed] wants a hands-on person, not only a reviewer.`, b.text)
	assert.Equal(t, []string{
		"Finance Manager x1, replacement", "8 years or more, at least 3 in manufacturing", "must close the month in 5 days", "SAP FICO", "ACCA or CPA",
		"wants a hands-on person, not only a reviewer",
	}, b.needs, "what it is looked for by: no timing, no arrangements, nobody's name")

	assert.Equal(t, Brief{}, ReadBrief(Job{Title: "Finance Manager"}, briefOf("Fees and terms: 20%\nNext steps: send the agreement", " \n")),
		"a call that says nothing of who fits is no brief")
	fee := ReadBrief(Job{Title: "Clerk"}, briefOf("Filing. They agreed to 17.5 % and 20 percent for heads, 12 per cent for the rest"))
	assert.NotRegexp(t, `17|20|12`, strings.ReplaceAll(fee.text, "29 December 2026", ""), "a fee, wherever it was noted")
}

func TestAnotherRoleOfTheSameCallIsNotLookedFor(t *testing.T) {
	meeting := "Roles discussed:\nFinance Manager\n- IFRS 16 leases\n- team of five\nHR Executive\n- payroll for the plant\n\n- Accounts Assistant: filing and petty cash\n- HR Executive: two years"
	b := ReadBrief(Job{Title: "Finance Manager"}, briefOf(meeting))
	assert.Equal(t, []string{"IFRS 16 leases", "team of five"}, b.needs)
	assert.Contains(t, b.text, "payroll for the plant", "the AI reads the call whole, and is told to leave other jobs out")
	assert.Equal(t, []string{"payroll for the plant", "HR Executive: two years"}, ReadBrief(Job{Title: "HR Executive"}, briefOf(meeting)).needs)
	assert.Equal(t, []string{"filing and petty cash"}, ReadBrief(Job{Title: "Accountant"}, briefOf("Accounts Assistant: filing and petty cash")).needs,
		"accounts and accountant are one field")

	assert.Equal(t, []string{"Go and Kubernetes"}, ReadBrief(Job{Title: "Software Engineer"}, briefOf("Backend Developer: Go and Kubernetes")).needs,
		"a brief that names only one role is about this job, whatever they called it")
	assert.Equal(t, []string{"IFRS 16 leases"}, ReadBrief(Job{Title: "Manager"}, briefOf("Finance Manager: IFRS 16 leases")).needs,
		"a title that names no field tells no role apart")
}

func TestWhatIsLeftOfASentence(t *testing.T) {
	for said, want := range map[string]string{
		"- 5 years in audit, budget [salary removed]": "5 years in audit",
		"Budget [amount removed], maybe more":         "",
		"[name removed]'s team uses SAP":              "team uses SAP",
		"[name removed]":                              "",
		"a team of [number]":                          "",
		"SAP, ACCA.":                                  "SAP, ACCA",
	} {
		assert.Equal(t, want, withoutMarks(said), said)
	}
	assert.Equal(t, []string{"Knows U.S. GAAP reporting. ", "Speaks Mandarin; ", "leads five"}, briefSentences("Knows U.S. GAAP reporting. Speaks Mandarin; leads five"))
	one := ReadBrief(Job{Title: "Clerk"}, briefOf("Skills:\n- SAP\n- Excel\n- Runs the petty cash alone\n- sap\n- Word"))
	assert.Equal(t, []string{"SAP, Excel", "Runs the petty cash alone", "Word"}, one.needs, "tools in a row are one line, and each is looked for once")
}

func TestLongCallsShareTheRoom(t *testing.T) {
	long := func(n int) string { return strings.Repeat("é", n) }
	assert.Equal(t, []int{450, 100, 450}, shares([]string{long(900), long(100), long(700)}, 1000), "a short one has all it needs, the others the same each")
	assert.Equal(t, []int{30, 40}, shares([]string{long(30), long(40)}, 1000))

	b := ReadBrief(Job{Title: "Clerk"}, briefOf("Skills: "+strings.Repeat("filing ", 1200), "Skills: petty cash", "Skills: "+strings.Repeat("typing ", 1200)))
	assert.Contains(t, b.text, "Skills: petty cash")
	assert.InDelta(t, maxBriefText, len(b.text), 250, "the calls together, with their headings")
	assert.InDelta(t, strings.Count(b.text, "filing"), strings.Count(b.text, "typing"), 1)
}

func TestABriefIsReadBesideTheJobsDescription(t *testing.T) {
	job := Job{Title: "Finance Manager", CompanyName: "Contoh Berhad", Description: ptrs("Month-end closing. Salary: RM 9,000"), AdText: ptrs("Join us.")}
	plain, _ := JobText(job)
	assert.Equal(t, Hash(plain), JobHash(job), "a job without a brief is told as before, or every score there is would be outdated")

	with := job
	with.Brief = ReadBrief(job, briefOf(briefBDCall))
	text, ok := JobText(with)
	require.True(t, ok)
	assert.Less(t, strings.Index(text, "Employer: "), strings.Index(text, BriefHeading))
	assert.Less(t, strings.Index(text, BriefHeading), strings.Index(text, "Job description:"))
	assert.Equal(t, plain, strings.Replace(text, "\n\n"+with.Brief.text, "", 1), "nothing else of it changes")

	alone := Job{Title: "Finance Manager", Brief: with.Brief}
	_, ok = JobText(alone)
	assert.True(t, ok, "a brief alone is enough to compare with")

	long := job
	long.Description = ptrs(strings.Repeat("Month-end closing. ", 1000))
	cut, _ := JobText(long)
	long.Brief = with.Brief
	text, _ = JobText(long)
	assert.Equal(t, cut, strings.Replace(text, "\n\n"+with.Brief.text, "", 1), "the brief takes no room from the description")
	sent, _ := sentOf(long)
	assert.Equal(t, autoJobText+len([]rune(with.Brief.text)), sent.lean, "nor in an automatic check")
}

func TestABriefThatChangedMakesAScoreOutdated(t *testing.T) {
	job := Job{Title: "Finance Manager", Description: ptrs("Month-end closing.")}
	versions := func(calls ...BriefCall) [2]string {
		j := job
		j.Brief = ReadBrief(job, calls)
		return [2]string{JobHash(j), JobVersion(j)}
	}
	none, one := versions(), versions(briefOf(briefBDCall)...)
	assert.NotEqual(t, none[0], one[0])
	assert.NotEqual(t, none[1], one[1])
	assert.Equal(t, none, versions(briefOf("Next steps: send the agreement")...), "a call that says nothing of who fits")

	said := briefOf(briefBDCall)
	said[0].Text = strings.ReplaceAll(said[0].Text, "Klang", nameless)
	assert.Equal(t, one, versions(said...), "a name HyPlug can hide now that it could not before")
	assert.Equal(t, one, versions(briefOf(strings.Replace(briefBDCall, "three CVs by Friday", "five CVs by Monday", 1))...), "what comes next was noted afterwards")
	changed := versions(briefOf(strings.Replace(briefBDCall, "SAP FICO", "Oracle", 1))...)
	assert.NotEqual(t, one[0], changed[0], "what it asks for")
	assert.NotEqual(t, one[1], changed[1])
}

const nameless = "[name removed]"

func TestAJobIsLookedForByItsBriefToo(t *testing.T) {
	job := Job{Title: "Finance Manager", Description: ptrs("Month-end closing.")}
	job.Brief = ReadBrief(job, briefOf("Must have: statutory audit of listed groups, HYPERION\nTiming: before Ramadan"))
	assert.Equal(t, "Job brief from calls with the client:\n- statutory audit of listed groups, HYPERION\n\nJob description:\nMonth-end closing.", JobMeaningText(job))
	terms := weightsOf(SearchTerms(job))
	assert.Contains(t, terms, "statutory")
	assert.Contains(t, terms, "hyperion")
	assert.NotContains(t, terms, "ramadan", "only what it asks for")

	job.Description = nil
	assert.Equal(t, "Job brief from calls with the client:\n- statutory audit of listed groups, HYPERION", JobMeaningText(job))
	job.Brief = ReadBrief(job, briefOf("Timing: before Ramadan"))
	assert.Empty(t, JobMeaningText(job), "nothing to look for by")
}
