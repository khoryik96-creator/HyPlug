package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// While the AI writes a call's notes, what it has written shows to who asked
// (1.291.0), its numbers back; the whole answer then takes its place, and a
// part that comes after it changes nothing.
func TestACallsNotesShowWhileTheAIStillWritesThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.sortNotes(token, "Expects RM 9,500. Leaving because no growth. Has a cat.")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)
	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	part := func(other string, sections ...api.DictationSortedText) {
		t.Helper()
		in := api.DictationSortPartJob{SortId: started.Id, Sections: sections}
		if other != "" {
			in.Other = &other
		}
		aiTells(t, a, aiConn, job, api.JobKindDictationSortPart, in)
	}

	part("", api.DictationSortedText{Key: "rfl", Text: "- No growth"})
	got := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusSorting, got.Status, "the AI is still writing")
	assert.Equal(t, []api.DictationSortedText{{Key: "rfl", Text: "- No growth"}}, got.Sections)

	part("- Has a cat", api.DictationSortedText{Key: "expected_salary", Text: "- Expects RM ⟨1⟩"})
	got = a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusSorting, got.Status)
	assert.Equal(t, []api.DictationSortedText{{Key: "rfl", Text: "- No growth"}, {Key: "expected_salary", Text: "- Expects RM 9,500"}}, got.Sections)
	assert.Equal(t, "- Has a cat", got.Other.MustGet())
	var used int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM ai_use WHERE source_id = $1`, started.Id).Scan(&used))
	assert.Zero(t, used, "its tokens are counted once, with the whole answer")

	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId:   started.Id,
		Sections: []api.DictationSortedText{{Key: "rfl", Text: "- No growth at all"}, {Key: "expected_salary", Text: "- Expects RM ⟨1⟩"}},
		Other:    nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	done := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusDone, done.Status)
	assert.Equal(t, []api.DictationSortedText{{Key: "rfl", Text: "- No growth at all"}, {Key: "expected_salary", Text: "- Expects RM 9,500"}}, done.Sections)
	assert.Empty(t, done.Other.MustGet(), "the whole answer's, not the part's")

	part("- Too late", api.DictationSortedText{Key: "lf", Text: "- Too late"})
	assert.Equal(t, done, a.notesSort(token, started.Id))
}

// A sort that could not be used after all shows nothing of what was written.
func TestAFailedSortShowsNothingOfItsParts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.sortNotes(token, "Expects RM 9,500.")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)
	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	aiTells(t, a, aiConn, job, api.JobKindDictationSortPart, api.DictationSortPartJob{
		SortId: started.Id, Sections: []api.DictationSortedText{{Key: "expected_salary", Text: "- Expects RM ⟨1⟩"}}})
	require.Len(t, a.notesSort(token, started.Id).Sections, 1)
	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id, Sections: []api.DictationSortedText{},
		Other: nullable.NewNullNullable[string](), Error: nullable.NewNullableWithValue("The AI is busy."), Model: nullable.NewNullNullable[string](),
	})
	got := a.notesSort(token, started.Id)
	assert.Equal(t, api.DictationSortStatusFailed, got.Status)
	assert.Empty(t, got.Sections)
}
