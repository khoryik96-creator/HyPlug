package assistant

import (
	"encoding/json"
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

// The recruiter's own reminder (1.234.0) needs a day and words; a time is kept
// only when it is one, else it is for the whole day; its words fit a task's title.
func TestRemindMeKeepsADayWordsAndATimeOfDay(t *testing.T) {
	day := &openapi_types.Date{Time: time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC)}
	str := func(s string) *string { return &s }
	long := ""
	for range 210 {
		long += "x"
	}
	got := ActionsFor([]api.AssistantProposal{
		{Kind: api.AssistantActionKindRemindMe, Text: "Call the team", Due: day, At: str("09:30")},
		{Kind: api.AssistantActionKindRemindMe, Text: "Review the shortlist", Due: day, At: str("25:00")},
		{Kind: api.AssistantActionKindRemindMe, Text: long, Due: day, At: str("9:30")},
		{Kind: api.AssistantActionKindRemindMe, Text: "No day"},
		{Kind: api.AssistantActionKindRemindMe, Text: " ", Due: day},
	}, nil)
	assert.Len(t, got, 3)
	assert.Equal(t, "09:30", *got[0].At)
	assert.Nil(t, got[1].At, "no time of day: the whole day")
	assert.Nil(t, got[2].At)
	assert.Len(t, got[2].Text, 200)
	for _, a := range got {
		assert.Empty(t, a.CandidateId)
		assert.Empty(t, a.Label)
	}
}

// A reminder about a candidate keeps its time of day too (1.253.11), when it is
// one: without it the reminder is for the whole day.
func TestACandidatesReminderKeepsItsTimeOfDay(t *testing.T) {
	day := &openapi_types.Date{Time: time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC)}
	at, bad := "15:00", "3pm"
	got := ActionsFor([]api.AssistantProposal{
		{Kind: api.AssistantActionKindRemind, Label: "Candidate 1", Text: "Chase for documents", Due: day, At: &at},
		{Kind: api.AssistantActionKindRemind, Label: "Candidate 1", Text: "Chase for documents", Due: day},
		{Kind: api.AssistantActionKindRemind, Label: "Candidate 1", Text: "Chase for documents", Due: day, At: &bad},
		{Kind: api.AssistantActionKindNote, Label: "Candidate 1", Text: "Keen", At: &at},
	}, []string{"cand_a"})
	require.Len(t, got, 4)
	require.NotNil(t, got[0].At)
	assert.Equal(t, "15:00", *got[0].At)
	for _, a := range got[1:] {
		assert.Nil(t, a.At)
	}
}

// There is no export, download or file offer: a proposal of any other kind is
// dropped, and proposed keeps only labels of the answer's people.
func TestActionsForDropsUnknownKinds(t *testing.T) {
	var proposals []api.AssistantProposal
	require.NoError(t, json.Unmarshal([]byte(`[{"kind":"export","label":"Candidate 1","text":"all as csv"},{"kind":"note","label":"Candidate 1","text":"Called"},{"kind":"note","label":"Candidate 3","text":"x"}]`), &proposals))
	got := ActionsFor(proposals, []string{"cand_a"})
	require.Len(t, got, 1)
	assert.Equal(t, api.AssistantActionKindNote, got[0].Kind)

	job := api.AssistantAnsweredJob{Actions: &proposals}
	raw, err := proposed(job, []string{"cand_a"}, false, false)
	require.NoError(t, err)
	assert.JSONEq(t, `[{"kind":"note","label":"Candidate 1","candidateId":"cand_a","text":"Called"}]`, string(raw))
	raw, err = proposed(job, []string{"cand_a"}, true, false)
	require.NoError(t, err)
	assert.Equal(t, "[]", string(raw), "already answered, or forgotten")
	raw, _ = proposed(api.AssistantAnsweredJob{}, []string{"cand_a"}, false, false)
	assert.Equal(t, "[]", string(raw))
}
