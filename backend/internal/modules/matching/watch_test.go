package matching

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func TestDueForWatchTakesTheNeverCheckedFirstThenTheLongestWaiting(t *testing.T) {
	now := time.Date(2026, 12, 17, 10, 0, 0, 0, time.UTC)
	jobs := []WatchedJob{{ID: "recent"}, {ID: "new1"}, {ID: "old"}, {ID: "older"}, {ID: "new2"}}
	checked := map[string]time.Time{
		"recent": now.Add(-10 * time.Minute), // checked within the hour: waits
		"old":    now.Add(-2 * time.Hour),
		"older":  now.Add(-5 * time.Hour),
	}
	ids := func(js []WatchedJob) []string {
		out := []string{}
		for _, j := range js {
			out = append(out, j.ID)
		}
		return out
	}
	assert.Equal(t, []string{"new1", "new2", "older", "old"}, ids(DueForWatch(jobs, checked, now, 10)))
	assert.Equal(t, []string{"new1", "new2", "older"}, ids(DueForWatch(jobs, checked, now, 3)), "at most limit a run")
	assert.Empty(t, DueForWatch(nil, checked, now, 10))
}

func TestAlertableIsAStrongOrGoodMatchOrAStrongFitNotOneTheClientTurnedDown(t *testing.T) {
	why := func(s api.MeaningWhyStrength) *api.MeaningWhy { return &api.MeaningWhy{Strength: s} }
	scope := func(fit int) *ScopeResult {
		return &ScopeResult{TalentResult: TalentResult{Fit: fit, Verdict: verdictFor(fit)}}
	}
	far := "Far more senior: Managing Director for a Business Analyst role"
	items := []Suggestion{
		{CVHit: CVHit{CandidateID: "strong"}, Why: why(api.MeaningWhyStrengthStrong)},
		{CVHit: CVHit{CandidateID: "good"}, Why: why(api.MeaningWhyStrengthGood)},
		{CVHit: CVHit{CandidateID: "partly"}, Why: why(api.MeaningWhyStrengthPossible)},
		{CVHit: CVHit{CandidateID: "words"}, ByWords: true},
		{CVHit: CVHit{CandidateID: "ai"}, Scope: scope(88)},
		{CVHit: CVHit{CandidateID: "ai-70"}, Scope: scope(70)},
		{CVHit: CVHit{CandidateID: "ai-weak"}, Why: why(api.MeaningWhyStrengthPossible), Scope: scope(30)},
		{CVHit: CVHit{CandidateID: "ai-says-no"}, Why: why(api.MeaningWhyStrengthStrong), Scope: scope(25)},
		{CVHit: CVHit{CandidateID: "other-level"}, Why: why(api.MeaningWhyStrengthStrong), Mismatch: &far, pushed: levelFarAway * otherFunction},
		{CVHit: CVHit{CandidateID: "a-step-up"}, Why: why(api.MeaningWhyStrengthGood), Mismatch: &far, pushed: levelTwoAway},
		{CVHit: CVHit{CandidateID: "turned"}, Why: why(api.MeaningWhyStrengthStrong), TurnedDown: &ClientRejection{JobTitle: "Earlier"}},
	}
	assert.Equal(t, []string{"strong", "good", "ai", "ai-70", "a-step-up"}, Alertable(items),
		"the AI's reading stands over meaning's; meaning's at another level or function is no alert")
	assert.Empty(t, Alertable(nil))
}

func TestNewSinceIsWhoArrivedAfterTheJobsFirstFullCheck(t *testing.T) {
	first := time.Date(2026, 12, 17, 9, 0, 0, 0, time.UTC)
	arrived := map[string]time.Time{"before": first.Add(-time.Hour), "after": first.Add(time.Hour), "same": first}
	found := []string{"before", "after", "same", "unknown"}
	fresh, known := NewSince(found, arrived, &first)
	assert.Equal(t, []string{"after"}, fresh)
	assert.Equal(t, []string{"before", "same", "unknown"}, known, "there all along, or not known: no alert")
	fresh, known = NewSince(found, arrived, nil)
	assert.Empty(t, fresh, "the first full check alerts on nobody")
	assert.Equal(t, found, known)
}
