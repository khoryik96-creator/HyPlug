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
// compared within each job, learned_fit.go), so what it learned is a few
// numbers and nothing about a person. Two of the numbers are known only of a
// job whose key requirements the AI listed (key_requirements.go): such jobs
// go by weights of their own, so the others lose nothing by it. It is
// checked on whole jobs left out of the learning, and used only when it puts
// two people in the AI's order more often than the fixed rules do
// (rankSuggestions). Pure: unit tested on made-up jobs and candidates
// (testdata/ai_scores.json).

import (
	"math"
	"sort"
)

const (
	signalsVersion = 1 // the numbers learned from: what was learned from others is not used

	learnMinJobs     = 8    // jobs with AI scores, and scores, it needs at least
	learnMinReadings = 100  //
	learnFolds       = 5    // each fifth of the jobs is left out once
	learnFair        = 100  // a job with more scores than this counts no more for them
	learnMargin      = 0.01 // the least it must beat the fixed rules by
	apart            = 10   // two scores this far apart are a pair with an order
	mostPairs        = 500  // a job's pairs count at most as many in the check

	listFit    = 40 // people the usual search leaves out: listed from this expected score, a fit as the AI scores,
	listSurely = 50 // ... or from this one, until the AI has read
	listRead   = 10 // ... this many such people and found most of them a fit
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
	sigSaid            // how much of each line of the job's description their CV says in its own words, on average
	sigKey             // the job's key requirements, once the AI listed them: how much of each their CV says, on average,
	sigKeyNear         // ... and how near it comes to each by meaning
	signalCount        // a new number goes last: until it is learned again, it counts for nothing (grown)
)

type signals [signalCount]float64

// aiScore is one AI score to learn from: the job, the numbers, what the AI
// scored them, and what the fixed rules rank them by (Unlisted: they would
// not list them at all); and for the memory (learned_memory.go) who it is of
// and the job and the person as the meaning model reads them. Keyed: the AI
// listed the job's key requirements.
type aiScore struct {
	Job        string
	Keyed      bool
	X          signals
	Fit        float64
	Today      float64
	Unlisted   bool
	Person     string
	Whole, Vec []float32
	weight     float64
}

// Learned is what was learned: each number's usual value and spread, its
// weight in points of the AI's score (Keyed: for a job whose key
// requirements the AI listed; none when learned before 1.275.0), the usual
// score, and the line from the fixed rules' score to the AI's (for those
// with no numbers to go by).
// Memory is what a point remembered from other jobs is worth in points of
// the AI's score (0: the memory is not used), and Unlisted the expected
// score from which someone the usual search leaves out is listed (0: nobody).
type Learned struct {
	Version int       `json:"version"`
	Usual   []float64 `json:"usual"`
	Spread  []float64 `json:"spread"`
	Weight  []float64 `json:"weight"`
	Keyed   []float64 `json:"keyed,omitempty"`
	Base    float64   `json:"base"`
	LineAt0 float64   `json:"lineAt0"`
	LineBy  float64   `json:"lineBy"`

	Memory   float64 `json:"memory,omitempty"`
	Unlisted float64 `json:"unlisted,omitempty"`
}

// Lesson is a learning: what was learned, from how much, and how it did on
// the jobs left out. Agreement and Before are how often two people the AI
// scored apart came in its order, learned and by the fixed rules.
type Lesson struct {
	Learned           Learned
	Memory            memory // empty when it is not used
	Readings, Jobs    int
	Agreement, Before float64
	OffBy             float64 // how far, on average, the expected score was from the AI's
	Active            bool    // enough to go by, and better than the fixed rules
}

func (l Learned) usable() bool {
	return l.Version == signalsVersion && len(l.Usual) == signalCount && len(l.Spread) == signalCount && len(l.Weight) == signalCount &&
		(len(l.Keyed) == signalCount || len(l.Keyed) == 0)
}

// grown is what was learned before a number was added: the new one counts for
// nothing until the next learning (the update's migration makes it due).
func (l Learned) grown() Learned {
	for _, list := range []*[]float64{&l.Usual, &l.Spread, &l.Weight, &l.Keyed} {
		for len(*list) > 0 && len(*list) < signalCount {
			*list = append(*list, 0)
		}
	}
	return l
}

// forJob is what was learned with the weights that count for a job: whether
// or not the AI listed its key requirements.
func (l Learned) forJob(keyed bool) Learned {
	if keyed && len(l.Keyed) > 0 {
		l.Weight = l.Keyed
	}
	return l
}

// times is what was learned with every weight this many times as large.
func (l Learned) times(by float64) Learned {
	for _, list := range []*[]float64{&l.Weight, &l.Keyed} {
		larger := make([]float64, len(*list))
		for i, w := range *list {
			larger[i] = by * w
		}
		*list = larger
	}
	return l
}

// expected is the score the AI would likely give someone with these numbers,
// for a job these weights are for (forJob).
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

// learnFrom learns from the AI's scores and checks it on jobs left out.
func learnFrom(scores []aiScore) Lesson {
	jobs := fairly(scores)
	out := Lesson{Readings: len(scores), Jobs: len(jobs)}
	if len(jobs) < learnMinJobs || len(scores) < learnMinReadings {
		return out
	}
	checked := make([]aiScore, 0, len(scores)) // everyone, scored by what was learned without their job:
	var numbers, both []float64                // by their numbers alone, and with what is remembered of other jobs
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
		m := remember(l, train, nil)
		for _, job := range byJob(left) {
			known, by := m.forJob(job[0].Whole, ""), l.forJob(job[0].Keyed)
			for _, s := range job {
				more, _ := known.points(s.Person, dot(known.toward, s.Vec))
				checked, numbers, both = append(checked, s), append(numbers, by.expected(s.X)), append(both, by.expected(s.X)+more)
			}
		}
	}
	today := make([]float64, len(checked))
	for i, s := range checked {
		today[i] = s.Today
	}
	var pairs float64
	if out.Before, pairs = agreementOn(checked, today); pairs == 0 { // the AI scored everyone alike: nothing to put in order
		return out
	}
	out.Learned = fit(scores)
	likely := numbers
	out.Agreement, _ = agreementOn(checked, numbers)
	if a, _ := agreementOn(checked, both); a >= out.Agreement {
		out.Agreement, likely, out.Memory = a, both, remember(out.Learned, scores, nil)
	}
	// Holding the weights back keeps the order right with few scores, but
	// keeps the expected scores near the middle too: put on the AI's scale
	// by how they did on the jobs left out.
	at0, by := lineTo(checked, likely)
	out.Learned = out.Learned.times(by)
	out.Learned.Base = at0 + by*out.Learned.Base
	if len(out.Memory) > 0 {
		out.Learned.Memory = by
	}
	off := 0.0
	for i, s := range checked {
		likely[i] = at0 + by*likely[i]
		off += math.Abs(ShownScore(likely[i]) - s.Fit)
	}
	out.OffBy, out.Learned.Unlisted = off/float64(len(scores)), listedFrom(checked, likely)
	// Without a rise (by 0) everyone would be expected the same: no order at all.
	out.Active = by > 0 && out.Agreement >= out.Before+learnMargin
	return out
}

// agreementOn is how often two people the AI scored apart for a job come in
// its order by these scores, and of how many pairs (a job with many counting
// as mostPairs).
func agreementOn(scores []aiScore, by []float64) (agreement, pairs float64) {
	right, at := 0.0, map[string][]float64{}
	for i, s := range scores {
		at[s.Job] = append(at[s.Job], by[i])
	}
	for _, job := range byJob(scores) {
		a, n := inOrder(job, at[job[0].Job])
		if n == 0 {
			continue
		}
		w := math.Min(n, mostPairs) / n
		right, pairs = right+a*w, pairs+n*w
	}
	if pairs == 0 {
		return 0, 0
	}
	return right / pairs, pairs
}

// listedFrom is the expected score from which someone the usual search
// leaves out is listed. What is learned mostly from people it lists says too
// much for the others: until the AI has read some of those expected to be a
// fit, and found most of them so, only the likeliest are.
func listedFrom(scores []aiScore, likely []float64) float64 {
	read, fits := 0, 0
	for i, s := range scores {
		if s.Unlisted && likely[i] >= listFit {
			read++
			if s.Fit >= listFit {
				fits++
			}
		}
	}
	if read >= listRead && 2*fits >= read {
		return listFit
	}
	return listSurely
}

// lineTo is the line from expected scores to the AI's (line).
func lineTo(scores []aiScore, likely []float64) (at0, by float64) {
	fits, weights := make([]float64, len(scores)), make([]float64, len(scores))
	for i, s := range scores {
		fits[i], weights[i] = s.Fit, s.weight
	}
	return line(likely, fits, weights)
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
