package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// latestRound claims the AI job of a search's newest next round.
func latestRound(t *testing.T, aiConn *pgx.Conn, searchID string) (string, api.TalentRankJob, claimedJob) {
	t.Helper()
	var id string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT id FROM talent_search WHERE first_id = $1 ORDER BY created_at DESC, id DESC LIMIT 1`, searchID).Scan(&id))
	claimed := claimAIJobWhere(t, aiConn, "searchId", id)
	var asked api.TalentRankJob
	require.NoError(t, json.Unmarshal(claimed.Payload, &asked))
	return id, asked, claimed
}

func rankedAnswer(id string, fits ...int) api.TalentRankedJob {
	out := api.TalentRankedJob{SearchId: id, MustHaves: []string{}, NiceToHaves: []string{}, Error: nullable.NewNullNullable[string](),
		Summary: nullable.NewNullableWithValue("notes"), Model: nullable.NewNullableWithValue("test-model"), InputTokens: 100, OutputTokens: 10}
	for i, f := range fits {
		out.Results = append(out.Results, api.TalentRanked{Ref: fmt.Sprintf("C%d", i+1), Fit: f, Verdict: "possible", Reasons: []string{"r"}, Gaps: []string{}})
	}
	return out
}

func TestAnAISearchRanksTheNextOnesIntoTheSameShortlist(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	byCV := map[string]string{}
	for i, first := range []string{"Aina", "Ben", "Chris", "Dina", "Eli"} {
		c := a.createCandidate(token, map[string]any{"firstName": first, "lastName": "Tan", "email": strings.ToLower(first) + "@example.com"})
		cv := fmt.Sprintf("SAP consultant %s: %s", first, strings.Repeat("SAP BW BPC ", 5-i)) // Aina shares most with the JD
		withCV(t, a, aiConn, token, c.Id, cv)
		byCV[c.Id] = cv
	}
	away := a.createCandidate(token, map[string]any{"firstName": "Fay", "lastName": "Tan"})
	withCV(t, a, aiConn, token, away.Id, "SAP BW BPC lead")
	withdrawConsent(t, a, token, away.Id)

	var search api.TalentSearch
	res := a.request(http.MethodPost, "/v1/talent-searches", token, map[string]any{
		"jd": "Requirements: SAP BW and BPC.", "search": map[string]any{"boolean": "SAP"}, "rank": 3,
	})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	res.JSON(&search)
	more := func() *response {
		return a.request(http.MethodPost, "/v1/talent-searches/"+search.Id+"/rounds", token, map[string]any{"rank": 3})
	}
	res = more()
	require.Equal(t, http.StatusConflict, res.Status, "not before the first round is ranked")
	assert.Equal(t, api.ErrorCodeTALENTNOTREADY, res.Error().Error.Code)

	claimed := claimAIJobWhere(t, aiConn, "searchId", search.Id)
	answerAIJob(t, a, aiConn, claimed, api.JobKindTalentRanked, rankedAnswer(search.Id, 70, 60, 50))
	firstThree := map[string]bool{}
	a.request(http.MethodGet, "/v1/talent-searches/"+search.Id, token, nil).JSON(&search)
	for _, r := range search.Results {
		firstThree[r.CandidateId] = true
		assert.Equal(t, 1, r.Round)
	}
	require.Len(t, firstThree, 3)
	assert.Equal(t, 1, search.Rounds)
	assert.Equal(t, 3, search.Left, "two not sent yet, and Fay, who withdrew consent")

	// The next three: only two are left who may be sent.
	res = more()
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	res.JSON(&search)
	assert.Equal(t, api.TalentSearchStatusDone, search.Status, "the shortlist so far stays shown")
	assert.Equal(t, 2, search.Ranking)
	assert.Equal(t, 2, search.Rounds)
	assert.Len(t, search.Results, 3)
	res = more()
	require.Equal(t, http.StatusConflict, res.Status, "one round at a time")
	assert.Equal(t, api.ErrorCodeTALENTNOTREADY, res.Error().Error.Code)

	roundID, asked, claimed := latestRound(t, aiConn, search.Id)
	require.Len(t, asked.Candidates, 2)
	assert.Equal(t, "C1", asked.Candidates[0].Ref)
	for _, c := range asked.Candidates {
		assert.NotContains(t, c.Cv, "Aina", "names are taken out")
		for id := range firstThree {
			assert.NotEqual(t, byCV[id], c.Cv, "nobody ranked already is sent again")
		}
	}
	failed := rankedAnswer(roundID)
	failed.Error = nullable.NewNullableWithValue("busy")
	answerAIJob(t, a, aiConn, claimed, api.JobKindTalentRanked, failed)
	a.request(http.MethodGet, "/v1/talent-searches/"+search.Id, token, nil).JSON(&search)
	assert.Contains(t, search.RoundError.MustGet(), "busy")
	assert.Equal(t, 1, search.Rounds, "a failed round does not count")
	assert.Equal(t, 0, search.Ranking)

	// Asked again, the same two go (their round failed).
	require.Equal(t, http.StatusAccepted, more().Status)
	roundID, again, claimed := latestRound(t, aiConn, search.Id)
	assert.Equal(t, asked.Candidates, again.Candidates)
	answerAIJob(t, a, aiConn, claimed, api.JobKindTalentRanked, rankedAnswer(roundID, 95, 10))
	a.request(http.MethodGet, "/v1/talent-searches/"+search.Id, token, nil).JSON(&search)
	require.Len(t, search.Results, 5)
	assert.Equal(t, 95, search.Results[0].Fit, "best first, whatever the round")
	assert.Equal(t, 2, search.Results[0].Round)
	assert.Equal(t, 10, search.Results[4].Fit)
	assert.Equal(t, 2, search.Rounds)
	assert.Equal(t, 5, search.Sent)
	assert.False(t, search.RoundError.IsSpecified() && !search.RoundError.IsNull(), "the latest round answered")
	assert.Equal(t, "notes", search.Summary.MustGet())

	res = more()
	require.Equal(t, http.StatusConflict, res.Status)
	assert.Equal(t, api.ErrorCodeTALENTALLRANKED, res.Error().Error.Code)

	var list api.TalentSearchList
	a.request(http.MethodGet, "/v1/talent-searches", token, nil).JSON(&list)
	require.Len(t, list.Items, 1, "rounds are not searches of their own")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/talent-searches/"+roundID, token, nil).Status)
	colleague := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound,
		a.request(http.MethodPost, "/v1/talent-searches/"+search.Id+"/rounds", colleague, map[string]any{"rank": 3}).Status)
}
