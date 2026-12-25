package matching

// Possible candidates learn from the AI: what the AI scope check scored
// people for the company's jobs teaches a small free model which of the
// numbers a candidate is already compared by (their titles, their CV against
// the job's needs, the job's words, level and job function, and how like
// they are to what the AI praised in its best for the job) say how the AI
// would score them. It learns from the AI's scores and reasons only, never from what
// the team decides (who is added, marked not for a job or rejected).
//
// The model is a weight for each number (a ridge regression on scores
// compared within each job), so what it learned is a few numbers and nothing
// about a person. It is checked on whole jobs left out of the learning, and
// used only when it puts two people in the AI's order more often than the
// fixed rules do (rankSuggestions). Pure: unit tested on made-up jobs and
// candidates (testdata/ai_scores.json).

import (
	"math"
	"sort"
)

const (
	signalsVersion = 1 // the numbers learned from: what was learned from others is not used

	learnMinJobs     = 8    // jobs with AI scores, and scores, it needs at least
	learnMinReadings = 100  //
	learnFolds       = 5    // each fifth of the jobs is left out once
	learnRidge       = 100  // how strongly the weights are held back while there is little to learn from
	learnFair        = 100  // a job with more scores than this counts no more for them
	learnMargin      = 0.01 // the least it must beat the fixed rules by
	apart            = 10   // two scores this far apart are a pair with an order
	mostPairs        = 500  // a job's pairs count at most as many in the check
	farthest         = 4    // spreads from the usual a number counts for at most
)

// The numbers a candidate is compared by for a job; NaN when there is
// nothing to compare (read as usual).
const (
	sigRole     = iota // their title that matches best, its age and level counted
	sigRoleNow         // their title now
	sigMet             // the job's needs, against their CV: on average,
	sigNeedMin         // ... the one met least
	sigNeedMax         // ... and the one met best
	sigProfile         // their profile as a whole
	sigPassage         // their CV's nearest passage
	sigWords           // the job's words in their CV
	sigAbove           // levels above the job's
	sigBelow           // ... and below it
	sigFar             // three levels away or more
	sigAnother         // their best title is in another field
	sigSame            // ... or in the job's own
	sigFunction        // their current title names another job function
	sigPraised         // how near they are to what the AI praised in its best for the job (learned_logic.go)
	signalCount
)

type signals [signalCount]float64

// aiScore is one AI score to learn from: the job, the numbers, what the AI
// scored them, and what the fixed rules rank them by.
type aiScore struct {
	Job    string
	X      signals
	Fit    float64
	Today  float64
	weight float64
}

// Learned is what was learned: each number's usual value and spread, its
// weight in points of the AI's score, the usual score, and the line from the
// fixed rules' score to the AI's (for those with no numbers to go by).
type Learned struct {
	Version int       `json:"version"`
	Usual   []float64 `json:"usual"`
	Spread  []float64 `json:"spread"`
	Weight  []float64 `json:"weight"`
	Base    float64   `json:"base"`
	LineAt0 float64   `json:"lineAt0"`
	LineBy  float64   `json:"lineBy"`
}

// Lesson is a learning: what was learned, from how much, and how it did on
// the jobs left out. Agreement and Before are how often two people the AI
// scored apart came in its order, learned and by the fixed rules.
type Lesson struct {
	Learned           Learned
	Readings, Jobs    int
	Agreement, Before float64
	OffBy             float64 // how far, on average, the expected score was from the AI's
	Active            bool    // enough to go by, and better than the fixed rules
}

func (l Learned) usable() bool {
	return l.Version == signalsVersion && len(l.Usual) == signalCount && len(l.Spread) == signalCount && len(l.Weight) == signalCount
}

// expected is the score the AI would likely give someone with these numbers.
func (l Learned) expected(x signals) float64 {
	out := l.Base
	for i, v := range x {
		out += l.Weight[i] * scaledSignal(v, l.Usual[i], l.Spread[i])
	}
	return out
}

// fromRules is the score the AI would likely give someone the fixed rules
// rank by today, when nothing else is known.
func (l Learned) fromRules(today float64) float64 { return l.LineAt0 + l.LineBy*today }

func scaledSignal(v, usual, spread float64) float64 {
	if math.IsNaN(v) || spread <= 0 {
		return 0
	}
	return math.Max(-farthest, math.Min(farthest, (v-usual)/spread))
}

// learnFrom learns from the AI's scores and checks it on jobs left out.
func learnFrom(scores []aiScore) Lesson {
	jobs := fairly(scores)
	out := Lesson{Readings: len(scores), Jobs: len(jobs)}
	if len(jobs) < learnMinJobs || len(scores) < learnMinReadings {
		return out
	}
	var learnedRight, rulesRight, pairs float64
	var likely, scored, weights []float64 // of everyone, by what was learned without their job
	for fold := range learnFolds {
		var train, left []aiScore
		for i, id := range jobs {
			for _, s := range scores {
				if s.Job != id {
					continue
				}
				if i%learnFolds == fold {
					left = append(left, s)
				} else {
					train = append(train, s)
				}
			}
		}
		l := fit(train)
		for _, job := range byJob(left) {
			said, rules := make([]float64, len(job)), make([]float64, len(job))
			for i, s := range job {
				said[i], rules[i] = l.expected(s.X), s.Today
				likely, scored, weights = append(likely, said[i]), append(scored, s.Fit), append(weights, s.weight)
			}
			a, n := inOrder(job, said)
			b, _ := inOrder(job, rules)
			if n == 0 {
				continue
			}
			w := math.Min(n, mostPairs) / n
			learnedRight, rulesRight, pairs = learnedRight+a*w, rulesRight+b*w, pairs+n*w
		}
	}
	if pairs == 0 { // the AI scored everyone alike: nothing to put in order
		return out
	}
	// Holding the weights back keeps the order right with few scores, but
	// keeps the expected scores near the middle too: put on the AI's scale
	// by how they did on the jobs left out.
	at0, by := line(likely, scored, weights)
	out.Learned = fit(scores)
	out.Learned.Base = at0 + by*out.Learned.Base
	for i := range out.Learned.Weight {
		out.Learned.Weight[i] *= by
	}
	off := 0.0
	for i := range likely {
		off += math.Abs(ShownScore(at0+by*likely[i]) - scored[i])
	}
	out.Agreement, out.Before, out.OffBy = learnedRight/pairs, rulesRight/pairs, off/float64(len(scores))
	// Without a rise (by 0) everyone would be expected the same: no order at all.
	out.Active = by > 0 && out.Agreement >= out.Before+learnMargin
	return out
}

// ShownScore is an expected score as an AI score reads: 0 to 100.
func ShownScore(expected float64) float64 { return math.Max(0, math.Min(100, expected)) }

// fairly gives each score its weight (a job checked for hundreds counts no
// more than one checked for learnFair) and returns the jobs, in order.
func fairly(scores []aiScore) []string {
	count := map[string]int{}
	for _, s := range scores {
		count[s.Job]++
	}
	for i, s := range scores {
		scores[i].weight = math.Min(1, learnFair/float64(count[s.Job]))
	}
	jobs := make([]string, 0, len(count))
	for id := range count {
		jobs = append(jobs, id)
	}
	sort.Strings(jobs)
	return jobs
}

// byJob is each job's scores, the jobs in the order they come: the same
// scores always teach the same.
func byJob(scores []aiScore) [][]aiScore {
	var out [][]aiScore
	at := map[string]int{}
	for _, s := range scores {
		i, ok := at[s.Job]
		if !ok {
			i = len(out)
			at[s.Job] = i
			out = append(out, nil)
		}
		out[i] = append(out[i], s)
	}
	return out
}

// inOrder counts a job's pairs of people the AI scored apart, and those the
// given ranking puts in the AI's order (a tie: half).
func inOrder(job []aiScore, ranked []float64) (right, pairs float64) {
	for i := range job {
		for k := range job {
			if job[i].Fit-job[k].Fit < apart {
				continue
			}
			pairs++
			switch {
			case ranked[i] > ranked[k]:
				right++
			case ranked[i] == ranked[k]:
				right += 0.5
			}
		}
	}
	return right, pairs
}

// fit is the ridge regression: each number on its own scale, scores and
// numbers compared within each job (a job few fit is no reason to score the
// next one's people low).
func fit(scores []aiScore) Learned {
	l := Learned{Version: signalsVersion, Usual: make([]float64, signalCount), Spread: make([]float64, signalCount), Weight: make([]float64, signalCount)}
	total := 0.0
	for _, s := range scores {
		l.Base += s.weight * s.Fit
		total += s.weight
	}
	if total == 0 {
		return l
	}
	l.Base /= total
	for i := range signalCount {
		l.Usual[i], l.Spread[i] = usualOf(scores, i)
	}
	var a [signalCount][signalCount]float64
	var b [signalCount]float64
	today, fits, weights := make([]float64, len(scores)), make([]float64, len(scores)), make([]float64, len(scores))
	for i, s := range scores {
		today[i], fits[i], weights[i] = s.Today, s.Fit, s.weight
	}
	l.LineAt0, l.LineBy = line(today, fits, weights)
	for _, job := range byJob(scores) {
		var mean signals
		var meanFit, n float64
		rows := make([]signals, len(job))
		for r, s := range job {
			for i, v := range s.X {
				rows[r][i] = scaledSignal(v, l.Usual[i], l.Spread[i])
				mean[i] += s.weight * rows[r][i]
			}
			meanFit += s.weight * s.Fit
			n += s.weight
		}
		for r, s := range job {
			y := s.Fit - meanFit/n
			for i := range signalCount {
				xi := rows[r][i] - mean[i]/n
				b[i] += s.weight * xi * y
				for k := range signalCount {
					a[i][k] += s.weight * xi * (rows[r][k] - mean[k]/n)
				}
			}
		}
	}
	for i := range signalCount {
		a[i][i] += learnRidge
	}
	w := solve(a, b)
	copy(l.Weight, w[:])
	return l
}

// line is the straight line that best says y from x, each point counting
// its weight: y at 0, and how much y rises with x (never falls).
func line(x, y, weight []float64) (at0, by float64) {
	var n, meanX, meanY, xx, xy float64
	for i, w := range weight {
		n, meanX, meanY = n+w, meanX+w*x[i], meanY+w*y[i]
	}
	if n == 0 {
		return 0, 0
	}
	meanX, meanY = meanX/n, meanY/n
	for i, w := range weight {
		xx += w * (x[i] - meanX) * (x[i] - meanX)
		xy += w * (x[i] - meanX) * (y[i] - meanY)
	}
	if xx > 0 {
		by = math.Max(0, xy/xx)
	}
	return meanY - by*meanX, by
}

// usualOf is a number's mean and spread where it is known.
func usualOf(scores []aiScore, i int) (mean, spread float64) {
	n := 0.0
	for _, s := range scores {
		if v := s.X[i]; !math.IsNaN(v) {
			mean += s.weight * v
			n += s.weight
		}
	}
	if n == 0 {
		return 0, 0
	}
	mean /= n
	for _, s := range scores {
		if v := s.X[i]; !math.IsNaN(v) {
			spread += s.weight * (v - mean) * (v - mean)
		}
	}
	spread = math.Sqrt(spread / n)
	if spread < 1e-6 { // the same for everyone: says nothing
		return mean, 0
	}
	return mean, spread
}

// solve finds w in a·w = b, a symmetric with a ridge on its diagonal (so it
// always has an answer), by elimination.
func solve(a [signalCount][signalCount]float64, b [signalCount]float64) [signalCount]float64 {
	for i := range signalCount {
		for k := i + 1; k < signalCount; k++ {
			f := a[k][i] / a[i][i]
			for c := i; c < signalCount; c++ {
				a[k][c] -= f * a[i][c]
			}
			b[k] -= f * b[i]
		}
	}
	var w [signalCount]float64
	for i := signalCount - 1; i >= 0; i-- {
		w[i] = b[i]
		for k := i + 1; k < signalCount; k++ {
			w[i] -= a[i][k] * w[k]
		}
		w[i] /= a[i][i]
	}
	return w
}
