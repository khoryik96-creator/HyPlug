package assistant

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func search(boolean, place string) *api.AssistantSearch {
	s := &api.AssistantSearch{}
	if boolean != "" {
		s.Boolean = &boolean
	}
	if place != "" {
		s.Location = &place
	}
	return s
}

// Bola's search offer (1.250.0) is kept cleaned, once per answer, on no
// candidate; one with nothing to search by is dropped.
func TestSearchOffersAreKeptCleanedOncePerAnswer(t *testing.T) {
	q1 := "  Q1   Finance "
	got := ActionsFor([]api.AssistantProposal{
		{Kind: api.AssistantActionKindSearch, Label: "Candidate 4", Text: " Data engineers –  Snowflake ", Search: search(`  ("data engineer" OR "data engineering")   AND snowflake `, " Penang ")},
		{Kind: api.AssistantActionKindSearch, Text: "A second search", Search: search("sap", "")},
		{Kind: api.AssistantActionKindSearch, Text: "Nothing to search by", Search: search("  ", " ")},
		{Kind: api.AssistantActionKindSearch, Text: "No search at all"},
	}, nil)
	require.Len(t, got, 1, "one search per answer, and only one that searches by something")
	a := got[0]
	assert.Equal(t, api.AssistantActionKindSearch, a.Kind)
	assert.Empty(t, a.Label, "on no candidate, whatever label")
	assert.Empty(t, a.CandidateId)
	assert.Equal(t, "Data engineers – Snowflake", a.Text)
	assert.Equal(t, `("data engineer" OR "data engineering") AND snowflake`, *a.Search.Boolean)
	assert.Equal(t, "Penang", *a.Search.Location)
	assert.Nil(t, a.Folder)

	got = ActionsFor([]api.AssistantProposal{{Kind: api.AssistantActionKindSearch, Search: search(`"finance controller" OR "financial controller"`, ""), Folder: &q1}}, nil)
	require.Len(t, got, 1)
	assert.Equal(t, "finance controller OR financial controller", got[0].Text, "no name given: one made from the search")
	assert.Equal(t, "Q1 Finance", *got[0].Folder, "the folder the recruiter named")
	assert.Nil(t, got[0].Search.Location)
}

// The role a search is for is kept as asked (1.254.4), so those found are
// ranked for it; none written, none kept (the search reads its boolean).
func TestASearchOfferKeepsTheRoleItIsFor(t *testing.T) {
	forRole := search(`"head of finance" OR "finance director"`, "")
	forRole.Role = ptr("  Head  of Finance ")
	got := ActionsFor([]api.AssistantProposal{{Kind: api.AssistantActionKindSearch, Text: "Heads of finance", Search: forRole}}, nil)
	require.Len(t, got, 1)
	assert.Equal(t, "Head of Finance", *got[0].Search.Role)

	none := search("snowflake", "")
	none.Role = ptr("  ")
	got = ActionsFor([]api.AssistantProposal{{Kind: api.AssistantActionKindSearch, Search: none}}, nil)
	require.Len(t, got, 1)
	assert.Nil(t, got[0].Search.Role)
}

// A folder offer is for a candidate of the answer only, with the folder
// named (or none: the chat's last).
func TestFolderOffersAreForTheAnswersCandidates(t *testing.T) {
	named := " Data engineers – Snowflake "
	got := ActionsFor([]api.AssistantProposal{
		{Kind: api.AssistantActionKindFolder, Label: "Candidate 1", Text: "ignored", Folder: &named},
		{Kind: api.AssistantActionKindFolder, Label: "Candidate 2"},
		{Kind: api.AssistantActionKindFolder, Label: "Candidate 9"},
	}, []string{"cand_a", "cand_b"})
	require.Len(t, got, 2)
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindFolder, Label: "Candidate 1", CandidateId: "cand_a", Text: "", Folder: ptr("Data engineers – Snowflake")}, got[0])
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindFolder, Label: "Candidate 2", CandidateId: "cand_b", Text: ""}, got[1])
}

// A question asking to export searches for nobody: no search offer is kept.
func TestAnExportQuestionGetsNoSearchOffer(t *testing.T) {
	job := api.AssistantAnsweredJob{Actions: &[]api.AssistantProposal{
		{Kind: api.AssistantActionKindSearch, Text: "Data engineers", Search: search("snowflake", "")},
		{Kind: api.AssistantActionKindNote, Label: "Candidate 1", Text: "Keen on hybrid work."},
	}}
	raw, err := proposed(job, []string{"cand_a"}, false, true)
	require.NoError(t, err)
	var acts []api.AssistantAction
	require.NoError(t, json.Unmarshal(raw, &acts))
	require.Len(t, acts, 1)
	assert.Equal(t, api.AssistantActionKindNote, acts[0].Kind)

	raw, err = proposed(job, []string{"cand_a"}, false, false)
	require.NoError(t, err)
	require.NoError(t, json.Unmarshal(raw, &acts))
	assert.Len(t, acts, 2, "not asking to export: the search is offered")
}

// What was done with an earlier answer's search and folder offers is told
// to the AI, so "that folder" can be followed; other offers are not.
func TestDoneNotesNameTheFolderSavedTo(t *testing.T) {
	raw, err := json.Marshal([]api.AssistantAction{
		{Kind: api.AssistantActionKindNote, Done: ptr("Note added")},
		{Kind: api.AssistantActionKindSearch, Done: ptr("Saved 10 to Data engineers – Snowflake")},
		{Kind: api.AssistantActionKindFolder},
	})
	require.NoError(t, err)
	assert.Equal(t, "(Done from this answer: Saved 10 to Data engineers – Snowflake)", doneNotes(raw))
	assert.Empty(t, doneNotes([]byte("[]")))
	assert.Empty(t, doneNotes(nil))
}
