package matching

import (
	"math"
	"math/rand/v2"
	"sort"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// leftOutJobs teaches from the made-up jobs but for three at a time, and
// hands each of those to look with what was learned without them.
func leftOutJobs(t *testing.T, look func(l Lesson, job []aiScore)) {
	t.Helper()
	jobs := byJob(madeUpScores(t))
	const folds = 8
	for fold := range folds {
		var train []aiScore
		for i, job := range jobs {
			if i%folds != fold {
				train = append(train, job...)
			}
		}
		l := learnFrom(train)
		require.True(t, l.Active)
		for i, job := range jobs {
			if i%folds == fold {
				look(l, job)
			}
		}
	}
}

// likely is the score each of a job's people would likely get, with what is remembered.
func likely(l Learned, known recalled, people []aiScore) []float64 {
	out := make([]float64, len(people))
	for i, s := range people {
		more, _ := known.points(s.Person, dot(known.toward, s.Vec))
		out[i] = l.expected(s.X) + l.Memory*more
	}
	return out
}

// What the AI said of people on other jobs puts a new job's people in its
// order more often than their numbers alone: 91 pairs of 100, not 89.
func TestWhatTheAISaidOnOtherJobsIsRemembered(t *testing.T) {
	t.Parallel()
	var with, without, pairs float64
	leftOutJobs(t, func(l Lesson, job []aiScore) {
		require.Positive(t, l.Learned.Memory)
		a, n := inOrder(job, likely(l.Learned, l.Memory.forJob(job[0].Whole, ""), job))
		b, _ := inOrder(job, likely(l.Learned, recalled{}, job))
		with, without, pairs = with+a, without+b, pairs+n
	})
	assert.GreaterOrEqual(t, with/pairs, without/pairs+0.015)
	assert.GreaterOrEqual(t, with/pairs, 0.905)
	t.Logf("%.3f with the memory, %.3f without", with/pairs, without/pairs)
}

// Once the AI has read the eight likeliest for a job (as the memory of
// other jobs has them), what it said of them orders the rest at once: 85
// pairs of 100 in its order, not 79 by their numbers.
func TestWhatTheAIReadForAJobOrdersTheRest(t *testing.T) {
	t.Parallel()
	const first = 8
	var with, before, without, pairs float64
	leftOutJobs(t, func(l Lesson, job []aiScore) {
		others := l.Memory.forJob(job[0].Whole, "")
		by := likely(l.Learned, others, job)
		at := make([]int, len(job))
		for i := range at {
			at[i] = i
		}
		sort.SliceStable(at, func(a, b int) bool { return by[at[a]] > by[at[b]] })
		var read, rest []aiScore
		for place, i := range at {
			if place < first {
				read = append(read, job[i])
			} else {
				rest = append(rest, job[i])
			}
		}
		b, n := inOrder(rest, likely(l.Learned, others, rest))
		c, _ := inOrder(rest, likely(l.Learned, recalled{}, rest))
		others.andHere(l.Learned, read)
		a, _ := inOrder(rest, likely(l.Learned, others, rest))
		with, before, without, pairs = with+a, before+b, without+c, pairs+n
	})
	t.Logf("%.3f with what it read, %.3f by other jobs alone, %.3f by the numbers", with/pairs, before/pairs, without/pairs)
	assert.GreaterOrEqual(t, with/pairs, before/pairs+0.01)
	assert.GreaterOrEqual(t, with/pairs, without/pairs+0.04)
	assert.GreaterOrEqual(t, with/pairs, 0.835)
}

// The AI scored accountants above their numbers and salespeople under them
// for a job like this one. Reading the likeliest first, it reads accountants
// here too, and scores them all alike, as expected: the accountants it has
// not read stay as far ahead as they were. One score alone moves nobody.
func TestWhatTheAIConfirmsStaysExpected(t *testing.T) {
	t.Parallel()
	accountant, sales := []float32{1, 0, 0}, []float32{0, 1, 0}
	whole := []float32{0, 0, 1}
	score := func(job, person string, vec []float32, fit float64) aiScore {
		return aiScore{Job: job, Whole: whole, Person: person, Vec: vec, Fit: fit}
	}
	l := fromNumbers() // that say nothing of who is better
	l.Memory = 1
	past := []aiScore{
		score("past", "a", accountant, 85), score("past", "b", accountant, 75), score("past", "c", sales, 25), score("past", "d", sales, 15),
	}
	fairly(past)
	ahead := func(read ...aiScore) float64 {
		known := remember(l, past, nil).forJob(whole, "now")
		known.andHere(l, read)
		first, _ := known.points("new accountant", dot(known.toward, accountant))
		last, _ := known.points("new salesperson", dot(known.toward, sales))
		return first - last
	}
	before := ahead()
	require.Greater(t, before, 20.0)
	var asExpected []aiScore
	for i := range 8 {
		asExpected = append(asExpected, score("now", "read "+strconv.Itoa(i), accountant, 80))
	}
	assert.InDelta(t, before, ahead(asExpected...), 0.01, "as many points ahead as before")
	assert.InDelta(t, before, ahead(asExpected[0]), 0.01, "one score says nothing of who is better")
	// Someone of the others it scores as high does count for them.
	assert.Less(t, ahead(append(asExpected, score("now", "read s", sales, 90))...), before-5)
}

// Chosen from everyone compared, the first ten of each job hold more of the
// people the AI scores 60 or more than the usual search's first ten do, and
// hardly more of those it scores under 40.
func TestPeopleTheUsualSearchLeavesOutAreListedWhenLikelyAFit(t *testing.T) {
	t.Parallel()
	var fits, listed, usual, weak, usualWeak int
	leftOutJobs(t, func(l Lesson, job []aiScore) {
		assert.InDelta(t, listFit, l.Learned.Unlisted, 0, "the AI has read such people here, and most were a fit")
		by := likely(l.Learned, l.Memory.forJob(job[0].Whole, ""), job)
		firstTen := func(everyone bool, by []float64) (good, bad int) {
			var at []int
			for i, s := range job {
				if s.Fit >= 60 && everyone {
					fits++
				}
				if !s.Unlisted || (everyone && by[i] >= l.Learned.Unlisted) {
					at = append(at, i)
				}
			}
			sort.SliceStable(at, func(a, b int) bool { return by[at[a]] > by[at[b]] })
			for _, i := range at[:min(10, len(at))] {
				if job[i].Fit >= 60 {
					good++
				} else if job[i].Fit < 40 {
					bad++
				}
			}
			return good, bad
		}
		good, bad := firstTen(true, by)
		listed, weak = listed+good, weak+bad
		today := make([]float64, len(job))
		for i, s := range job {
			today[i] = s.Today
		}
		good, bad = firstTen(false, today)
		usual, usualWeak = usual+good, usualWeak+bad
	})
	assert.Equal(t, 96, fits)
	assert.GreaterOrEqual(t, listed, usual+6)
	assert.LessOrEqual(t, weak, usualWeak+8)
	t.Logf("%d of %d in the first tens (%d under 40), by the usual search %d (%d)", listed, fits, weak, usual, usualWeak)
}

// Until the AI has read enough of those the usual search leaves out, and
// found most of them a fit, only the likeliest of them are listed.
func TestFromWhichScoreThoseTheUsualSearchLeavesOutAreListed(t *testing.T) {
	t.Parallel()
	var scores []aiScore
	var by []float64
	read := func(n int, unlisted bool, expected, fit float64) {
		for range n {
			scores, by = append(scores, aiScore{Unlisted: unlisted, Fit: fit}), append(by, expected)
		}
	}
	read(20, false, 80, 80) // those it lists say nothing of the others
	read(20, true, 39, 90)  // nor do those not expected to be a fit
	read(9, true, 45, 60)
	assert.InDelta(t, listSurely, listedFrom(scores, by), 0, "only nine read")
	read(9, true, 60, 20)
	assert.InDelta(t, listFit, listedFrom(scores, by), 0, "half of them a fit")
	read(1, true, 60, 39)
	assert.InDelta(t, listSurely, listedFrom(scores, by), 0, "most of them not")
}

// The memory gives everyone the same points as the regression it stands
// for, worked out with everyone against everyone.
func TestTheMemoryIsTheRegressionItStandsFor(t *testing.T) {
	t.Parallel()
	r := rand.New(rand.NewPCG(1, 2)) //nolint:gosec // made-up numbers
	unit := func() []float32 {
		v := make([]float32, 6)
		for i := range v {
			v[i] = float32(r.NormFloat64())
		}
		size := 0.0
		for _, x := range v {
			size += float64(x) * float64(x)
		}
		out := make([]float32, len(v))
		addTo(out, v, 1/math.Sqrt(size))
		return out
	}
	people, jobs := make([][]float32, 9), make([][]float32, 4)
	for i := range people {
		people[i] = unit()
	}
	for i := range jobs {
		jobs[i] = unit()
	}
	var scores []aiScore
	for j, whole := range jobs[:3] {
		for i, vec := range people[j : j+6] {
			scores = append(scores, aiScore{Job: strconv.Itoa(j), Whole: whole, Person: strconv.Itoa(j + i), Vec: vec, Fit: 100 * r.Float64()})
		}
	}
	fairly(scores)
	l := fromNumbers() // that say nothing: everything is left over
	alike := func(a, b aiScore) float64 {
		k := dot(a.Vec, b.Vec)
		if a.Person == b.Person {
			k++
		}
		return dot(a.Whole, b.Whole) * k
	}
	// Everyone against everyone, solved by going over it again and again.
	left := make([]float64, len(scores))
	for i, s := range scores {
		mean, n := 0.0, 0.0
		for _, o := range scores {
			if o.Job == s.Job {
				mean, n = mean+o.Fit, n+1
			}
		}
		left[i] = s.Fit - mean/n
	}
	points := make([]float64, len(scores))
	for range 5000 {
		for i := range scores {
			sum := left[i]
			for k := range scores {
				if k != i {
					sum -= alike(scores[i], scores[k]) * points[k]
				}
			}
			points[i] = sum / (alike(scores[i], scores[i]) + memoryRidge)
		}
	}
	known := remember(l, scores, nil).forJob(jobs[3], "")
	for i, vec := range people {
		who := aiScore{Whole: jobs[3], Person: strconv.Itoa(i), Vec: vec}
		want := 0.0
		for k, s := range scores {
			want += alike(who, s) * points[k]
		}
		got, own := known.points(who.Person, dot(known.toward, vec))
		assert.InDelta(t, want, got, 0.05, "person %d", i)
		if own != 0 {
			assert.InDelta(t, 2*known.own[who.Person].Points, own, 1e-9)
			assert.Positive(t, own*known.own[who.Person].Above, "said only of whom the AI did score so")
		}
	}
	none, _ := remember(l, scores, nil).forJob(jobs[0], "0").points("0", 0)
	assert.Zero(t, none, "scored for that job only: left out with it")
}

func TestNothingIsRememberedWithoutTheJobReadByMeaning(t *testing.T) {
	t.Parallel()
	scores := []aiScore{{Job: "a", Person: "1", Fit: 90}, {Job: "a", Person: "2", Fit: 10}}
	fairly(scores)
	assert.Empty(t, remember(fromNumbers(), scores, nil))
	known := memory(nil).forJob(nil, "")
	l := fromNumbers()
	l.Memory = 1
	known.andHere(l, scores)
	all, own := known.points("1", 0)
	assert.Zero(t, all+own)
}
