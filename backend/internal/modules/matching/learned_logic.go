package matching

// The logic behind the AI's scores, beside the scores themselves: what it
// praised in the people it scored best for a job says what counts there, so
// those it has not read are compared with that too; and an expected score
// says why, as the AI's own scores do.

import (
	"context"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const (
	praisedPeople  = 5   // whose reasons count: the AI's best for the job,
	praisedReasons = 3   // ... this many of each, as the page shows them,
	praisedFit     = 40  // ... scored this or more: less is not a fit
	praisedMax     = 400 // characters of a reason

	whyPoints = 3 // points of the score a reason is worth at least
	whyMost   = 2 // reasons for an expected score, and against it
)

// praised is what the AI said for the people it scored best of these: one
// text, no names in it (the AI never sees any). "" when nobody was a fit.
func praised(results map[string]ScopeResult, ids []string) string {
	best := make([]string, 0, len(ids))
	for _, id := range ids {
		if r, ok := results[id]; ok && r.Fit >= praisedFit && len(r.Reasons) > 0 {
			best = append(best, id)
		}
	}
	bestFit(results, best)
	var out []string
	for _, id := range best[:min(praisedPeople, len(best))] {
		reasons := results[id].Reasons
		for _, r := range reasons[:min(praisedReasons, len(reasons))] {
			if r = strings.TrimRight(strings.TrimSpace(clip(r, praisedMax)), ". "); r != "" {
				out = append(out, r)
			}
		}
	}
	return strings.Join(out, ". ")
}

// bestFit orders ids by the AI's score, best first.
func bestFit(results map[string]ScopeResult, ids []string) {
	sort.Slice(ids, func(a, b int) bool {
		if fa, fb := results[ids[a]].Fit, results[ids[b]].Fit; fa != fb {
			return fa > fb
		}
		return ids[a] < ids[b]
	})
}

// likeThePraised is how near each of these candidates is, by meaning, to
// what the AI praised for the job; empty when it has read nobody who fits
// yet, or while that is being read by meaning (reading).
func (s *Service) likeThePraised(ctx context.Context, tx pgx.Tx, p authz.Principal, results map[string]ScopeResult, from, among []string) (near map[string]float64, reading bool, err error) {
	text := praised(results, from)
	if text == "" || len(among) == 0 {
		return nil, false, nil
	}
	return s.deps.Meaning.Near(ctx, tx, p, text, among)
}

// likeTheBest is likeThePraised for a job's page: by what the AI praised in
// its best for the job, but for those who withdrew consent. While that is
// being read by meaning nobody is compared with it yet: the next look does.
func (s *Service) likeTheBest(ctx context.Context, tx pgx.Tx, p authz.Principal, st scopeState, among []string) (map[string]float64, error) {
	ids := make([]string, 0, len(st.results))
	for id, r := range st.results {
		if r.Fit >= praisedFit {
			ids = append(ids, id)
		}
	}
	bestFit(st.results, ids)
	var from []string
	for _, id := range ids {
		if len(from) == praisedPeople {
			break
		}
		if no, err := s.consentWithdrawn(ctx, tx, id); err != nil {
			return nil, err
		} else if !no {
			from = append(from, id)
		}
	}
	near, _, err := s.likeThePraised(ctx, tx, p, st.results, from, among)
	return near, err
}

// why says what an expected score comes from, in words: what speaks for
// the candidate and what against, the most telling first. Each is said only
// when it is true of them, whatever was learned (a number can count against
// people, by chance or beside another like it: then less of it is no
// praise); noted: the level and function guard's note says what is wrong
// with those already. own and alike are the points of their score that come
// from what the AI said of them, and of people like them, on other jobs;
// lines, the lines of the job's description to name.
func (l Learned) why(x signals, noted bool, own, alike float64, lines linesOf) (reasons, gaps []string) {
	worth := func(of ...int) float64 {
		sum := 0.0
		for _, i := range of {
			sum += l.Weight[i] * scaledSignal(x[i], l.Usual[i], l.Spread[i])
		}
		return sum
	}
	type point struct {
		text  string
		worth float64
	}
	var points []point
	say := func(worth float64, good, bad string) {
		switch {
		case worth >= whyPoints && good != "":
			points = append(points, point{good, worth})
		case worth <= -whyPoints && bad != "":
			points = append(points, point{bad, worth})
		}
	}
	// sayOf says more or less of some numbers: more only of someone who has
	// more of them than usual, less only of someone who has less.
	sayOf := func(more, less string, of ...int) {
		has := 0.0
		for _, i := range of {
			has += scaledSignal(x[i], l.Usual[i], l.Spread[i])
		}
		if has <= 0 {
			more = ""
		}
		if has >= 0 {
			less = ""
		}
		say(worth(of...), more, less)
	}
	sayOf("Titles close to this job", "Titles less close to this job", sigRole, sigRoleNow)
	covers, less := "CV covers what the job asks for", "CV covers less of what the job asks for"
	if lines.most != "" {
		covers += ", such as “" + lines.most + "”"
	}
	littleOn := ""
	if lines.least != "" {
		littleOn = "CV says little on “" + lines.least + "”"
		less = littleOn
	}
	sayOf(covers, less, sigMet, sigNeedMin, sigNeedMax, sigPassage, sigProfile, sigSaid)
	sayOf("CV has the job's key words", "Fewer of the job's key words in the CV", sigWords)
	sayOf("Like the people the AI scored best for this job", "Less like the people the AI scored best for this job", sigPraised)
	good, bad := "", ""
	if x[sigSame] == 1 && x[sigFunction] != 1 {
		good = "Same line of work"
	}
	if x[sigAnother] == 1 || x[sigFunction] == 1 {
		bad = "Another line of work"
	}
	if noted {
		bad = ""
	}
	say(worth(sigAnother, sigSame, sigFunction), good, bad)
	good, bad = "", ""
	switch above, below := x[sigAbove], x[sigBelow]; {
	case above > 0:
		bad = levels(above) + " above the job"
	case below > 0:
		bad = levels(below) + " below the job"
	case above == 0 && below == 0:
		good = "At the job's level"
	}
	if noted {
		bad = ""
	}
	say(worth(sigAbove, sigBelow, sigFar), good, bad)
	say(own, "AI scored them above expectation on other jobs", "AI scored them below expectation on other jobs")
	say(alike, "AI scored people like them above expectation", "AI scored people like them below expectation")

	sort.SliceStable(points, func(a, b int) bool { return math.Abs(points[a].worth) > math.Abs(points[b].worth) })
	for _, p := range points {
		if p.worth > 0 && len(reasons) < whyMost {
			reasons = append(reasons, p.text)
		} else if p.worth < 0 && len(gaps) < whyMost {
			gaps = append(gaps, p.text)
		}
	}
	if littleOn != "" && len(gaps) < whyMost && !slices.Contains(gaps, littleOn) { // true of them, however much it weighs
		gaps = append(gaps, littleOn)
	}
	return reasons, gaps
}

func levels(n float64) string {
	if n == 1 {
		return "1 level"
	}
	return fmt.Sprintf("%.0f levels", n)
}
