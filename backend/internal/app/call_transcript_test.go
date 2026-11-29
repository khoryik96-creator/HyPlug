package app_test

// A recorded call (both sides): sorted into short notes, and kept whole as a
// sensitive note beside the call's own.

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

// call is an invented call, long enough to be more than a person's own notes
// may be (20,000 characters), with its salary said in words and in figures.
func call() string {
	talk := strings.Repeat("Okay, and how was the weekend? It was fine, we went to the beach with the kids. ", 300)
	return "So what made you look? No growth since the merger. And now? I'm on eight thousand two hundred, " +
		"with 2 months bonus. Expecting around RM 9,500. " + talk
}

func (a *testApp) notesFor(token, candidateID string) api.NoteList {
	a.t.Helper()
	var notes api.NoteList
	res := a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+candidateID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&notes)
	return notes
}

// A recorded call is sorted into short notes: it may be far longer than notes,
// no amount reaches the AI (in figures or words), and the small talk's numbers
// may be left out of the answer.
func TestARecordedCallIsSortedIntoShortNotesWithoutItsAmounts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	text := call()
	require.Greater(t, len(text), 20000)

	tooLong := a.sortNotes(token, text)
	require.Equal(t, http.StatusBadRequest, tooLong.Status, "a person's own notes stay at 20,000 characters")
	assert.Contains(t, string(tooLong.Body), "too long to sort at once")

	res := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": text, "sections": callSections, "kind": "call"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)

	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	var asked api.DictationSortJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.NotNil(t, asked.Kind)
	assert.Equal(t, api.DictationNotesKindCall, *asked.Kind, "the AI is told it is a recorded call")
	for _, amount := range []string{"eight thousand two hundred", "9,500"} {
		assert.NotContains(t, asked.Text, amount, "no amount reaches the AI")
	}
	assert.Contains(t, asked.Text, "I'm on ⟨1⟩, with ⟨2⟩ months bonus. Expecting around RM ⟨3⟩.")

	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id,
		Sections: []api.DictationSortedText{
			{Key: "rfl", Text: "No growth since the merger."}, {Key: "current_salary", Text: "⟨1⟩ basic"},
			{Key: "expected_salary", Text: "Around RM ⟨3⟩."},
		},
		Other: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	got := a.notesSort(token, started.Id)
	require.Equal(t, api.DictationSortStatusDone, got.Status, "the bonus months were left out of the short notes: still sorted")
	assert.Equal(t, []api.DictationSortedText{
		{Key: "rfl", Text: "No growth since the merger."}, {Key: "current_salary", Text: "eight thousand two hundred basic"},
		{Key: "expected_salary", Text: "Around RM 9,500."},
	}, got.Sections)

	var kind string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes->>'kind' FROM audit_log WHERE entity_id = $1`, started.Id).Scan(&kind))
	assert.Equal(t, "call", kind)
}

// A screening call keeps the whole call as its own sensitive note, in the
// same step as the call's notes; roles that may not see sensitive notes may
// not keep one, and do not see one kept.
func TestAScreeningCallKeepsTheWholeCallAsASensitiveNote(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Nurul"})
	path := "/v1/candidates/" + c.Id + "/screening-calls"
	whole := call()
	require.Greater(t, len(whole), 10000, "longer than other notes may be")

	res := a.request(http.MethodPost, path, recruiter.Token, map[string]any{"version": c.Version, "notes": "RFL: No growth since the merger.", "transcript": whole})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.ScreeningCallResult
	res.JSON(&out)
	require.True(t, out.TranscriptNoteId.IsSpecified() && !out.TranscriptNoteId.IsNull())

	notes := a.notesFor(recruiter.Token, c.Id).Items
	require.Len(t, notes, 2)
	byKind := map[api.NoteKind]api.Note{}
	for _, n := range notes {
		byKind[n.Kind] = n
	}
	assert.False(t, byKind[api.NoteKindScreening].Sensitive, "the call's notes are as asked")
	kept := byKind[api.NoteKindTranscript]
	assert.True(t, kept.Sensitive, "the whole call is always sensitive")
	assert.Equal(t, strings.TrimSpace(whole), kept.Body)
	assert.Equal(t, out.TranscriptNoteId.MustGet(), kept.Id)

	other := a.notesFor(sourcer.Token, c.Id)
	assert.Len(t, other.Items, 1, "a role without sensitive notes does not see the call")
	assert.Equal(t, 1, other.HiddenSensitive)

	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT string_agg(changes::text, ' ') FROM audit_log WHERE entity_id = $1`, c.Id).Scan(&audit))
	assert.NotContains(t, audit, "eight thousand", "the call is never copied into the audit log")
	assert.Contains(t, audit, `"transcript": true`)

	refused := a.request(http.MethodPost, path, sourcer.Token, map[string]any{"version": out.Candidate.Version, "notes": "Spoke again", "transcript": "Hello"})
	require.Equal(t, http.StatusForbidden, refused.Status, "%s", refused.Body)
	assert.Len(t, a.notesFor(recruiter.Token, c.Id).Items, 2, "nothing of a refused call is saved")
}

// A reference check keeps its whole call the same way, both notes or neither.
func TestAReferenceCheckKeepsItsWholeCallOrNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	note := func(transcript string) *response {
		return a.request(http.MethodPost, "/v1/notes", token, map[string]any{
			"subjectType": "candidate", "subjectId": c.Id, "kind": "reference", "body": "Would rehire: yes", "transcript": transcript,
		})
	}

	tooLong := note(strings.Repeat("a", 100001))
	require.Equal(t, http.StatusBadRequest, tooLong.Status, "%s", tooLong.Body)
	assert.Empty(t, a.notesFor(token, c.Id).Items, "the reference note is not saved without its call")

	res := note("Hi, I'm calling about Aina. She reported to me for three years. Would you rehire her? Yes.")
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var saved api.Note
	res.JSON(&saved)
	assert.Equal(t, api.NoteKindReference, saved.Kind)
	notes := a.notesFor(token, c.Id).Items
	require.Len(t, notes, 2)
	kinds := []api.NoteKind{notes[0].Kind, notes[1].Kind}
	assert.ElementsMatch(t, []api.NoteKind{api.NoteKindReference, api.NoteKindTranscript}, kinds)
}
