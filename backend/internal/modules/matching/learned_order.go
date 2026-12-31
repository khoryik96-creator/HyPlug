package matching

// The learned order: the numbers each possible candidate is compared by,
// what is remembered of other jobs, and their places by the score the AI
// would likely give them. It chooses from everyone compared, not only from
// those the fixed rules find.

import (
	"context"
	"math"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

const lift = 50 // points added to an expected score before age counts: it may be under 0

// inCVs is what of a job is in each candidate's CV: its distinctive words
// (words), how much of each line its description lists (said; nil: it
// lists nothing), and of its key requirements. None: left out.
type inCVs struct {
	words, said map[string]float64
	key         inKey
}

// signalsOf are the numbers a candidate is compared by for a job, from their
// comparison by meaning, their title against the job's, the job's words in
// their CV (0: none) and how much of its description's lines the CV says
// (NaN: not known). ok is false without a comparison by meaning.
func signalsOf(job reading, title string, m MeaningSignals, words, said float64) (x signals, ok bool) {
	if !m.Read {
		return x, false
	}
	none := math.NaN()
	x = signals{sigRole: m.Role, sigRoleNow: m.RoleNow, sigMet: m.Met, sigNeedMin: m.NeedMin, sigNeedMax: m.NeedMax,
		sigProfile: m.Profile, sigPassage: m.Passage, sigWords: words, sigSaid: said, sigAnother: yes(m.Another), sigSame: yes(m.Same),
		sigAbove: none, sigBelow: none, sigFar: none, sigFunction: none, sigPraised: none, sigKey: none, sigKeyNear: none}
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
// comparison, title, what of the job is in their CV and how near they are to
// what the AI praised (praise; those left out: not known).
func compared(j Job, found MeaningFound, briefs map[string]CandidateBrief, cvs inCVs, praise map[string]float64) map[string]signals {
	job := readTitle(j.Title, "")
	out := make(map[string]signals, len(found.Matches))
	for _, m := range found.Matches {
		said, hasCV := math.NaN(), !math.IsNaN(m.Signals.Passage)
		if cvs.said != nil && hasCV {
			said = cvs.said[m.CandidateID]
		}
		if x, ok := signalsOf(job, trimmed(briefs[m.CandidateID].Title), m.Signals, cvs.words[m.CandidateID], said); ok {
			if hasCV {
				x[sigKey], x[sigKeyNear] = cvs.key.of(m.CandidateID)
			}
			if near, ok := praise[m.CandidateID]; ok {
				x[sigPraised] = near
			}
			out[m.CandidateID] = x
		}
	}
	return out
}

// learnedOrder puts ids in order by the score the AI would likely give each,
// a profile nobody changed in years counting less as before. today is what
// the fixed rules rank them by, for those without an expected score.
func learnedOrder(l Learned, ids []string, expected, today map[string]float64, updated map[string]time.Time, now time.Time) {
	place := make(map[string]float64, len(ids))
	for _, id := range ids {
		if e, ok := expected[id]; ok {
			place[id] = math.Max(0, lift+e) * Freshness(updated[id], now)
			continue
		}
		place[id] = lift + l.fromRules(today[id]) // the rules counted its age
	}
	bestFirst(ids, place)
}

// rankedList is a job's possible candidates, best first, with what found
// each: why meaning did, or the job's words in their CV (hits); expected is
// the AI's likely score of those the learned order could place, and reasons
// and gaps why (nil when the fixed rules order them); key, what the AI
// listed the job asks for, once they are compared with it.
type rankedList struct {
	ids      []string
	found    MeaningFound
	why      map[string]MeaningMatch
	hits     []CVHit
	briefs   map[string]CandidateBrief
	expected map[string]float64
	reasons  map[string][]string
	gaps     map[string][]string
	key      []string
	further  []MeaningMatch // the next best by meaning, whom the list leaves out (who is worth a call again, again.go)
}

// order is how possible candidates are put in order.
type order int

const (
	byLikelyScore order = iota // as the AI would likely score them, once that is learned (else by the fixed rules)
	byFixedRules               // the best by meaning first, whatever was learned
)

// ranked returns a job's possible candidates, best first, as the user may
// see them (exclude: left out), with what found each: at least limit of
// those the fixed rules find, when there are as many.
func (s *Service) ranked(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, exclude []string, limit int, by order) (out rankedList, err error) {
	var learned learnedOf
	inUse := false
	if by == byLikelyScore {
		if learned, inUse, err = s.learnedNow(ctx, tx); err != nil {
			return out, err
		}
	}
	reach := limit
	switch {
	case inUse:
		reach = 0 // everyone compared
	case s.deps.Past != nil:
		reach = max(limit, againReach) // those beyond limit are only looked at for who is worth a call again
	}
	if out.hits, err = s.deps.CVs.SearchCVs(ctx, tx, SearchTerms(j), exclude, limit); err != nil {
		return out, err
	}
	if s.deps.Meaning != nil {
		if out.found, err = s.deps.Meaning.ForJob(ctx, tx, p, j.Title, JobMeaningText(j), exclude, out.hits, reach); err != nil {
			return out, err
		}
	}
	if reach > limit && len(out.found.Matches) > limit {
		out.found.Matches, out.further = out.found.Matches[:limit], out.found.Matches[limit:]
	}
	inUse = inUse && learned.Space == out.found.Space // else compared with another model, or not yet: the rules' order
	among := suggestionOrder(out.found, out.hits)
	var leftOut, unlisted []string
	out.why, leftOut = whyFound(out.found, among)
	if inUse && learned.Unlisted > 0 {
		unlisted = leftOut
	}
	if out.briefs, err = s.deps.Candidates.Briefs(ctx, tx, append(among, unlisted...)); err != nil {
		return out, err
	}
	updated, titles := profilesOf(out.briefs)
	// Two or more levels from the job, or another job function: pushed down (no AI needed).
	guards := guardsFor(j.Title, titles)
	out.ids = seen(out.briefs, rankSuggestions(out.found, out.hits, updated, s.now(), guards))
	if !inUse {
		return out, nil
	}
	return out, s.orderAsLearned(ctx, tx, p, j, learned, &out, seen(out.briefs, unlisted), updated, titles, guards)
}

// orderAsLearned puts the list in the learned order, with those the usual
// search leaves out (unlisted) whom the AI would likely score a fit.
func (s *Service) orderAsLearned(ctx context.Context, tx pgx.Tx, p authz.Principal, j Job, learned learnedOf, out *rankedList,
	unlisted []string, updated map[string]time.Time, titles map[string]string, guards map[string]float64,
) error {
	everyone := append(append([]string{}, out.ids...), unlisted...)
	var cvs inCVs
	var err error
	if cvs.words, err = s.deps.CVs.WordRanks(ctx, tx, SearchTerms(j), everyone); err != nil {
		return err
	}
	if cvs.said, err = s.linesSaid(ctx, tx, out.found.Lines, everyone); err != nil {
		return err
	}
	if cvs.key, _, err = s.keyIn(ctx, tx, p, j, everyone); err != nil {
		return err
	}
	out.key = cvs.key.list
	learned.Learned = learned.forJob(len(out.key) > 0)
	var st scopeState
	if j.ID != "" { // else a lead's ad: the AI scored nobody for it
		if st, err = s.scopeOf(ctx, tx, j.ID, JobVersion(j)); err != nil {
			return err
		}
	}
	praise, err := s.likeTheBest(ctx, tx, p, st, everyone)
	if err != nil {
		return err
	}
	known, along, err := s.recall(ctx, tx, p, j, st, learned, everyone)
	if err != nil {
		return err
	}
	x := compared(j, out.found, out.briefs, cvs, praise)
	out.expected = make(map[string]float64, len(everyone))
	for _, id := range everyone {
		if numbers, ok := x[id]; ok {
			more, _ := known.points(id, along[id])
			out.expected[id] = learned.expected(numbers) + learned.Memory*more
		}
	}
	for _, id := range unlisted {
		if e, ok := out.expected[id]; ok && e >= learned.Unlisted {
			out.ids = append(out.ids, id)
		}
	}
	today := scoreSuggestions(out.ids, out.found, out.hits, updated, s.now(), guards)
	learnedOrder(learned.Learned, out.ids, out.expected, today, updated, s.now())
	lines, err := s.namedLines(ctx, tx, out.found.Lines, cvs.key, out.ids[:min(len(out.ids), namedFor)])
	if err != nil {
		return err
	}
	out.reasons, out.gaps = make(map[string][]string, len(out.ids)), make(map[string][]string, len(out.ids))
	for _, id := range out.ids {
		if numbers, ok := x[id]; ok {
			_, note := Guard(j.Title, titles[id])
			all, own := known.points(id, along[id])
			named := lines[id]
			if math.IsNaN(numbers[sigPassage]) { // no CV
				named = linesOf{}
			}
			out.reasons[id], out.gaps[id] = learned.why(numbers, note != "", learned.Memory*own, learned.Memory*(all-own), named)
		}
	}
	return nil
}

// whyFound is how meaning compared each candidate, but for those the usual
// search lists though meaning judged them not to match: they are there for
// the job's words in their CV, and say so. leftOut is who else was compared
// and judged not to match.
func whyFound(found MeaningFound, listed []string) (why map[string]MeaningMatch, leftOut []string) {
	in := make(map[string]bool, len(listed))
	for _, id := range listed {
		in[id] = true
	}
	why = make(map[string]MeaningMatch, len(found.Matches))
	for _, m := range found.Matches {
		switch {
		case !m.Below:
			why[m.CandidateID] = m
		case !in[m.CandidateID]:
			why[m.CandidateID], leftOut = m, append(leftOut, m.CandidateID)
		}
	}
	return why, leftOut
}

// seen is those of ids the user may see (who has a brief).
func seen(briefs map[string]CandidateBrief, ids []string) []string {
	var out []string
	for _, id := range ids {
		if _, ok := briefs[id]; ok {
			out = append(out, id)
		}
	}
	return out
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
