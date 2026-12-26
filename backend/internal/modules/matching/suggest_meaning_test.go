package matching

import (
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

// Those found by meaning come first; then those found only by the job's
// words, unless meaning read them and turned them down (they share words
// with the job, not its work); someone found both ways comes once.
func TestPossibleCandidatesByMeaningFirstThenByWordsMeaningDidNotTurnDown(t *testing.T) {
	t.Parallel()
	found := MeaningFound{
		Matches:    []MeaningMatch{{CandidateID: "recruiter"}, {CandidateID: "headhunter"}},
		NotMatched: map[string]bool{"buyer": true},
	}
	words := []CVHit{{CandidateID: "buyer"}, {CandidateID: "headhunter"}, {CandidateID: "not-read-yet"}}
	assert.Equal(t, []string{"recruiter", "headhunter", "not-read-yet"}, suggestionOrder(found, words))
	assert.Equal(t, []string{"buyer", "headhunter", "not-read-yet"}, suggestionOrder(MeaningFound{}, words), "without meaning: by words")
}

// A job is read by meaning from its description and ad, without salary
// figures (they are never sent to be read, nor kept with the reading).
func TestAJobIsReadByMeaningWithoutItsSalary(t *testing.T) {
	t.Parallel()
	desc := "Handle full set of accounts.\nSalary: RM 4,500 - 5,500 per month\nLiaise with auditors."
	ad := "Accounts Executive wanted. Basic pay: RM5000 + bonus"
	got := JobMeaningText(Job{Title: "Accounts Executive", Description: &desc, AdText: &ad})
	assert.Contains(t, got, "Handle full set of accounts.")
	assert.Contains(t, got, "Liaise with auditors.")
	assert.NotContains(t, got, "4,500")
	assert.NotContains(t, got, "5000")
}

// Both ways of finding someone make one ranking: a strong keyword match comes
// before a weak meaning match, someone found both ways a little higher, and a
// profile unchanged for years a little lower.
func TestPossibleCandidatesAreOneRankingWhicheverWayTheyWereFound(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 11, 29, 0, 0, 0, 0, time.UTC)
	found := MeaningFound{
		Matches: []MeaningMatch{{CandidateID: "strong", Score: 0.7}, {CandidateID: "both", Score: 0.5}, {CandidateID: "weak", Score: 0.4}},
	}
	words := []CVHit{{CandidateID: "acca", Rank: 1}, {CandidateID: "both", Rank: 0.5}, {CandidateID: "few-words", Rank: 0.05}}
	assert.Equal(t, []string{"strong", "acca", "both", "weak", "few-words"}, rankSuggestions(found, words, nil, now, nil),
		"the strongest keyword match among the good meaning ones; the weakest after the weakest meaning match")
	compared := found // everyone compared, those judged not to match too
	compared.Matches = append(slices.Clone(found.Matches), MeaningMatch{CandidateID: "few-words", Score: 0.2, Below: true}, MeaningMatch{CandidateID: "acca", Score: 0.3, Below: true})
	assert.Equal(t, []string{"strong", "acca", "both", "weak", "few-words"}, rankSuggestions(compared, words, nil, now, nil),
		"found by the words alone, whoever else was compared: not found both ways")

	words = []CVHit{{CandidateID: "both", Rank: 1}}
	assert.Equal(t, []string{"strong", "both", "weak"}, rankSuggestions(found, words, nil, now, nil), "found both ways: a little more than either, still under a strong match")

	updated := map[string]time.Time{"strong": now.AddDate(-6, 0, 0)}
	assert.Equal(t, []string{"both", "strong", "weak"}, rankSuggestions(found, words, updated, now, nil))
	found.Matches[1].Score = 0.66
	assert.Equal(t, []string{"both", "strong", "weak"}, rankSuggestions(found, nil, updated, now, nil), "a profile unchanged for six years falls behind a slightly weaker fresh one")
	assert.Equal(t, []string{"strong", "both", "weak"}, rankSuggestions(found, nil, nil, now, nil))
}

func TestAProfileCountsLessTheLongerNobodyChangedIt(t *testing.T) {
	t.Parallel()
	now := time.Date(2026, 11, 29, 0, 0, 0, 0, time.UTC)
	assert.InDelta(t, 1, Freshness(now.AddDate(-1, 0, 0), now), 1e-9)
	assert.InDelta(t, 1, Freshness(time.Time{}, now), 1e-9, "not known: in full")
	assert.InDelta(t, 0.925, Freshness(now.Add(-time.Duration(3.5*365.25*24)*time.Hour), now), 1e-6)
	assert.InDelta(t, 0.85, Freshness(now.AddDate(-9, 0, 0), now), 1e-9)
}
