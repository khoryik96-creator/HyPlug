package matching

// Possible candidates remember what the AI said on other jobs: someone it
// scored above what their numbers say (learned.go) is likely to be scored
// so again for a job like that one, and so, less, are people like them. The
// other way round for those it scored below. What the AI has read for the
// job itself counts at once, the same way.
//
// It is a second regression, on what the numbers left over, over how alike
// the jobs are and how alike the people are (by meaning), the same person
// counting once more. All of it comes down to one direction a job among the
// meaning model's numbers (the taste: people nearer to it were scored above
// their numbers) and each scored person's own points, so a new job's people
// are compared with a few numbers, not with everyone ever scored. Pure:
// unit tested on made-up jobs and candidates.

const (
	memoryRidge = 1    // how much of what the numbers left over it takes for the AI's own wavering
	memorySteps = 200  // of the solving, at most,
	memoryClose = 1e-3 // ... until what is left is this part of it
)

// remembered is one person's part in the memory of a job: the points it
// adds for them again on a job just like it, and how far above their
// numbers the AI scored them there (under 0: below).
type remembered struct{ Points, Above float64 }

// jobMemory is what the AI's scores for one job said beyond the numbers.
type jobMemory struct {
	Job    string
	Whole  []float32 // the job, as the meaning model reads it
	Taste  []float32 // the direction the AI's favourites lie in, by their points
	People map[string]remembered
}

type memory []jobMemory

// recalled is what the memory says for one job: the taste of the jobs like
// it, and what it knows of each person it saw there.
type recalled struct {
	toward []float32
	own    map[string]remembered
}

// forJob is what is remembered for a job, by how like it each past job is;
// except is left out (its scores count as they are now).
func (m memory) forJob(whole []float32, except string) recalled {
	out := recalled{own: map[string]remembered{}}
	for _, past := range m {
		if past.Job != except {
			out.add(past, dot(whole, past.Whole))
		}
	}
	return out
}

func (r *recalled) add(past jobMemory, like float64) {
	if r.toward == nil {
		r.toward = make([]float32, len(past.Taste))
	}
	for i, v := range past.Taste {
		r.toward[i] += float32(like) * v
	}
	for id, p := range past.People {
		o := r.own[id]
		r.own[id] = remembered{Points: o.Points + like*p.Points, Above: o.Above + like*p.Above}
	}
}

// points is what the memory adds to someone's expected score: along is how
// far they lie along the taste (recalled.toward). own is the part that
// comes from their own scores, 0 when those say the opposite.
func (r recalled) points(id string, along float64) (all, own float64) {
	o := r.own[id]
	all = along + o.Points
	if o.Points*o.Above > 0 { // counted as the same person, and as someone just like them
		own = 2 * o.Points
	}
	return all, own
}

// andHere counts what the AI has said for the job itself so far as it will
// be remembered: beyond the numbers, and beyond what its other jobs said of
// these people already.
func (r *recalled) andHere(l Learned, scores []aiScore) {
	if len(scores) < 2 || l.Memory <= 0 { // one score says nothing of who is better
		return
	}
	fairly(scores)
	weight := make([]float64, len(l.Weight)) // as learned, before it was put on the AI's scale
	for i, w := range l.Weight {
		weight[i] = w / l.Memory
	}
	l.Weight = weight
	for _, here := range remember(l, scores, func(s aiScore) float64 {
		known, _ := r.points(s.Person, dot(r.toward, s.Vec))
		return known
	}) {
		r.add(here, 1)
	}
}

// remember finds what the AI's scores say beyond the numbers l learned
// (before they are put on the AI's scale), and beyond what is already known
// of these people for these jobs (nil: nothing).
func remember(l Learned, scores []aiScore, already func(aiScore) float64) memory {
	var out memory
	var known scoredPeople
	for _, job := range byJob(scores) {
		if len(job[0].Whole) == 0 {
			continue
		}
		// Compared within the job: one with few fits is no fault of its
		// people, and what was expected of all of them alike says nothing.
		over := within(job, func(s aiScore) float64 { return s.Fit - l.expected(s.X) })
		left := over
		if already != nil {
			left = within(job, func(s aiScore) float64 { return s.Fit - l.expected(s.X) - already(s) })
		}
		m := jobMemory{Job: job[0].Job, Whole: job[0].Whole, Taste: make([]float32, len(job[0].Whole)), People: map[string]remembered{}}
		for i, s := range job {
			known.add(len(out), s, over[i], left[i])
		}
		out = append(out, m)
	}
	if len(out) == 0 {
		return nil
	}
	known.size, known.like = len(out[0].Whole), make([][]float64, len(out))
	for i := range out {
		known.like[i] = make([]float64, len(out))
		for k := range out {
			known.like[i][k] = dot(out[i].Whole, out[k].Whole)
		}
	}
	for r, p := range known.solve() {
		m := out[known.job[r]]
		addTo(m.Taste, known.vec[r], p)
		m.People[known.id[r]] = remembered{Points: p, Above: known.over[r]}
	}
	return out
}

// scoredPeople is the regression's rows: whom the AI scored for which job,
// and how far above their numbers.
type scoredPeople struct {
	job        []int // of each score
	id         []string
	vec        [][]float32
	over, left []float64   // above the numbers; ... and above what is known already
	like       [][]float64 // how alike the jobs are
	same       map[string][]int
	size       int // of the meaning model's numbers
}

func (k *scoredPeople) add(job int, s aiScore, over, left float64) {
	if k.same == nil {
		k.same = map[string][]int{}
	}
	k.same[s.Person] = append(k.same[s.Person], len(k.id))
	k.job, k.id, k.vec = append(k.job, job), append(k.id, s.Person), append(k.vec, s.Vec)
	k.over, k.left = append(k.over, over), append(k.left, left)
}

// within is a number of each of a job's scored people, against the job's mean.
func within(job []aiScore, of func(aiScore) float64) []float64 {
	out := make([]float64, len(job))
	mean, n := 0.0, 0.0
	for i, s := range job {
		out[i] = of(s)
		mean, n = mean+s.weight*out[i], n+s.weight
	}
	for i := range out {
		out[i] -= mean / n
	}
	return out
}

// solve finds each score's points: the ridge regression's dual weights, by
// conjugate gradients, as thousands of scores make too large a table of
// everyone against everyone.
func (k *scoredPeople) solve() []float64 {
	n := len(k.left)
	points, left, way := make([]float64, n), make([]float64, n), make([]float64, n)
	copy(left, k.left)
	copy(way, k.left)
	size := square(left)
	enough := size * memoryClose * memoryClose
	for range memorySteps {
		if size <= enough {
			break
		}
		moved := k.times(way)
		step := 0.0
		for i := range n {
			step += way[i] * moved[i]
		}
		step = size / step
		for i := range n {
			points[i] += step * way[i]
			left[i] -= step * moved[i]
		}
		next := square(left)
		for i := range n {
			way[i] = left[i] + next/size*way[i]
		}
		size = next
	}
	return points
}

// times is the regression's table times these points, without making it.
func (k *scoredPeople) times(points []float64) []float64 {
	taste, toward := make([][]float32, len(k.like)), make([][]float32, len(k.like))
	for i := range taste {
		taste[i], toward[i] = make([]float32, k.size), make([]float32, k.size)
	}
	for r, p := range points {
		addTo(taste[k.job[r]], k.vec[r], p)
	}
	for i := range toward {
		for j, like := range k.like[i] {
			addTo(toward[i], taste[j], like)
		}
	}
	out := make([]float64, len(points))
	for r, p := range points {
		out[r] = memoryRidge*p + dot(toward[k.job[r]], k.vec[r])
		for _, other := range k.same[k.id[r]] {
			out[r] += k.like[k.job[r]][k.job[other]] * points[other]
		}
	}
	return out
}

func dot(a, b []float32) float64 {
	sum := 0.0
	for i := range min(len(a), len(b)) {
		sum += float64(a[i]) * float64(b[i])
	}
	return sum
}

func addTo(sum, v []float32, times float64) {
	for i := range min(len(sum), len(v)) {
		sum[i] += float32(times) * v[i]
	}
}

func square(v []float64) float64 {
	sum := 0.0
	for _, x := range v {
		sum += x * x
	}
	return sum
}
