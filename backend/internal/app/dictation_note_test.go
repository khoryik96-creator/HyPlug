package app_test

// A note said aloud on any record (or a call recorded into one) is written
// as short notes by the AI: no sections, no amount reaching it.

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestANoteSaidAloudIsWrittenAsShortNotesWithoutItsAmounts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	said := "uh so spoke to Siti at Acme, they want 2 CVs by Friday, budget around lapan ribu, maybe RM 9,000"

	withSections := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": said, "sections": callSections, "kind": "note"})
	require.Equal(t, http.StatusBadRequest, withSections.Status, "a note has no sections: %s", withSections.Body)
	noSections := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": said, "sections": []any{}, "kind": "notes"})
	require.Equal(t, http.StatusBadRequest, noSections.Status, "notes to sort need a section: %s", noSections.Body)

	res := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": said, "sections": []any{}, "kind": "note"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)

	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	var asked api.DictationSortJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.NotNil(t, asked.Kind)
	assert.Equal(t, api.DictationNotesKindNote, *asked.Kind)
	assert.Empty(t, asked.Sections)
	assert.Contains(t, asked.Text, "they want ⟨1⟩ CVs by Friday, budget around ⟨2⟩, maybe RM ⟨3⟩")
	for _, amount := range []string{"lapan ribu", "9,000"} {
		assert.NotContains(t, asked.Text, amount, "no amount reaches the AI")
	}

	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id, Sections: []api.DictationSortedText{},
		Other: nullable.NewNullableWithValue("- Spoke to Siti at Acme.\n- Budget around ⟨2⟩, maybe RM ⟨3⟩."),
		Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	got := a.notesSort(token, started.Id)
	require.Equal(t, api.DictationSortStatusDone, got.Status, "the CVs' number was left out of the short notes: still written")
	assert.Equal(t, "- Spoke to Siti at Acme.\n- Budget around lapan ribu, maybe RM 9,000.", got.Other.MustGet())
}
