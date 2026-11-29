package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

var callSections = []map[string]string{
	{"key": "rfl", "label": "RFL"}, {"key": "lf", "label": "LF"},
	{"key": "current_salary", "label": "Current salary"}, {"key": "expected_salary", "label": "Expected salary"},
}

func (a *testApp) sortNotes(token, text string) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": text, "sections": callSections})
}

func (a *testApp) notesSort(token, id string) api.DictationSort {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/dictations/sorts/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var s api.DictationSort
	res.JSON(&s)
	return s
}

// A call's notes, spoken in any order, are sorted into its sections by the
// AI, which never sees a number: they go as placeholders and come back here.
// Its tokens count as call notes.
func TestCallNotesAreSortedByTheAIWithoutItSeeingTheNumbers(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token := tenant.Users[api.RoleRecruiter].Token
	notes := "Expects RM 9,500. Leaving because no growth. Currently 8.2k with 2 months bonus. Wants regional work. Has a cat."

	res := a.sortNotes(token, notes)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)
	assert.Equal(t, api.DictationSortStatusSorting, started.Status)

	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	require.Equal(t, string(api.JobKindDictationSort), job.Kind)
	var asked api.DictationSortJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Equal(t, "Expects RM ⟨1⟩. Leaving because no growth. Currently ⟨2⟩k with ⟨3⟩ months bonus. Wants regional work. Has a cat.", asked.Text)
	sent, _ := json.Marshal(asked)
	for _, number := range []string{"9,500", "8.2", "9500"} {
		assert.NotContains(t, string(sent), number, "no number reaches the AI")
	}
	require.Len(t, asked.Sections, 4)

	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id,
		Sections: []api.DictationSortedText{
			{Key: "rfl", Text: "Leaving because no growth."}, {Key: "lf", Text: "Wants regional work."},
			{Key: "current_salary", Text: "Currently ⟨2⟩k with ⟨3⟩ months bonus."}, {Key: "expected_salary", Text: "Expects RM ⟨1⟩."},
		},
		Other: nullable.NewNullableWithValue("Has a cat."), Error: nullable.NewNullNullable[string](),
		Model: nullable.NewNullableWithValue("deepseek-chat"), InputTokens: 400, OutputTokens: 120,
	})
	got := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusDone, got.Status)
	assert.Equal(t, []api.DictationSortedText{
		{Key: "rfl", Text: "Leaving because no growth."}, {Key: "lf", Text: "Wants regional work."},
		{Key: "current_salary", Text: "Currently 8.2k with 2 months bonus."}, {Key: "expected_salary", Text: "Expects RM 9,500."},
	}, got.Sections, "the numbers are back")
	assert.Equal(t, "Has a cat.", got.Other.MustGet())

	ctx := context.Background()
	var feature string
	var tokens int64
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT feature, input_tokens + output_tokens FROM ai_use WHERE source_id = $1`, started.Id).Scan(&feature, &tokens))
	assert.Equal(t, "call_notes", feature)
	assert.Equal(t, int64(520), tokens)
	var amounts []string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT amounts FROM dictation_sort WHERE id = $1`, started.Id).Scan(&amounts))
	assert.Empty(t, amounts, "the numbers are not kept once put back")
	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT changes::text FROM audit_log WHERE entity_id = $1`, started.Id).Scan(&audit))
	assert.NotContains(t, audit, "9,500")

	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/dictations/sorts/"+started.Id,
		tenant.Users[api.RoleSourcer].Token, nil).Status, "only for the person who asked")
}

// An answer that lost a number is not used: the notes stay as spoken.
func TestASortThatLostANumberLeavesTheNotesAsSpoken(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.sortNotes(token, "Expects 9k, notice 1 month.")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "sortId", started.Id), api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id, Sections: []api.DictationSortedText{{Key: "expected_salary", Text: "Expects ⟨1⟩k"}},
		Other: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	got := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusFailed, got.Status)
	assert.Contains(t, got.Error.MustGet(), "did not keep every number")
	assert.Empty(t, got.Sections)
}

// Without the AI, sorting says so at once (the notes stay as spoken).
func TestSortingNeedsTheAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	res := a.sortNotes(tenant.Users[api.RoleRecruiter].Token, "Expects 9k.")
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "DICTATION_SORT_AI_OFF")
	assert.Equal(t, http.StatusForbidden, a.sortNotes(tenant.Users[api.RoleViewer].Token, "Expects 9k.").Status)
}

// A sort waiting for the AI holds its share of the AI limits, as other AI
// work does: with room for one, a second waits until the first is answered.
func TestASortInProgressHoldsTheAILimit(t *testing.T) {
	t.Parallel()
	for _, limit := range []string{"month", "feature"} {
		t.Run(limit, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t, bigAllowance)
			tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
			body := tokenLimit(1000, 0) // room for one AI job in progress
			if limit == "feature" {
				body = tokenLimit(nil, 0)
				body["featureTokens"] = map[string]any{"call_notes": 1000}
			}
			res := a.request(http.MethodPut, "/v1/ai-usage/settings", tenant.Users[api.RoleOwner].Token, body)
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			token := tenant.Users[api.RoleRecruiter].Token
			require.Equal(t, http.StatusAccepted, a.sortNotes(token, "Expects 9k.").Status)
			assert.Equal(t, http.StatusConflict, a.sortNotes(token, "Notice 1 month.").Status, "the first is still being sorted")
		})
	}
}

// Notes with more numbers than a sort hides at once are refused with why, not an error.
func TestNotesWithTooManyNumbersAreSortedInParts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	res := a.sortNotes(token, strings.Repeat("9 ", 501))
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "sort it in parts")
	// Near the most notes there may be, with 430 numbers: longer than that once they are placeholders.
	long := strings.TrimSpace(strings.Repeat("She led a team of 9 auditors at the big firm. ", 430))
	require.Less(t, len(long), 20000)
	res = a.sortNotes(token, long)
	assert.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
}
