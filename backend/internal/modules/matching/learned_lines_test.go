package matching

import (
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/stretchr/testify/assert"
)

// A line says what it asks for in the words that are its own, written as
// they are: .NET is no "net", and IT not "it".
func TestALineOfAJobDescriptionInItsOwnWords(t *testing.T) {
	t.Parallel()
	for line, own := range map[string]string{
		"Responsible for statutory audit, tax and group reporting": "statutory audit, tax group reporting",
		"Experience with SAP S/4HANA configuration":                "SAP S/4HANA configuration",
		"Experience with .NET and C#":                              ".NET C#",
		"Responsible for IT and it is a must":                      "IT",
		"ACCA":                                                     "ACCA",
		"Excellent skills and the ability to work with a team.":    "",
	} {
		assert.Equal(t, []string{own}, inOwnWords([]string{line}))
	}
	assert.Equal(t, 4, ownWords("audits & taxes - loans / fees"), "a sign is no word")
}

// Of the job's lines, the one a CV covers in one place that the others' do
// not all cover, and the one it says little on though the others' do; never
// a line that sharing words does not settle.
func TestTheLinesACVSaysMostAndLeastOf(t *testing.T) {
	t.Parallel()
	lines := []string{
		"Prepare monthly management accounts and budgets",
		"Statutory audit, tax and group reporting.",
		"Configure SAP FICO modules for the finance team",
		"Minimum 5 years of statutory audit, tax and group reporting",
		"Excellent communication and interpersonal skills with auditors, bankers and clients",
		"ACCA",
		"Run payroll for 500 staff, EPF and SOCSO returns",
	}
	said := func(anywhere ...float64) map[int]LineSaid {
		out := map[int]LineSaid{}
		for i, share := range anywhere {
			if share > 0 {
				out[i] = LineSaid{Anywhere: share, Together: share}
			}
		}
		return out
	}
	scattered := said(0.9, 0.75, 0, 0.6)
	scattered[0] = LineSaid{Anywhere: 0.9, Together: 0.3}
	all := map[string]map[int]LineSaid{
		"auditor":    said(0.7, 1, 0, 1, 1, 0, 1),
		"consultant": said(0.6, 0.2, 0.9, 0.2),
		"scattered":  scattered,
		"clerk":      said(0.5, 0, 0, 0, 0, 0.5),
		"chartered":  said(0.6, 0.2, 0, 0, 0, 1),
		"payroll":    said(0, 0, 0, 0, 0, 0, 0.8),
	}
	got := nameLines(lines, inOwnWords(lines), all, []string{"auditor", "consultant", "scattered", "clerk", "chartered", "payroll", "malay"})
	assert.Equal(t, map[string]linesOf{
		"auditor":    {most: "Statutory audit, tax and group reporting"},
		"consultant": {most: "Configure SAP FICO modules for the finance team"}, // most of the others say little on the audit too
		"scattered":  {most: "Statutory audit, tax and group reporting"},        // more of the accounts' words, but not in one place
		"clerk":      {},                                                        // half of a line is neither, of a qualification nothing
		"chartered":  {most: "ACCA"},
		"payroll":    {least: "Prepare monthly management accounts and budgets"},
		"malay":      {}, // says none of the lines: in another language, not less fit
	}, got)
}

func TestALongLineIsCutAtAWord(t *testing.T) {
	t.Parallel()
	long := "Prepare the monthly management accounts, " + strings.Repeat("the budgets and ", 6) + "forecasts"
	got := shortLine(long)
	assert.LessOrEqual(t, utf8.RuneCountInString(got), namedLength+1)
	assert.True(t, strings.HasSuffix(got, "…"))
	assert.True(t, strings.HasPrefix(long, strings.TrimSuffix(got, "…")+" "), "%q", got)
	assert.Equal(t, "ACCA or CPA", shortLine(" ACCA or CPA. "))
}

// An expected score names the job's own lines: the one covered with the
// praise of the CV, the one missing whatever it weighs.
func TestAnExpectedScoreNamesTheJobsLines(t *testing.T) {
	t.Parallel()
	l := fromNumbers()
	for i := range signalCount {
		l.Spread[i], l.Weight[i] = 1, 5
	}
	lines := linesOf{most: "Statutory audit", least: "SAP FICO"}
	reasons, gaps := l.why(only(sigSaid, 2), false, 0, 0, lines)
	assert.Equal(t, []string{"CV covers what the job asks for, such as “Statutory audit”"}, reasons)
	assert.Equal(t, []string{"CV says little on “SAP FICO”"}, gaps, "true of them though the CV counts for them")
	reasons, gaps = l.why(only(sigSaid, -2), false, 0, 0, lines)
	assert.Empty(t, reasons, "a line covered is no praise of a CV that covers less than others")
	assert.Equal(t, []string{"CV says little on “SAP FICO”"}, gaps, "once")
	_, gaps = l.why(only(sigSaid, -2), false, 0, 0, linesOf{})
	assert.Equal(t, []string{"CV covers less of what the job asks for"}, gaps)
	_, gaps = l.why(only(sigSaid, 0), false, -4, -5, lines)
	assert.Len(t, gaps, whyMost, "the two that weigh most come first")
	assert.NotContains(t, strings.Join(gaps, " "), "SAP")
}
