package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// enqueueCore queues a core job for a company, as the AI worker does, and runs it.
func enqueueCore(t *testing.T, a *testApp, tenantID string, kind api.JobKind, payload any) {
	t.Helper()
	body, err := json.Marshal(payload)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(context.Background(), `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenantID, string(kind), string(body))
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenantID)
}

func (a *testApp) suggestOutcome(token, kind, text string) api.CallOutcomeSuggestion {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/notes/outcome-suggestions", token, map[string]any{"kind": kind, "text": text})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var s api.CallOutcomeSuggestion
	res.JSON(&s)
	return s
}

// unit is a meaning pointing one way: the model learned below says interested for it.
func unit(at int) []float32 {
	v := make([]float32, notes.Dimensions)
	v[at] = 1
	return v
}

// The outcome model (1.195.0) learns from the calls saved with an outcome
// at every company on the server, never from a sensitive note, a recorded
// call, a record in the Bin or a candidate who withdrew consent, and never
// with a salary or a number in what it reads. It suggests only once it
// learned from enough calls; a suggestion is never saved on a note by
// itself. Not parallel: the model is one for the whole server.
func TestCallOutcomesAreLearnedFromWhatMayBeLearnedAndOnlySuggested(t *testing.T) {
	a := newTestApp(t)
	ctx := context.Background()
	aiConn := aiConnFor(t)
	_, err := testutil.Current.Admin.Exec(ctx, `DELETE FROM call_outcome_model`)
	require.NoError(t, err)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin, api.RoleOwner)
	token, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token

	// Before any model is learned: nothing to suggest, nothing queued.
	none := a.suggestOutcome(token, "call", "In a meeting, asked me to ring after lunch tomorrow")
	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, none.Status)
	assert.Nil(t, none.Id)

	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	marker := strings.Map(func(r rune) rune { // this company's calls, letters only (numbers are taken out)
		if r >= '0' && r <= '9' {
			return 'a' + (r - '0')
		}
		return r
	}, strings.ToLower(tenant.ID[len(tenant.ID)-8:]))
	for i := range notes.MinOutcomeExamples + 5 {
		outcome, words := "interested", "keen on the finance manager role"
		if i%2 == 1 {
			outcome, words = "call_back", "busy in a meeting, ring again after lunch"
		}
		_, res := a.writeNote(token, map[string]any{"subjectType": "candidate", "subjectId": mei.Id, "kind": "call",
			"body": fmt.Sprintf("Learnable %s %s call %d", marker, words, i), "outcome": outcome})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	write := func(subjectType, subjectID, kind, body string, extra map[string]any) {
		in := map[string]any{"subjectType": subjectType, "subjectId": subjectID, "kind": kind, "body": body, "outcome": "not_now"}
		for k, v := range extra {
			in[k] = v
		}
		_, res := a.writeNote(token, in)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	write("candidate", mei.Id, "call", "Secretzebra talk about her family, try again next year", map[string]any{"sensitive": true})
	write("candidate", mei.Id, "call", "Expects RM 9,500 and earns 8,200 now, not moving this year", nil)
	gone := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	write("candidate", gone.Id, "call", "Withdrawnwalrus happy where he is for now", nil)
	withdrawConsent(t, a, token, gone.Id)
	binned := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	write("candidate", binned.Id, "call", "Binnedbadger not looking until her bonus", nil)
	require.Equal(t, http.StatusCreated, a.bin(admin, map[string]any{"kind": "candidate", "id": binned.Id}).Status)
	var now api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+mei.Id, token, nil).JSON(&now)
	res := a.request(http.MethodPost, "/v1/candidates/"+mei.Id+"/screening-calls", tenant.Users[api.RoleOwner].Token, map[string]any{
		"version": now.Version, "notes": "Screened, keen on regional work", "outcome": "interested",
		"transcript": "Transcripttapir hello, yes I am keen, my salary is 8,200"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	_, err = a.modules.Notes.LearnOutcomesNow(ctx, tenant.ID)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	var raw []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT payload FROM job WHERE tenant_id = $1 AND kind = 'call_outcome.train'
		ORDER BY created_at DESC LIMIT 1`, tenant.ID).Scan(&raw))
	var train api.CallOutcomeTrainJob
	require.NoError(t, json.Unmarshal(raw, &train))
	assert.Equal(t, notes.MinOutcomeExamples, train.Minimum)
	sent := string(raw)
	assert.Equal(t, notes.MinOutcomeExamples+5, strings.Count(sent, "Learnable "+marker), "every learnable call")
	assert.Contains(t, sent, "Screened, keen on regional work", "a screening call's note is learned from")
	for _, never := range []string{"Secretzebra", "Withdrawnwalrus", "Binnedbadger", "Transcripttapir"} {
		assert.NotContains(t, sent, never, "never learned from")
	}
	assert.Contains(t, sent, "not moving this year", "the salary note is learned from")
	for _, figure := range []string{"9,500", "8,200", "9500", "8200"} {
		assert.NotContains(t, sent, figure, "never a salary")
	}
	var status notes.OutcomeStatus
	status, err = a.modules.Notes.OutcomeModelStatus(ctx)
	require.NoError(t, err)
	assert.GreaterOrEqual(t, status.Examples, notes.MinOutcomeExamples+6)
	assert.False(t, status.Active, "nothing learned yet")

	// Learned from too few calls: still nothing suggested.
	weights := [][]float32{unit(0), unit(1)}
	trained := func(examples int, accuracy float32) api.CallOutcomeTrainedJob {
		return api.CallOutcomeTrainedJob{Batch: train.Batch, Model: "all-MiniLM-L6-v2@1110a243", Labels: []api.CallOutcome{"interested", "call_back"},
			Weights: []api.MeaningVector{weights[0], weights[1]}, Bias: []float32{0, 0}, Examples: examples, HeldOut: examples / 5,
			Accuracy: accuracy, Baseline: 0.5}
	}
	enqueueCore(t, a, tenant.ID, api.JobKindCallOutcomeTrained, trained(150, 0.9))
	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, a.suggestOutcome(token, "call", "Keen on the role, send the JD").Status)
	// No better than always saying the most common outcome: nothing suggested.
	enqueueCore(t, a, tenant.ID, api.JobKindCallOutcomeTrained, trained(400, 0.52))
	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, a.suggestOutcome(token, "call", "Keen on the role, send the JD").Status)

	// The AI worker learned from enough, better than the baseline: suggested.
	job := claimAIJobWhere(t, aiConn, "batch", train.Batch)
	answerAIJob(t, a, aiConn, job, api.JobKindCallOutcomeTrained, trained(400, 0.85))
	status, err = a.modules.Notes.OutcomeModelStatus(ctx)
	require.NoError(t, err)
	assert.True(t, status.Active)
	assert.Equal(t, []string{"interested", "call_back"}, status.Labels)

	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, a.suggestOutcome(token, "reference", "Keen on the role, send the JD").Status,
		"a reference check has no outcome")
	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, a.suggestOutcome(token, "call", "No answer").Status, "too little to tell")

	var before int
	countNotes := func() int {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM note WHERE subject_id = $1`, mei.Id).Scan(&n))
		return n
	}
	before = countNotes()
	asked := a.suggestOutcome(token, "call", "Keen on the role, expects RM 9,500, send the JD")
	require.Equal(t, api.CallOutcomeSuggestionStatusReading, asked.Status)
	require.NotNil(t, asked.Id)
	read := claimAIJobWhere(t, aiConn, "suggestionId", *asked.Id)
	assert.NotContains(t, string(read.Payload), "9,500", "never a salary")
	answerAIJob(t, a, aiConn, read, api.JobKindCallOutcomeSuggested, api.CallOutcomeSuggestedJob{SuggestionId: *asked.Id,
		Model: "all-MiniLM-L6-v2@1110a243", Vector: (*api.MeaningVector)(&weights[0])})
	res = a.request(http.MethodGet, "/v1/notes/outcome-suggestions/"+*asked.Id, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.CallOutcomeSuggestion
	res.JSON(&got)
	assert.Equal(t, api.CallOutcomeSuggestionStatusDone, got.Status)
	require.NotNil(t, got.Outcome)
	assert.Equal(t, api.CallOutcome("interested"), *got.Outcome)
	assert.Equal(t, before, countNotes(), "a suggestion is never saved by itself")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/notes/outcome-suggestions/"+*asked.Id,
		admin, nil).Status, "only for whoever asked")

	// A meaning read by another model is not weighed: nothing suggested.
	other := a.suggestOutcome(token, "call", "Busy in a meeting, call me after lunch")
	require.NotNil(t, other.Id)
	read = claimAIJobWhere(t, aiConn, "suggestionId", *other.Id)
	answerAIJob(t, a, aiConn, read, api.JobKindCallOutcomeSuggested, api.CallOutcomeSuggestedJob{SuggestionId: *other.Id,
		Model: "another-model", Vector: (*api.MeaningVector)(&weights[0])})
	res = a.request(http.MethodGet, "/v1/notes/outcome-suggestions/"+*other.Id, token, nil)
	res.JSON(&got)
	assert.Equal(t, api.CallOutcomeSuggestionStatusNone, got.Status)

	_, err = testutil.Current.Admin.Exec(ctx, `DELETE FROM call_outcome_model`)
	require.NoError(t, err)
}
