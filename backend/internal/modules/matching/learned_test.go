package matching

import (
	"encoding/json"
	"math"
	"os"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// madeUpScores are made-up candidates scored for 24 made-up jobs as the AI
// scope check is asked to score them (level and job function first), with
// the numbers the meaning model really compares them by: the candidates of
// ai/tests/meaning_bench_*.py, each job's 25 best by the fixed rules. What
// the AI praised is from made-up reasons, as it writes them, for ten of each
// job's (said); the others are as those it has not read yet.
func madeUpScores(t *testing.T) []aiScore {
	t.Helper()
	all, _ := madeUpReadings(t)
	return withoutKey(all)
}

// withoutKey is these scores as if the AI had listed no job's key requirements.
func withoutKey(scores []aiScore) []aiScore {
	out := slices.Clone(scores)
	for i := range out {
		out[i].Keyed, out[i].X[sigKey], out[i].X[sigKeyNear] = false, math.NaN(), math.NaN()
	}
	return out
}

// madeUpReadings are they with what the AI would list each job asks for.
func madeUpReadings(t *testing.T) (all []aiScore, said []bool) {
	t.Helper()
	data, err := os.ReadFile("testdata/ai_scores.json")
	require.NoError(t, err)
	var made struct {
		People [][]float32 `json:"people"`
		Jobs   []struct {
			Job    string    `json:"job"`
			Whole  []float32 `json:"whole"`
			Scores []struct {
				Person   int        `json:"person"`
				Fit      float64    `json:"fit"`
				Today    float64    `json:"today"`
				Unlisted bool       `json:"unlisted"`
				Said     bool       `json:"said"`
				X        []*float64 `json:"x"`
			} `json:"scores"`
		} `json:"jobs"`
	}
	require.NoError(t, json.Unmarshal(data, &made))
	for _, j := range made.Jobs {
		for _, s := range j.Scores {
			require.Len(t, s.X, signalCount)
			one := aiScore{Job: j.Job, Keyed: true, Fit: s.Fit, Today: s.Today, Unlisted: s.Unlisted, Person: strconv.Itoa(s.Person),
				Whole: thousandths(j.Whole), Vec: thousandths(made.People[s.Person])}
			for i, v := range s.X {
				one.X[i] = math.NaN()
				if v != nil {
					one.X[i] = *v
				}
			}
			all, said = append(all, one), append(said, s.Said)
		}
	}
	return all, said
}

func thousandths(v []float32) []float32 {
	out := make([]float32, len(v))
	for i, x := range v {
		out[i] = x / 1000
	}
	return out
}

// firstJobs is the scores of n of the jobs.
func firstJobs(scores []aiScore, n int) []aiScore {
	var out []aiScore
	seen := map[string]bool{}
	for _, s := range scores {
		if !seen[s.Job] && len(seen) == n {
			break
		}
		seen[s.Job] = true
		out = append(out, s)
	}
	return out
}

// fromNumbers is a learning whose numbers say nothing yet.
func fromNumbers() Learned {
	return Learned{Version: signalsVersion, Usual: make([]float64, signalCount), Spread: make([]float64, signalCount), Weight: make([]float64, signalCount)}
}

// On jobs it never saw, what is learned from the AI's scores puts people in
// the AI's order more often than the fixed rules, and its expected scores
// are near the AI's.
func TestTheAIsOrderIsLearnedFromItsScores(t *testing.T) {
	t.Parallel()
	got := learnFrom(madeUpScores(t))
	assert.Equal(t, 24, got.Jobs)
	assert.Equal(t, 600, got.Readings)
	assert.True(t, got.Active)
	assert.GreaterOrEqual(t, got.Agreement, got.Before+0.015, "agreement %.3f, by the fixed rules %.3f", got.Agreement, got.Before)
	assert.GreaterOrEqual(t, got.Agreement, 0.88)
	assert.Less(t, got.OffBy, 11.5, "points from the AI's score")
	t.Logf("agreement %.3f, by the fixed rules %.3f; off by %.1f", got.Agreement, got.Before, got.OffBy)
}

// Of a job the AI has read ten people for, those it has not read come in
// its order more often when they are compared with what it praised too.
func TestWhatTheAIPraisedHelpsToOrderThoseItHasNotRead(t *testing.T) {
	t.Parallel()
	agreement := func(forget bool) float64 {
		all, said := madeUpReadings(t)
		all = withoutKey(all)
		if forget {
			for i := range all {
				all[i].X[sigPraised] = math.NaN()
			}
		}
		jobs := fairly(all)
		var right, pairs float64
		for _, left := range jobs { // learned from the other jobs
			var train, unread []aiScore
			for i, s := range all {
				if s.Job != left {
					train = append(train, s)
				} else if !said[i] {
					unread = append(unread, s)
				}
			}
			l := fit(train)
			likely := make([]float64, len(unread))
			for i, s := range unread {
				likely[i] = l.expected(s.X)
			}
			a, n := inOrder(unread, likely)
			right, pairs = right+a, pairs+n
		}
		return right / pairs
	}
	with, without := agreement(false), agreement(true)
	assert.Greater(t, with, without+0.01, "%.3f with, %.3f without", with, without)
	t.Logf("%.3f with, %.3f without", with, without)
}

// The least it learns from is enough: what any eight jobs in a row teach
// puts the people of the other sixteen in the AI's order at least as often
// as the fixed rules, wherever its own check said to use it.
func TestTheFewestJobsItLearnsFromAreEnough(t *testing.T) {
	t.Parallel()
	all := madeUpScores(t)
	jobs := byJob(all)
	inUse := 0
	for from := range jobs {
		var some, others []aiScore
		for i := range jobs {
			if j := jobs[(from+i)%len(jobs)]; i < learnMinJobs {
				some = append(some, j...)
			} else {
				others = append(others, j...)
			}
		}
		lesson := learnFrom(some)
		if !lesson.Active {
			continue
		}
		inUse++
		var learned, rules, pairs float64
		for _, job := range byJob(others) {
			said, today := make([]float64, len(job)), make([]float64, len(job))
			for i, s := range job {
				said[i], today[i] = lesson.Learned.expected(s.X), s.Today
			}
			a, n := inOrder(job, said)
			b, _ := inOrder(job, today)
			learned, rules, pairs = learned+a, rules+b, pairs+n
		}
		assert.GreaterOrEqual(t, learned/pairs, rules/pairs, "learned from the eight jobs from %d", from)
	}
	assert.GreaterOrEqual(t, inUse, len(jobs)/2, "used after most eights")
}

func TestTooFewScoresTeachNothing(t *testing.T) {
	t.Parallel()
	all := madeUpScores(t)
	assert.False(t, learnFrom(firstJobs(all, learnMinJobs-1)).Active, "too few jobs")
	few := []aiScore{}
	for i, s := range firstJobs(all, 9) {
		if i%25 < 10 {
			few = append(few, s)
		}
	}
	require.Less(t, len(few), learnMinReadings)
	assert.False(t, learnFrom(few).Active, "too few scores")
	assert.Zero(t, learnFrom(nil))
}

// Scores that follow nothing (or the fixed rules' own order) are not used:
// the order stays as it was.
func TestWhatDoesNotBeatTheFixedRulesIsNotUsed(t *testing.T) {
	t.Parallel()
	all := madeUpScores(t)
	for i := range all { // the AI scores exactly as the rules rank
		all[i].Fit = math.Round(100 * all[i].Today)
	}
	got := learnFrom(all)
	assert.False(t, got.Active, "agreement %.3f, by the fixed rules %.3f", got.Agreement, got.Before)
	assert.InDelta(t, 1, got.Before, 0.01)

	for i := range all { // everyone alike: no order to learn
		all[i].Fit = 50
	}
	got = learnFrom(all)
	assert.False(t, got.Active)
	assert.False(t, got.Learned.usable())
}

// A job the AI read hundreds of people for does not outweigh the others.
func TestAJobWithManyScoresCountsNoMoreThanItsShare(t *testing.T) {
	t.Parallel()
	scores := []aiScore{}
	for range 400 {
		scores = append(scores, aiScore{Job: "big"})
	}
	for range 50 {
		scores = append(scores, aiScore{Job: "small"})
	}
	assert.Equal(t, []string{"big", "small"}, fairly(scores))
	assert.InDelta(t, 0.25, scores[0].weight, 1e-9)
	assert.InDelta(t, 1, scores[449].weight, 1e-9)
}

// Numbers that are not known count as usual, one far out as far out as any,
// and one the same for everyone for nothing.
func TestAnExpectedScoreReadsWhatIsKnown(t *testing.T) {
	t.Parallel()
	l := fromNumbers()
	l.Base = 40
	l.Usual[sigRole], l.Spread[sigRole], l.Weight[sigRole] = 0.5, 0.1, 10
	l.Weight[sigFar] = -30 // no spread: never seen to differ
	x := signals{sigFar: 1}
	for v, want := range map[float64]float64{0.5: 40, 0.6: 50, 0.4: 30, 5: 80} {
		x[sigRole] = v
		assert.InDelta(t, want, l.expected(x), 1e-9)
	}
	x[sigRole] = math.NaN()
	assert.InDelta(t, 40, l.expected(x), 1e-9)
	assert.InDelta(t, 100, ShownScore(131), 0)
	assert.InDelta(t, 0, ShownScore(-7), 0)
	l.Version++
	assert.False(t, l.usable(), "learned from other numbers")
}

// What was learned before a number was added stays in use until it learns
// again: the new number counts for nothing.
func TestANumberAddedLaterCountsForNothingUntilItIsLearned(t *testing.T) {
	t.Parallel()
	l := fromNumbers()
	l.Usual[sigRole], l.Spread[sigRole], l.Weight[sigRole] = 0.5, 0.1, 10
	x := signals{sigRole: 0.7}
	want := l.expected(x)
	l.Usual, l.Spread, l.Weight = l.Usual[:sigSaid], l.Spread[:sigSaid], l.Weight[:sigSaid]
	assert.False(t, l.usable())
	x[sigSaid] = 0.9
	assert.True(t, l.grown().usable())
	assert.InDelta(t, want, l.grown().expected(x), 1e-9)
	assert.False(t, Learned{Version: signalsVersion}.grown().usable(), "nothing learned")
}

// The learned order: by the expected score, an old profile counting a
// little less, and those never compared by meaning by their place under the
// fixed rules.
func TestPossibleCandidatesInTheLearnedOrder(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	l := fromNumbers()
	l.Base, l.LineBy = 50, 100
	l.Usual[sigRole], l.Spread[sigRole], l.Weight[sigRole] = 0.5, 0.1, 10
	x := map[string]signals{"good": {sigRole: 0.8}, "stale": {sigRole: 0.82}, "poor": {sigRole: 0.2}}
	ids := []string{"poor", "words-only", "stale", "good"}
	expected := map[string]float64{}
	for id, numbers := range x {
		expected[id] = l.expected(numbers)
	}
	assert.InDelta(t, 80, expected["good"], 1e-9)
	assert.InDelta(t, 82, expected["stale"], 1e-9)
	learnedOrder(l, ids, expected, map[string]float64{"words-only": 0.45}, map[string]time.Time{"good": now, "stale": now.AddDate(-6, 0, 0)}, now)
	assert.Equal(t, []string{"good", "stale", "words-only", "poor"}, ids)
}

// What a candidate is compared by: level and job function from the titles.
func TestTheNumbersACandidateIsComparedBy(t *testing.T) {
	t.Parallel()
	m := MeaningSignals{Read: true, Role: 0.7, RoleNow: 0.6, Met: 0.4, NeedMin: 0.2, NeedMax: 0.5, Profile: 0.3, Passage: 0.4, Same: true}
	job := readTitle("SAP FICO Business Analyst", "")
	x, ok := signalsOf(job, "Managing Director", m, 0.25, 0.4)
	require.True(t, ok)
	assert.InDelta(t, 0.25, x[sigWords], 0)
	assert.InDelta(t, 0.4, x[sigSaid], 0)
	assert.InDelta(t, 6, x[sigAbove], 0)
	assert.InDelta(t, 0, x[sigBelow], 0)
	assert.InDelta(t, 1, x[sigFar], 0)
	assert.InDelta(t, 1, x[sigFunction], 0, "general management for an analyst")
	assert.InDelta(t, 1, x[sigSame], 0)
	x, ok = signalsOf(job, " ", m, 0, 0)
	require.True(t, ok)
	assert.True(t, math.IsNaN(x[sigAbove]) && math.IsNaN(x[sigFunction]), "no title: not known")
	_, ok = signalsOf(job, "Analyst", MeaningSignals{}, 1, 1)
	assert.False(t, ok, "never read by meaning")
}

// At most so many of a job's scores are learned from, from its best to its lowest.
func TestAJobsScoresAreSpreadFromBestToLowest(t *testing.T) {
	t.Parallel()
	results := map[string]ScopeResult{}
	for i := range 101 {
		results[string(rune('A'+i%26))+string(rune('a'+i/26))] = ScopeResult{TalentResult: TalentResult{Fit: i}}
	}
	got := spread(results, 5)
	fits := make([]int, len(got))
	for i, id := range got {
		fits[i] = results[id].Fit
	}
	assert.Equal(t, []int{100, 75, 50, 25, 0}, fits)
	assert.Len(t, spread(results, 500), 101)
	assert.True(t, slices.IsSortedFunc(got, func(a, b string) int { return results[b].Fit - results[a].Fit }))
}

// What the AI praised in the five it scored best of those asked for, who
// were a fit; without anyone who was, nothing.
func TestWhatTheAIPraisedInItsBest(t *testing.T) {
	t.Parallel()
	results := map[string]ScopeResult{}
	add := func(id string, fit int, reasons ...string) {
		results[id] = ScopeResult{TalentResult: TalentResult{CandidateID: id, Fit: fit, Reasons: reasons, Gaps: []string{"No tax"}}}
	}
	add("a", 90, "Leads month-end close.", " Group reporting ", "Statutory audit", "A fourth reason")
	add("b", 70, "Budgets and forecasts")
	add("c", 39, "Knows invoices")
	add("d", 95)
	assert.Equal(t, "Leads month-end close. Group reporting. Statutory audit. Budgets and forecasts", praised(results, []string{"b", "c", "d", "a", "unknown"}))
	assert.Equal(t, "Budgets and forecasts", praised(results, []string{"b", "c"}))
	assert.Empty(t, praised(results, []string{"c", "d"}))
	for _, id := range []string{"e", "f", "g", "h"} {
		add(id, 80, "Reason "+id)
	}
	assert.NotContains(t, praised(results, []string{"a", "b", "e", "f", "g", "h"}), "Budgets", "the five best")
}

// An expected score says why: the most telling first, and only what is true
// of the candidate.
func TestAnExpectedScoreSaysWhy(t *testing.T) {
	t.Parallel()
	l := fromNumbers()
	l.Base = 50
	for i := range signalCount {
		l.Spread[i], l.Weight[i] = 1, 5
	}
	l.Weight[sigAbove], l.Weight[sigBelow], l.Weight[sigFar], l.Weight[sigAnother], l.Weight[sigFunction] = -5, -5, -5, -5, -5
	reasons, gaps := l.why(signals{sigRole: 1, sigMet: 2, sigPraised: 0.8, sigAbove: 2, sigFunction: 1}, false, 0, 0, linesOf{})
	assert.Equal(t, []string{"CV covers what the job asks for", "Titles close to this job"}, reasons, "the two most telling")
	assert.Equal(t, []string{"2 levels above the job", "Another line of work"}, gaps)
	reasons, gaps = l.why(signals{sigSame: 1, sigBelow: 2, sigPraised: -1, sigWords: 0.1}, false, 0, 0, linesOf{})
	assert.Equal(t, []string{"Same line of work"}, reasons)
	assert.Equal(t, []string{"2 levels below the job", "Less like the people the AI scored best for this job"}, gaps)

	_, gaps = l.why(signals{sigAbove: 3, sigFunction: 1, sigWords: -1}, true, 0, 0, linesOf{})
	assert.Equal(t, []string{"Fewer of the job's key words in the CV"}, gaps, "the note on their level and function says those")

	l.Weight[sigAbove], l.Weight[sigAnother] = 5, 5 // learned otherwise: still nothing untrue is said
	reasons, gaps = l.why(signals{sigAbove: 2, sigAnother: 1}, false, 0, 0, linesOf{})
	assert.Empty(t, reasons)
	assert.Empty(t, gaps)
	for _, i := range []int{sigRole, sigMet, sigWords, sigPraised} {
		for _, has := range []float64{-2, 2} { // it counts against people here: less of it is no praise, more no fault
			reasons, gaps = Learned{Usual: l.Usual, Spread: l.Spread, Weight: slices.Repeat([]float64{-5}, signalCount)}.why(only(i, has), false, 0, 0, linesOf{})
			assert.Empty(t, append(reasons, gaps...), "number %d at %v", i, has)
		}
	}
	reasons, gaps = l.why(signals{sigRole: 1}, false, 6, -4, linesOf{}) // what the AI said on other jobs, of them and of people like them
	assert.Equal(t, []string{"AI scored them above expectation on other jobs", "Titles close to this job"}, reasons)
	assert.Equal(t, []string{"AI scored people like them below expectation"}, gaps)
	reasons, gaps = l.why(signals{}, false, -3, 2, linesOf{})
	assert.Empty(t, reasons, "too little to say")
	assert.Equal(t, []string{"AI scored them below expectation on other jobs"}, gaps)
	none := math.NaN()
	reasons, gaps = l.why(signals{none, none, none, none, none, none, none, 0, none, none, none, 0, 0, none, none, none}, false, 0, 0, linesOf{})
	assert.Empty(t, append(reasons, gaps...))
}

// only is someone with one number away from the usual, their level and field not known.
func only(i int, has float64) signals {
	x := signals{sigAbove: math.NaN(), sigBelow: math.NaN()}
	x[i] = has
	return x
}

// Right about the order within each job, but the wrong way round from job to
// job: on the AI's scale everyone would be expected the same, so the fixed
// rules' order stays.
func TestAnOrderThatExpectsTheSameOfEveryoneIsNotUsed(t *testing.T) {
	t.Parallel()
	var scores []aiScore
	for job := range 10 {
		for i := range 12 {
			s := aiScore{Job: string(rune('a' + job)), Fit: float64(60 - 5*job + 2*i)}
			s.X[sigRole] = float64(job) + 0.05*float64(i)
			scores = append(scores, s)
		}
	}
	got := learnFrom(scores)
	assert.Greater(t, got.Agreement, got.Before)
	assert.False(t, got.Active)
}
