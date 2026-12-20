package assistant

import (
	"testing"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"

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
