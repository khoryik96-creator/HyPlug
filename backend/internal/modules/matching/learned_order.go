package matching

// The learned order: the numbers each possible candidate is compared by,
// and their places by the score the AI would likely give them.

import (
	"context"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const (
	learnedReach = 400 // found by the rules, for the learned order to choose from
	lift         = 50  // points added to an expected score before age counts: it may be under 0
)

// signalsOf are the numbers a candidate is compared by for a job, from their
// comparison by meaning, their title against the job's and the job's words
// in their CV (0: none). ok is false without a comparison by meaning.
func signalsOf(job reading, title string, m MeaningSignals, words float64) (x signals, ok bool) {
	if !m.Read {
		return x, false
	}
	none := math.NaN()
	x = signals{sigRole: m.Role, sigRoleNow: m.RoleNow, sigMet: m.Met, sigNeedMin: m.NeedMin, sigNeedMax: m.NeedMax,
		sigProfile: m.Profile, sigPassage: m.Passage, sigWords: words, sigAnother: yes(m.Another), sigSame: yes(m.Same),
		sigAbove: none, sigBelow: none, sigFar: none, sigFunction: none, sigPraised: none}
	if title = strings.TrimSpace(title); title == "" {
		return x, true
	}
	cand := readTitle(title, "")
	if job.levelled && cand.levelled {
		gap := float64(cand.level - job.level)
		x[sigAbove], x[sigBelow], x[sigFar] = math.Max(gap, 0), math.Max(-gap, 0), yes(math.Abs(gap) >= 3)
	}
	x[sigFunction] = yes(functionDiffers(job.families, cand.families, job.level, job.levelled, cand.level, cand.levelled))
	return x, true
}

func yes(b bool) float64 {
	if b {
		return 1
	}
	return 0
}

// compared is what a job's candidates are compared by: from their meaning
// comparison, title, the words their CV shares with the job and how near
// they are to what the AI praised (praise; those left out: not known).
func compared(j Job, found MeaningFound, briefs map[string]CandidateBrief, words, praise map[string]float64) map[string]signals {
	job := readTitle(j.Title, "")
	out := make(map[string]signals, len(found.Matches))
	for _, m := range found.Matches {
		if x, ok := signalsOf(job, trimmed(briefs[m.CandidateID].Title), m.Signals, words[m.CandidateID]); ok {
			if near, ok := praise[m.CandidateID]; ok {
				x[sigPraised] = near
			}
			out[m.CandidateID] = x
		}
	}
	return out
}

// learnedOrder puts ids in order by the score the AI would likely give each,
// a profile nobody changed in years counting less as before, and returns
// those scores (only of those it has the numbers for). today is what the
// fixed rules rank them by, for the others.
func learnedOrder(l Learned, ids []string, x map[string]signals, today map[string]float64, updated map[string]time.Time, now time.Time) map[string]float64 {
	expected := make(map[string]float64, len(ids))
	place := make(map[string]float64, len(ids))
	for _, id := range ids {
		if s, ok := x[id]; ok {
			expected[id] = l.expected(s)
			place[id] = math.Max(0, lift+expected[id]) * Freshness(updated[id], now)
			continue
		}
		place[id] = lift + l.fromRules(today[id]) // the rules counted its age
	}
	bestFirst(ids, place)
	return expected
}

// rankedList is a job's possible candidates, best first, with what found
// each; expected is the AI's likely score of those the learned order could
// place, and reasons and gaps why (nil when the fixed rules order them).
type rankedList struct {
	ids      []string
	found    MeaningFound
	hits     []CVHit
	briefs   map[string]CandidateBrief
	expected map[string]float64
	reasons  map[string][]string
	gaps     map[string][]string
}

// order is how possible candidates are put in order.
type order int

const (
	byLikelyScore order = iota // as the AI would likely score them, once that is learned (else by the fixed rules)
	byFixedRules               // the best by meaning first, whatever was learned
)

// ranked returns a job's possible candidates, best first, as the user may
// see them (exclude: left out), with what found each.
func (s *Service) ranked(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, exclude []string, limit int, by order) (out rankedList, err error) {
	var learned learnedOf
	inUse := false
	if by == byLikelyScore {
		if learned, inUse, err = s.learnedNow(ctx, tx); err != nil {
			return out, err
		}
	}
	reach := limit
	if inUse {
		reach = max(limit, learnedReach)
	}
	if out.hits, err = s.deps.CVs.SearchCVs(ctx, tx, SearchTerms(j), exclude, limit); err != nil {
		return out, err
	}
	if s.deps.Meaning != nil {
		if out.found, err = s.deps.Meaning.ForJob(ctx, tx, p, j.Title, JobMeaningText(j), exclude, out.hits, reach); err != nil {
			return out, err
		}
	}
	if out.briefs, err = s.deps.Candidates.Briefs(ctx, tx, suggestionOrder(out.found, out.hits)); err != nil {
		return out, err
	}
	updated, titles := profilesOf(out.briefs)
	// Two or more levels from the job, or another job function: pushed down (no AI needed).
	guards := guardsFor(j.Title, titles)
	for _, id := range rankSuggestions(out.found, out.hits, updated, s.now(), guards) {
		if _, ok := out.briefs[id]; ok {
			out.ids = append(out.ids, id)
		}
	}
	if !inUse || learned.Space != out.found.Space { // compared with another model, or not yet: the rules' order
		return out, nil
	}
	words, err := s.deps.CVs.WordRanks(ctx, tx, SearchTerms(j), out.ids)
	if err != nil {
		return out, err
	}
	praise, err := s.likeTheBest(ctx, tx, p, j.ID, out.ids)
	if err != nil {
		return out, err
	}
	today := scoreSuggestions(out.ids, out.found, out.hits, updated, s.now(), guards)
	x := compared(j, out.found, out.briefs, words, praise)
	out.expected = learnedOrder(learned.Learned, out.ids, x, today, updated, s.now())
	out.reasons, out.gaps = make(map[string][]string, len(x)), make(map[string][]string, len(x))
	for id, numbers := range x {
		_, note := Guard(j.Title, titles[id])
		out.reasons[id], out.gaps[id] = learned.why(numbers, note != "")
	}
	return out, nil
}

// profilesOf is each candidate's last change and current title.
func profilesOf(briefs map[string]CandidateBrief) (updated map[string]time.Time, titles map[string]string) {
	updated, titles = make(map[string]time.Time, len(briefs)), make(map[string]string, len(briefs))
	for id, b := range briefs {
		updated[id] = b.UpdatedAt
		if b.Title != nil {
			titles[id] = *b.Title
		}
	}
	return updated, titles
}
