package matching

// An AI candidate search's next rounds ("Rank the next"), as pure functions:
// who a next round may not send again, and a search with its rounds shown
// as one shortlist.

import "sort"

// TalentRound is a search, or one of its next rounds, as saved.
type TalentRound struct {
	Status     string // queued, done or failed
	Sent       []string
	Results    []TalentResult
	Considered int
	Error      *string
	Stale      bool // queued so long that its AI job died
}

// waiting is a round the AI may still answer.
func (r TalentRound) waiting() bool { return r.Status == "queued" && !r.Stale }

// counts is a round whose candidates are ranked, or being ranked.
func (r TalentRound) counts() bool { return r.Status == "done" || r.waiting() }

// RankedTalent is one candidate on the shortlist, and the round that ranked them.
type RankedTalent struct {
	TalentResult
	Round int
}

// TalentView is a search and its next rounds as one shortlist.
type TalentView struct {
	Results    []RankedTalent // best fit first
	Sent       int            // ranked by the first round, and the next rounds answered
	Ranking    int            // being ranked by a next round now
	Rounds     int            // the first, and each next round ranked or being ranked
	Considered int            // found by the search, when last searched
	Left       int            // about how many found are not ranked yet
	RoundError *string        // why the latest next round failed
}

// TalentStale is what a round that waited too long says.
const TalentStale = "It took too long: the AI did not answer. Try again."

// MergeTalentRounds shows a search and its next rounds (oldest first) as one
// shortlist: each candidate once (their best fit), best first, numbered by
// the rounds that count (a failed round is skipped).
func MergeTalentRounds(first TalentRound, next []TalentRound) TalentView {
	v := TalentView{Rounds: 1, Sent: len(first.Sent), Considered: first.Considered}
	best := map[string]int{} // candidate -> index in v.Results
	add := func(r TalentRound, round int) {
		if r.Status != "done" {
			return
		}
		for _, x := range r.Results {
			if i, ok := best[x.CandidateID]; ok {
				if x.Fit > v.Results[i].Fit {
					v.Results[i] = RankedTalent{x, round}
				}
				continue
			}
			best[x.CandidateID] = len(v.Results)
			v.Results = append(v.Results, RankedTalent{x, round})
		}
	}
	add(first, 1)
	for _, r := range next {
		v.Considered = r.Considered
		if !r.counts() {
			continue
		}
		v.Rounds++
		if r.waiting() {
			v.Ranking += len(r.Sent)
			continue
		}
		v.Sent += len(r.Sent)
		add(r, v.Rounds)
	}
	if n := len(next); n > 0 {
		switch last := next[n-1]; {
		case last.Status == "failed":
			v.RoundError = last.Error
		case last.Status == "queued" && last.Stale:
			msg := TalentStale
			v.RoundError = &msg
		}
	}
	v.Left = max(v.Considered-v.Sent-v.Ranking, 0)
	sort.SliceStable(v.Results, func(i, j int) bool { return v.Results[i].Fit > v.Results[j].Fit })
	return v
}

// TalentRoundBlock says why a search cannot rank more yet ("" when it can).
func TalentRoundBlock(first TalentRound, next []TalentRound) string {
	switch {
	case first.waiting():
		return "The AI is still ranking this search. Rank more once it is done."
	case first.Status != "done":
		return "This search did not finish. Start it again."
	}
	for _, r := range next {
		if r.waiting() {
			return "The AI is still ranking the next ones. Rank more once it is done."
		}
	}
	return ""
}

// TalentRanked is everyone a next round may not send again: those ranked,
// or being ranked (a failed round's candidates may be sent again).
func TalentRanked(first TalentRound, next []TalentRound) map[string]bool {
	out := map[string]bool{}
	for _, r := range append([]TalentRound{first}, next...) {
		if r.counts() {
			for _, id := range r.Sent {
				out[id] = true
			}
		}
	}
	return out
}
