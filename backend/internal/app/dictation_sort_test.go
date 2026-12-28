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

// A number said again in a call is one number to the AI, not another one like
// it (1.291.1); a person's own notes come back whole, so there each has its own.
func TestANumberSaidAgainInACallIsOneNumberToTheAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	for kind, want := range map[api.DictationNotesKind]string{
		api.DictationNotesKindCall:  "Basic ⟨1⟩? Yes, ⟨1⟩, and ⟨2⟩ days of leave.",
		api.DictationNotesKindNote:  "Basic ⟨1⟩? Yes, ⟨1⟩, and ⟨2⟩ days of leave.",
		api.DictationNotesKindNotes: "Basic ⟨1⟩? Yes, ⟨2⟩, and ⟨3⟩ days of leave.",
	} {
		body := map[string]any{"text": "Basic 9,000? Yes, 9,000, and 14 days of leave.", "kind": kind, "sections": callSections}
		if kind == api.DictationNotesKindNote {
			body["sections"] = []map[string]string{}
		}
		res := a.request(http.MethodPost, "/v1/dictations/sorts", token, body)
		require.Equal(t, http.StatusAccepted, res.Status, "%s: %s", kind, res.Body)
		var started api.DictationSort
		res.JSON(&started)
		job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
		var asked api.DictationSortJob
		require.NoError(t, json.Unmarshal(job.Payload, &asked))
		assert.Equal(t, want, asked.Text, kind)

		// The AI wrote a number nobody gave for the days: marked in a call's notes, which are used all the same.
		if kind != api.DictationNotesKindCall {
			continue
		}
		answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
			SortId: started.Id, Sections: []api.DictationSortedText{{Key: "current_salary", Text: "- Basic: ⟨1⟩\n- Leave: (?) days"}},
			Other: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
		})
		got := a.notesSort(token, started.Id)
		assert.Equal(t, api.DictationSortStatusDone, got.Status)
		assert.Equal(t, []api.DictationSortedText{{Key: "current_salary", Text: "- Basic: 9,000\n- Leave: (?) days"}}, got.Sections)
	}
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

// A rough sort (no AI) that lost a number is not used either, and says so
// without blaming the AI.
func TestARoughSortThatLostANumberDoesNotBlameTheAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider: sorted roughly
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{
		"text": "No growth since the merger. Expects RM 9,500.", "kind": "call", "sections": []map[string]string{{"key": "rfl", "label": "RFL"}}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)
	rough := true
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "sortId", started.Id), api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id, Sections: []api.DictationSortedText{{Key: "rfl", Text: "No growth since the merger."}},
		Other: nullable.NewNullableWithValue("Expects RM"), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](), Rough: &rough,
	})
	got := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusFailed, got.Status)
	assert.Contains(t, got.Error.MustGet(), "the notes stay as spoken")
	assert.NotContains(t, got.Error.MustGet(), "AI", "no AI sorted them")
}

// Without the AI, a note said aloud (no sections to sort into) says so at
// once: it stays as spoken. A call's notes are sorted roughly instead
// (TestWithoutTheAICallNotesAreSortedRoughlyAndFree).
func TestANoteSaidAloudNeedsTheAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	note := map[string]any{"text": "Spoke to Siti, wants 2 CVs.", "kind": "note", "sections": []any{}}
	res := a.request(http.MethodPost, "/v1/dictations/sorts", tenant.Users[api.RoleRecruiter].Token, note)
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "DICTATION_SORT_AI_OFF")
	assert.Equal(t, http.StatusForbidden, a.sortNotes(tenant.Users[api.RoleViewer].Token, "Expects 9k.").Status)
}

// A sort waiting for the AI holds its share of the AI limits, as other AI
// work does: with room for one, a second is not sent to the AI until the
// first is answered; it is sorted roughly, without the AI, instead.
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
			first := a.sortNotes(token, "Expects 9k.")
			require.Equal(t, http.StatusAccepted, first.Status)
			assert.Nil(t, first.Map()["rough"], "sent to the AI")
			second := a.sortNotes(token, "Notice 1 month.")
			require.Equal(t, http.StatusAccepted, second.Status, "%s", second.Body)
			var started api.DictationSort
			second.JSON(&started)
			var asked api.DictationSortJob
			require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
				`SELECT payload FROM job WHERE payload->>'sortId' = $1`, started.Id).Scan(&asked))
			require.NotNil(t, asked.Rough, "the first is still being sorted: the limit is held")
			assert.True(t, *asked.Rough)
			assert.Nil(t, asked.Ai, "a rough sort asks no provider")
		})
	}
}

// A rough sort asks no AI provider, so it holds none of the AI limits while
// it waits: with room for one sort, the next goes to the AI once the AI's
// sort is answered, though a rough one is still waiting.
func TestARoughSortHoldsNoAILimit(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	res := a.request(http.MethodPut, "/v1/ai-usage/settings", tenant.Users[api.RoleOwner].Token, tokenLimit(1000, 0)) // room for one
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	token := tenant.Users[api.RoleRecruiter].Token
	roughOf := func(res *response) bool {
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var started api.DictationSort
		res.JSON(&started)
		var asked api.DictationSortJob
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT payload FROM job WHERE payload->>'sortId' = $1`, started.Id).Scan(&asked))
		return asked.Rough != nil && *asked.Rough
	}
	first := a.sortNotes(token, "Expects 9k.")
	require.False(t, roughOf(first), "sent to the AI")
	require.True(t, roughOf(a.sortNotes(token, "Notice 1 month.")), "the first holds the limit: sorted roughly")
	var started api.DictationSort
	first.JSON(&started)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "sortId", started.Id), api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id, Sections: []api.DictationSortedText{{Key: "expected_salary", Text: "Expects ⟨1⟩k."}},
		Other: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	assert.False(t, roughOf(a.sortNotes(token, "Wants a hybrid role.")), "the rough sort still waiting holds no limit")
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

// With the AI off, a call's notes are sorted roughly (1.195.0): the AI
// worker puts each sentence, as said, in the section nearest in meaning, on
// the server; numbers stay hidden and come back here, the section's hint is
// sent to read with its name, and nothing is counted against the AI.
func TestWithoutTheAICallNotesAreSortedRoughlyAndFree(t *testing.T) {
	t.Parallel()
	a := newTestApp(t) // no AI provider
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	sections := []map[string]string{{"key": "rfl", "label": "RFL"}, {"key": "car", "label": "Car", "description": "Own car or not"}}
	res := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{
		"text": "No growth since the merger. Has her own car. Expects RM 9,500.", "kind": "call", "sections": sections})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)

	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	var asked api.DictationSortJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.NotNil(t, asked.Rough)
	assert.True(t, *asked.Rough, "sorted roughly: the AI is off")
	assert.Nil(t, asked.Ai)
	assert.NotContains(t, asked.Text, "9,500", "numbers stay hidden from the AI worker")
	require.Len(t, asked.Sections, 2)
	require.NotNil(t, asked.Sections[1].Description)
	assert.Equal(t, "Own car or not", *asked.Sections[1].Description)

	rough := true
	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId:   started.Id,
		Sections: []api.DictationSortedText{{Key: "rfl", Text: "No growth since the merger."}, {Key: "car", Text: "Has her own car."}},
		Other:    nullable.NewNullableWithValue("Expects RM ⟨1⟩."), Error: nullable.NewNullNullable[string](),
		Model: nullable.NewNullNullable[string](), Rough: &rough,
	})
	got := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusDone, got.Status)
	require.NotNil(t, got.Rough)
	assert.True(t, *got.Rough, "the page says it is a rough sort to check")
	assert.Equal(t, []api.DictationSortedText{{Key: "rfl", Text: "No growth since the merger."}, {Key: "car", Text: "Has her own car."}}, got.Sections)
	assert.Equal(t, "Expects RM 9,500.", got.Other.MustGet(), "the number is back")

	var used int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM ai_use WHERE source_id = $1`, started.Id).Scan(&used))
	assert.Zero(t, used, "a rough sort is free")
	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes::text FROM audit_log WHERE entity_id = $1 AND action = 'dictation.sort_asked'`, started.Id).Scan(&audit))
	assert.Contains(t, audit, `"rough": true`)
	assert.NotContains(t, audit, "merger")
}
