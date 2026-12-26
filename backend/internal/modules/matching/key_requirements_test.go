package matching

import (
	"math"
	"math/rand/v2"
	"slices"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The AI's list is kept each thing once, twelve at most, and never with who
// a person is, whatever the job ad says.
func TestTheAIsListOfKeyRequirementsAsItIsKept(t *testing.T) {
	t.Parallel()
	assert.Equal(t, []string{"SAP FICO", "month-end closing", "ACCA"},
		KeyRequirements([]string{" SAP  FICO ", "month-end closing", "Female candidates", "sap fico", "", "Malaysians only", "ACCA", "aged below 35"}))
	assert.Equal(t, []string{}, KeyRequirements(nil))
	many := make([]string, 20)
	for i := range many {
		many[i] = "skill " + strconv.Itoa(i)
	}
	assert.Equal(t, many[:12], KeyRequirements(many))
}

// Listed as one of several, any of them is enough, each with the words they
// share.
func TestAKeyRequirementThatIsOneOfSeveral(t *testing.T) {
	t.Parallel()
	for item, ways := range map[string][]string{
		"month-end closing":                  {"month-end closing"},
		"tutoring for minors":                {"tutoring for minors"},
		"C++ or C#":                          {"C++", "C#"},
		"SAP or Oracle ERP":                  {"SAP ERP", "Oracle ERP"},
		"NetSuite, SAP or Oracle ERP":        {"NetSuite ERP", "SAP ERP", "Oracle ERP"},
		"AWS, Azure, or GCP":                 {"AWS", "Azure", "GCP"},
		"Python and/or R":                    {"Python", "R"},
		"SQL Server OR MySQL":                {"SQL Server", "MySQL"},
		"Degree in law or corporate finance": {"Degree in law", "Degree in corporate finance"},
		"Degree in law, tax or accounting":   {"Degree in law", "Degree in tax", "Degree in accounting"},
	} {
		got, alike := waysToName(item)
		assert.Equal(t, ways, got, item)
		assert.False(t, alike, item)
	}
}

// "Or equivalent" is no way to name one: a CV with that word has not named
// ACCA, and one without ACCA may have something as good.
func TestAKeyRequirementThatTakesOthersLikeIt(t *testing.T) {
	t.Parallel()
	for item, ways := range map[string][]string{
		"ACCA or equivalent":                         {"ACCA"},
		"ACCA, CPA or its equivalent":                {"ACCA", "CPA"},
		"Jira or similar tools":                      {"Jira"},
		"AWS, Azure or any other cloud platform":     {"AWS", "Azure"},
		"Degree in law, finance or a related field":  {"Degree in law", "Degree in finance"},
		"Diploma or above":                           {"Diploma"},
		"Chartered accountant and/or similar status": {"Chartered accountant"},
	} {
		got, alike := waysToName(item)
		assert.Equal(t, ways, got, item)
		assert.True(t, alike, item)
	}
	key := inKey{list: []string{"ACCA or equivalent", "SAP FICO"}, near: map[string][]float64{"has both": {0.6, 0.6}, "has neither": {0.1, 0.1}}}
	all := LineSaid{Anywhere: 1, Together: 1}
	got := nameKey(key, map[string]map[int]LineSaid{"has both": {0: all, 1: all}}, []string{"has both", "has neither"})
	assert.Equal(t, keyNamed{of: 2, named: key.list}, got["has both"])
	assert.Equal(t, keyNamed{of: 2, lacking: "SAP FICO"}, got["has neither"], "never that it lacks ACCA or something like it")
}

// Of the list, a CV names what stands in it in so many words; it lacks what
// it has no word of and comes less near to than the others do.
func TestWhatACVHasOfAJobsKeyRequirements(t *testing.T) {
	t.Parallel()
	key := inKey{list: []string{"month-end closing", "SAP FICO", "ACCA"}, near: map[string][]float64{
		"names two": {0.5, 0.6, 0.1}, "says it otherwise": {0.5, 0.5, 0.5}, "some words": {0.3, 0.1, 0.5}, "nothing": {0.1, 0.1, 0.1},
	}}
	all := LineSaid{Anywhere: 1, Together: 1}
	said := map[string]map[int]LineSaid{
		"names two":         {0: all, 1: all},
		"says it otherwise": {0: all, 1: all}, // near to ACCA by meaning: a chartered accountant
		"some words":        {0: {Anywhere: 1, Together: 0.5}, 2: all},
	}
	got := nameKey(key, said, []string{"names two", "says it otherwise", "some words", "nothing", "no CV"})
	assert.Equal(t, map[string]keyNamed{
		"names two":         {of: 3, named: []string{"month-end closing", "SAP FICO"}, lacking: "ACCA"},
		"says it otherwise": {of: 3, named: []string{"month-end closing", "SAP FICO"}},
		"some words":        {of: 3, named: []string{"ACCA"}, lacking: "SAP FICO"}, // its words are there, apart: neither
		"nothing":           {of: 3, lacking: "month-end closing"},
		"no CV":             {of: 3},
	}, got)
}

// An expected score names what the CV has of the job's key requirements,
// and what it does not name whatever that weighs.
func TestAnExpectedScoreNamesTheKeyRequirements(t *testing.T) {
	t.Parallel()
	l := fromNumbers()
	for i := range signalCount {
		l.Spread[i], l.Weight[i] = 1, 5
	}
	of := func(lacking string, named ...string) linesOf {
		return linesOf{most: "a line", least: "another", key: keyNamed{named: named, of: 11, lacking: lacking}}
	}
	more, less := only(sigKey, 2), only(sigKeyNear, -2)
	reasons, gaps := l.why(more, false, 0, 0, of("ACCA", "SAP FICO", "month-end closing", "group reporting"))
	assert.Equal(t, []string{"CV names “SAP FICO” and “month-end closing” (3 of 11 key requirements)"}, reasons)
	assert.Equal(t, []string{"CV doesn't name “ACCA”"}, gaps)
	reasons, _ = l.why(more, false, 0, 0, of("", "SAP FICO"))
	assert.Equal(t, []string{"CV names “SAP FICO” (1 of 11 key requirements)"}, reasons)
	reasons, gaps = l.why(more, false, 0, 0, of("ACCA"))
	assert.Equal(t, []string{"CV covers what the job asks for"}, reasons, "by meaning only")
	assert.Empty(t, gaps, "a CV that names none of it may be in another language")

	reasons, gaps = l.why(less, false, 0, 0, of("ACCA", "SAP FICO"))
	assert.Empty(t, reasons)
	assert.Equal(t, []string{"CV names only 1 of 11 key requirements", "CV doesn't name “ACCA”"}, gaps)
	_, gaps = l.why(less, false, 0, 0, of("ACCA"))
	assert.Equal(t, []string{"CV names none of the 11 key requirements"}, gaps)
	_, gaps = l.why(less, false, 0, 0, of("ACCA", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j"))
	assert.Equal(t, []string{"CV covers less of what the job asks for", "CV doesn't name “ACCA”"}, gaps, "never \"only 10 of 11\"")
}

// listedJobs are made-up jobs whose people the AI scored by what it would
// list the job asks for, which its description's lines say less clearly;
// keyed: it listed that for these.
func listedJobs(n int, keyed func(job int) bool) []aiScore {
	r := rand.New(rand.NewPCG(7, 7)) //nolint:gosec // made-up numbers, the same each time
	var out []aiScore
	for job := range n {
		for range 20 {
			fits := r.NormFloat64()
			as := func(clear, usual, spread float64) float64 {
				return usual + spread*(clear*fits+math.Sqrt(1-clear*clear)*r.NormFloat64())
			}
			s := aiScore{Job: strconv.Itoa(100 + job), Keyed: keyed(job), Fit: 50 + 15*fits, Today: as(0.4, 0.5, 0.1)}
			s.X[sigSaid], s.X[sigMet] = as(0.6, 0.35, 0.12), as(0.6, 0.25, 0.06)
			s.X[sigKey], s.X[sigKeyNear] = as(0.8, keyUsual, keySpread), as(0.8, keyNearUsual, keyNearSpread)
			out = append(out, s)
		}
	}
	return out
}

// A job whose key requirements the AI listed goes by weights of its own:
// its people come in the AI's order more often, even before any list was
// learned from, and the jobs without one lose nothing by it.
func TestAJobWithKeyRequirementsGoesByWeightsOfItsOwn(t *testing.T) {
	t.Parallel()
	agreement := func(l Learned, job []aiScore) float64 {
		by := make([]float64, len(job))
		for i, s := range job {
			by[i] = l.expected(s.X)
		}
		right, pairs := inOrder(job, by)
		return right / pairs
	}
	next := byJob(listedJobs(30, func(int) bool { return true }))[20:]
	for name, keyed := range map[string]func(int) bool{
		"none learned from had a list": func(int) bool { return false },
		"one in ten":                   func(job int) bool { return job%10 == 0 },
		"half of them":                 func(job int) bool { return job%2 == 0 },
		"all of them":                  func(int) bool { return true },
	} {
		scores := listedJobs(20, keyed)
		for i := range scores {
			if !scores[i].Keyed {
				scores[i] = withoutKey(scores[i : i+1])[0]
			}
		}
		fairly(scores)
		l := fit(scores)
		with, without := 0.0, 0.0
		for _, job := range next {
			with += agreement(l.forJob(true), job) / float64(len(next))
			without += agreement(l.forJob(false), withoutKey(job)) / float64(len(next))
		}
		assert.Greater(t, with, without+0.03, "%s: %.3f with a list, %.3f without", name, with, without)
		assert.InDeltaSlice(t, fit(withoutKey(scores)).Weight, l.Weight, 1e-9, "%s: a job without a list goes by the same as ever", name)
		assert.Zero(t, l.Weight[sigKey]+l.Weight[sigKeyNear])
	}

	lesson := learnFrom(listedJobs(20, func(job int) bool { return job%2 == 0 }))
	require.True(t, lesson.Active)
	assert.True(t, lesson.Learned.usable())
	assert.Greater(t, lesson.Learned.forJob(true).expected(only(sigKey, 1)), lesson.Learned.forJob(true).expected(only(sigKey, 0)))
	double := lesson.Learned.times(2)
	assert.InDelta(t, 2*lesson.Learned.Weight[sigSaid], double.Weight[sigSaid], 1e-9)
	assert.InDelta(t, 2*lesson.Learned.Keyed[sigKey], double.Keyed[sigKey], 1e-9)
}

// What was learned before such lists were compared with stays in use: a job
// with one goes by it as the others do.
func TestWhatWasLearnedBeforeListsServesAJobWithOne(t *testing.T) {
	t.Parallel()
	l := fromNumbers()
	l.Usual[sigRole], l.Spread[sigRole], l.Weight[sigRole] = 0.5, 0.1, 10
	for _, list := range []*[]float64{&l.Usual, &l.Spread, &l.Weight} {
		*list = (*list)[:sigKey]
	}
	old := l.grown()
	require.True(t, old.usable())
	assert.Equal(t, old, old.forJob(true))
	l.Keyed = slices.Repeat([]float64{1}, sigKey)
	assert.True(t, l.grown().usable())
	l.Keyed = l.Keyed[:3]
	assert.False(t, Learned{Version: signalsVersion, Usual: old.Usual, Spread: old.Spread, Weight: old.Weight, Keyed: l.Keyed}.usable())
}

// The made-up jobs' lists, which say little more than their three short
// lines do, take nothing from the order.
func TestAListThatSaysLittleMoreThanTheAdTakesNothing(t *testing.T) {
	t.Parallel()
	all, _ := madeUpReadings(t)
	with, without := learnFrom(all), learnFrom(withoutKey(all))
	assert.True(t, with.Active)
	assert.GreaterOrEqual(t, with.Agreement, without.Agreement-0.002)
	t.Logf("agreement %.3f with the lists, %.3f without", with.Agreement, without.Agreement)
}
