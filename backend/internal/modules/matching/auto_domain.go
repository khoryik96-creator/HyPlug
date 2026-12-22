package matching

// The AI's automatic check (1.252.0), as pure rules: which open jobs a new
// profile is sent to the AI with (the closest by meaning and words, pushed
// down by the level and function guard, at most autoJobsPerProfile), and
// which pairs are already checked from the same texts.

import (
	"regexp"
	"sort"
	"strings"
	"time"
)

const (
	autoDailyPairs     = 200             // the day's cap unless the company sets one
	autoProfileDelay   = 3 * time.Minute // a profile's details and reading by meaning come first
	autoJobsPerProfile = 10              // open jobs a new profile is checked against at most
	autoProfilesPerRun = 50              // profiles checked in one run (the rest in the next)
	autoOpenJobs       = 200             // open jobs looked at, the most recently changed first
	autoJobCandidates  = 20              // a new job's top possible candidates checked (one AI answer)
	autoJobText        = 8000            // characters of the job's text an automatic check sends
	// shortlistFloor: a pair scoring under it is not worth the AI's time (as
	// weak as the weakest possible candidate shown); minShare: the least of a
	// job's distinctive words a CV must have to count by words alone.
	shortlistFloor = 0.38
	minShare       = 0.2
)

// JobFit is how close a job is to a candidate, to choose which jobs the AI
// checks them against.
type JobFit struct {
	JobID string
	Score float64
}

// ShortlistScore is how close a candidate is to a job without the AI: their
// meaning score (when meaning found them), or, with share of the job's
// distinctive words in their CV, as possible candidates are ranked; then the
// level and function guard.
func ShortlistScore(meaning float64, byMeaning bool, share, guard float64) float64 {
	s := 0.0
	if byMeaning {
		s = meaning
	}
	if share >= minShare {
		ws := wordsLow + (wordsHigh-wordsLow)*min(1, share)
		if byMeaning {
			s = max(s, ws) + bothWays
		} else {
			s = ws
		}
	}
	return s * guard
}

// Shortlist is the jobs worth checking a candidate against: those scoring
// at least shortlistFloor, best first, at most autoJobsPerProfile.
func Shortlist(fits []JobFit) []JobFit {
	var out []JobFit
	for _, f := range fits {
		if f.Score >= shortlistFloor {
			out = append(out, f)
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Score != out[j].Score {
			return out[i].Score > out[j].Score
		}
		return out[i].JobID < out[j].JobID
	})
	return out[:min(len(out), autoJobsPerProfile)]
}

var termSpace = regexp.MustCompile(`[^\p{L}\p{N}+#]+`)

// wordsOf is a text as WordShare compares it: lower case, words only, with spaces around.
func wordsOf(text string) string {
	return " " + strings.Join(strings.Fields(termSpace.ReplaceAllString(strings.ToLower(text), " ")), " ") + " "
}

// WordShare is how much of a job's distinctive words (weighted) a CV has, 0
// to 1 (cv as wordsOf gives it).
func WordShare(terms []SearchTerm, cv string) float64 {
	var all, have float64
	for _, t := range terms {
		w := float64(t.Weight)
		all += w
		if strings.Contains(cv, wordsOf(t.Text)) {
			have += w
		}
	}
	if all == 0 {
		return 0
	}
	return have / all
}

// PairCheck is a version of a pair's texts the AI has read.
type PairCheck struct{ JobHash, CVHash string }

// Checked says whether the AI read this candidate for the job from these
// very texts (versions: those it read them from).
func Checked(versions []PairCheck, jobHash, cvHash string) bool {
	for _, v := range versions {
		if v.JobHash == jobHash && v.CVHash == cvHash {
			return true
		}
	}
	return false
}
