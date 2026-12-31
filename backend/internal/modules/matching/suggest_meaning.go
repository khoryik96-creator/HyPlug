package matching

// Possible candidates by meaning: the job's title and the needs its
// description lists, read as a recruiter reads them (the meaning module),
// with the job's distinctive words in CVs counted too. Those found by
// meaning come first, each with why; then those found only by the words,
// unless meaning read them and turned them down (a procurement "Strategic
// Sourcing Manager" shares words with a talent sourcing job, not its work).

import (
	"math"
	"sort"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// MeaningMatch is a candidate found for a job by meaning.
type MeaningMatch struct {
	CandidateID string
	Score       float64
	Why         api.MeaningWhy
	Signals     MeaningSignals
	Below       bool // compared, and judged not to match: listed only if the AI would likely score them a fit
}

// MeaningSignals are the numbers a candidate was compared with a job by
// (NaN: nothing to compare): what the AI's scores are learned from.
type MeaningSignals struct {
	Read                                                   bool
	Role, RoleNow, Met, NeedMin, NeedMax, Profile, Passage float64
	Another, Same                                          bool // their best title: in another field, in the job's own
}

// MeaningFound is what meaning found for a job: how it was read, who
// matches (best first, with why), and who it read and judged not to match.
type MeaningFound struct {
	Outcome    api.MeaningOutcome
	Matches    []MeaningMatch
	NotMatched map[string]bool
	Space      string   // the model they were compared with ("" for none)
	Lines      []string // what the job's description lists, line by line, as it was read
}

// JobMeaningText is what a job is read by meaning from, besides its title:
// its description and its ad (not its employer or place: those say nothing
// about who fits), without salary figures (never sent to be read, or kept).
// What its brief asks for comes first, a line each, under a heading of its
// own (the AI worker reads the two apart: meaning/passages.py).
func JobMeaningText(j Job) string {
	var parts []string
	for _, s := range []*string{j.Description, j.AdText} {
		if t := strings.TrimSpace(redact.WithoutSalary(trimmed(s))); t != "" {
			parts = append(parts, t)
		}
	}
	text := strings.Join(parts, "\n\n")
	if len(j.Brief.needs) == 0 {
		return text
	}
	brief := BriefHeading + ":\n- " + strings.Join(j.Brief.needs, "\n- ")
	if text == "" {
		return brief
	}
	return brief + "\n\nJob description:\n" + text
}

// suggestionOrder is who to suggest, in order: by meaning first, then
// those found only by the job's words that meaning did not turn down.
func suggestionOrder(found MeaningFound, byWords []CVHit) []string {
	seen := map[string]bool{}
	var out []string
	for _, m := range found.Matches {
		if !seen[m.CandidateID] && !m.Below {
			seen[m.CandidateID] = true
			out = append(out, m.CandidateID)
		}
	}
	for _, h := range byWords {
		if !seen[h.CandidateID] && !found.NotMatched[h.CandidateID] {
			seen[h.CandidateID] = true
			out = append(out, h.CandidateID)
		}
	}
	return out
}

// One ranking for both ways of finding someone. A meaning match keeps its
// score; someone found only by the job's words scores from wordsLow (as weak
// as the weakest meaning match shown) to wordsHigh (a good one) by how
// strongly their CV has the words against the strongest; found both ways,
// the better of the two and a little more. A profile nobody has changed in
// years counts a little less: from freshYears, down to staleFloor at
// staleYears.
const (
	wordsLow, wordsHigh = 0.38, 0.6
	bothWays            = 0.05
	freshYears          = 2.0
	staleYears          = 5.0
	staleFloor          = 0.85
)

// rankSuggestions orders those suggestionOrder found, best first.
// updated is each profile's last change (missing or zero: not known);
// guard is what each one's level and job function against the job's counts
// for (missing: in full; see Guard).
func rankSuggestions(found MeaningFound, byWords []CVHit, updated map[string]time.Time, now time.Time, guard map[string]float64) []string {
	ids := suggestionOrder(found, byWords)
	bestFirst(ids, scoreSuggestions(ids, found, byWords, updated, now, guard))
	return ids
}

func bestFirst(ids []string, score map[string]float64) {
	sort.SliceStable(ids, func(i, j int) bool { return score[ids[i]] > score[ids[j]] })
}

// scoreSuggestions is what rankSuggestions ranks each of ids by.
func scoreSuggestions(ids []string, found MeaningFound, byWords []CVHit, updated map[string]time.Time, now time.Time, guard map[string]float64) map[string]float64 {
	meaning, matches := map[string]float64{}, map[string]bool{}
	for _, m := range found.Matches {
		meaning[m.CandidateID], matches[m.CandidateID] = m.Score, !m.Below
	}
	best := 0.0
	words := map[string]float64{}
	for _, h := range byWords {
		if !found.NotMatched[h.CandidateID] {
			words[h.CandidateID] = h.Rank
			best = math.Max(best, h.Rank)
		}
	}
	score := make(map[string]float64, len(ids))
	for _, id := range ids {
		m := meaning[id]
		w, byWord := words[id]
		s := m
		if byWord {
			ws := wordsLow
			if best > 0 {
				ws += (wordsHigh - wordsLow) * w / best
			}
			if matches[id] {
				s = math.Max(m, ws) + bothWays
			} else {
				s = ws
			}
		}
		g, ok := guard[id]
		if !ok {
			g = 1
		}
		score[id] = s * Freshness(updated[id], now) * g
	}
	return score
}

// Freshness is what a profile last changed at counts for: in full within
// freshYears, less each year after, staleFloor from staleYears (zero: in full).
func Freshness(updated, now time.Time) float64 {
	if updated.IsZero() {
		return 1
	}
	years := now.Sub(updated).Hours() / 24 / 365.25
	if years <= freshYears {
		return 1
	}
	return math.Max(staleFloor, 1-(1-staleFloor)*(years-freshYears)/(staleYears-freshYears))
}

// guardsFor is Guard's factor for each candidate (by their current title)
// for a job's title, for those it pushes down.
func guardsFor(jobTitle string, titles map[string]string) map[string]float64 {
	out := map[string]float64{}
	for id, t := range titles {
		if f, _ := Guard(jobTitle, t); f < 1 {
			out[id] = f
		}
	}
	return out
}
