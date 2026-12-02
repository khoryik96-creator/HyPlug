package matching_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
)

func fit(id string, n int) matching.TalentResult {
	return matching.TalentResult{CandidateID: id, Fit: n, Verdict: "possible"}
}

func TestASearchAndItsNextRoundsShowAsOneShortlist(t *testing.T) {
	first := matching.TalentRound{Status: "done", Sent: []string{"a", "b"}, Considered: 9,
		Results: []matching.TalentResult{fit("a", 60), fit("b", 40)}}
	failed := "The AI could not rank them: busy"
	next := []matching.TalentRound{
		{Status: "failed", Sent: []string{"c", "d"}, Considered: 9, Error: &failed},
		{Status: "done", Sent: []string{"c", "d"}, Considered: 10, Results: []matching.TalentResult{fit("c", 90), fit("d", 20)}},
		{Status: "queued", Sent: []string{"e", "f", "g"}, Considered: 10},
	}
	v := matching.MergeTalentRounds(first, next)
	require.Len(t, v.Results, 4)
	assert.Equal(t, "c", v.Results[0].CandidateID, "best fit first, whatever the round")
	assert.Equal(t, 2, v.Results[0].Round, "the failed round is not counted")
	assert.Equal(t, 1, v.Results[1].Round)
	assert.Equal(t, 3, v.Rounds, "the first, the answered one and the one being ranked")
	assert.Equal(t, 4, v.Sent)
	assert.Equal(t, 3, v.Ranking)
	assert.Equal(t, 10, v.Considered, "as last searched")
	assert.Equal(t, 3, v.Left)
	assert.Nil(t, v.RoundError, "the latest round is being ranked")

	ranked := matching.TalentRanked(first, next)
	assert.Equal(t, map[string]bool{"a": true, "b": true, "c": true, "d": true, "e": true, "f": true, "g": true}, ranked)
	assert.Contains(t, matching.TalentRoundBlock(first, next), "still ranking the next ones")
}

func TestAFailedOrDeadNextRoundCanBeRankedAgain(t *testing.T) {
	first := matching.TalentRound{Status: "done", Sent: []string{"a"}, Considered: 5, Results: []matching.TalentResult{fit("a", 70)}}
	failed := "The AI could not rank them: busy"
	for name, last := range map[string]matching.TalentRound{
		"failed": {Status: "failed", Sent: []string{"b"}, Considered: 5, Error: &failed},
		"dead":   {Status: "queued", Sent: []string{"b"}, Considered: 5, Stale: true},
	} {
		t.Run(name, func(t *testing.T) {
			next := []matching.TalentRound{last}
			assert.Empty(t, matching.TalentRoundBlock(first, next))
			assert.Equal(t, map[string]bool{"a": true}, matching.TalentRanked(first, next), "b may be sent again")
			v := matching.MergeTalentRounds(first, next)
			require.NotNil(t, v.RoundError)
			assert.Equal(t, 1, v.Rounds)
			assert.Equal(t, 4, v.Left)
		})
	}
}

func TestACandidateRankedTwiceKeepsTheirBestFit(t *testing.T) {
	first := matching.TalentRound{Status: "done", Sent: []string{"a"}, Results: []matching.TalentResult{fit("a", 50)}}
	next := []matching.TalentRound{{Status: "done", Sent: []string{"a"}, Results: []matching.TalentResult{fit("a", 80)}}}
	v := matching.MergeTalentRounds(first, next)
	require.Len(t, v.Results, 1)
	assert.Equal(t, 80, v.Results[0].Fit)
	assert.Equal(t, 2, v.Results[0].Round)
}

func TestASearchRanksMoreOnlyOnceItIsDone(t *testing.T) {
	assert.Contains(t, matching.TalentRoundBlock(matching.TalentRound{Status: "queued"}, nil), "still ranking this search")
	assert.Contains(t, matching.TalentRoundBlock(matching.TalentRound{Status: "failed"}, nil), "did not finish")
	assert.Contains(t, matching.TalentRoundBlock(matching.TalentRound{Status: "queued", Stale: true}, nil), "did not finish")
	assert.Empty(t, matching.TalentRoundBlock(matching.TalentRound{Status: "done"}, nil))
}
