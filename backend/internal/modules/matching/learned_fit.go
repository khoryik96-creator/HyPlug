package matching

// The regression behind the learned order (learned.go): how each number is
// put on its own scale, and the weights that best say the AI's scores.

import "math"

const (
	learnRidge = 100 // how strongly the weights are held back while there is little to learn from
	farthest   = 4   // spreads from the usual a number counts for at most

	keyMinJobs = 3 // jobs with a list of key requirements that say what is usual of such lists;
	// until then what was usual of those tried when this was made is:
	keyUsual, keySpread         = 0.35, 0.2  // of the share of their words in a CV,
	keyNearUsual, keyNearSpread = 0.16, 0.07 // ... and of how near a CV comes to them
)

func scaledSignal(v, usual, spread float64) float64 {
	if math.IsNaN(v) || spread <= 0 {
		return 0
	}
	return math.Max(-farthest, math.Min(farthest, (v-usual)/spread))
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
	keyed := map[string]bool{}
	for _, s := range scores {
		if s.Keyed {
			keyed[s.Job] = true
		}
	}
	for i := range signalCount {
		l.Usual[i], l.Spread[i] = usualOf(scores, i)
	}
	if len(keyed) < keyMinJobs {
		l.Usual[sigKey], l.Spread[sigKey] = keyUsual, keySpread
		l.Usual[sigKeyNear], l.Spread[sigKeyNear] = keyNearUsual, keyNearSpread
	}
	today, fits, weights := make([]float64, len(scores)), make([]float64, len(scores)), make([]float64, len(scores))
	for i, s := range scores {
		today[i], fits[i], weights[i] = s.Today, s.Fit, s.weight
	}
	l.LineAt0, l.LineBy = line(today, fits, weights)
	jobs := byJob(scores)
	l.Weight, l.Keyed = l.weights(jobs, false), l.weights(jobs, true)
	return l
}

// weights is what each number is worth, learned from all these jobs: for a
// job whose key requirements the AI listed (keyed), or for one without.
func (l Learned) weights(jobs [][]aiScore, keyed bool) []float64 {
	var a [signalCount][signalCount]float64
	var b [signalCount]float64
	for _, job := range jobs {
		var mean signals
		var meanFit, n float64
		rows := make([]signals, len(job))
		for r, s := range job {
			rows[r] = l.scaled(s, keyed)
			for i, v := range rows[r] {
				mean[i] += s.weight * v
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
	return w[:]
}

// scaled is a score's numbers, each on its own scale, to learn those weights
// from. A job without a list teaches the weights of one with a list too:
// what its description lists stands in for what the AI would have listed.
func (l Learned) scaled(s aiScore, keyed bool) signals {
	var row signals
	for i, v := range s.X {
		row[i] = scaledSignal(v, l.Usual[i], l.Spread[i])
	}
	switch {
	case !keyed:
		row[sigKey], row[sigKeyNear] = 0, 0
	case !s.Keyed:
		row[sigKey], row[sigKeyNear] = row[sigSaid], row[sigMet]
	}
	return row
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
