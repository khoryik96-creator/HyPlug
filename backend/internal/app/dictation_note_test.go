package app_test

// A note said aloud on any record (or a call recorded into one) is written
// as short notes by the AI: no sections, no amount reaching it.

import (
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

// A call note may hold a call recorded into it (when the AI cannot write it
// shorter): up to 100,000 characters; other notes stay at 10,000.
func TestACallNoteMayHoldAWholeRecordedCall(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Contoh Logistik Sdn Bhd"})
	call := strings.Repeat("They want two CVs by Friday and the interviews next week. ", 1000) // 59,000 characters
	note := func(kind, body string) int {
		return a.request(http.MethodPost, "/v1/notes", token, map[string]any{"subjectType": "company", "subjectId": company.Id, "kind": kind, "body": body}).Status
	}
	assert.Equal(t, http.StatusCreated, note("call", call), "a call recorded into a call note is kept")
	assert.Equal(t, http.StatusBadRequest, note("general", call), "other notes stay at 10,000 characters")
	assert.Equal(t, http.StatusBadRequest, note("call", strings.Repeat("x", 100001)), "a call note at most 100,000")
}
