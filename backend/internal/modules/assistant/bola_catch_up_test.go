package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAsksCatchUp(t *testing.T) {
	for _, q := range []string{
		"Catch me up on this candidate", "catch me up", "Can you bring me up to speed?", "what's the latest on her", "any update on Dana Lim?",
		"where do things stand", "Where are we with this job?", "what happened with him", "who are we waiting on?",
		"what's the next step", "What did the client say about her?", "summarise his notes", "what do the call notes say", "apa perkembangan dia",
	} {
		assert.True(t, AsksCatchUp(q), q)
	}
	for _, q := range []string{
		"Is she a fit for the Risk Analyst role?", "Draft a WhatsApp to her", "Summarise this CV", "Find me an accountant",
		"what is her notice period", "Where is Dana Lim at?", "Write a job ad for this job", "what are this candidate's gaps and red flags",
	} {
		assert.False(t, AsksCatchUp(q), q)
	}
}

// With no one named, "catch me up" on a candidate's page is about them, but
// "catch me up on my day" is not, and with a job open it is about the job.
func TestCatchMeUpIsAboutTheRecordOpen(t *testing.T) {
	page := Question{OnPage: "cand_1"}
	r := Resolve("Catch me up", Focus{}, false, page, false)
	assert.True(t, r.OnPage)
	assert.Equal(t, "cand_1", r.Primary)
	assert.True(t, r.Weak, "only as nobody is named")
	for _, q := range []string{"Catch me up on my day", "what's the latest today?", "who are we waiting for on my jobs"} {
		assert.False(t, Resolve(q, Focus{}, false, page, false).OnPage, q)
	}
	talkedOf := Focus{Candidates: []string{"cand_2"}}
	onJob := Question{Screen: &Screen{Type: ScreenJob, ID: "jo_1"}}
	assert.Empty(t, Resolve("Catch me up", talkedOf, true, onJob, false).IDs, "the job open, not who the chat was about")
	assert.Equal(t, []string{"cand_2"}, Resolve("Catch me up", talkedOf, true, Question{}, false).IDs, "nothing open: the chat's candidate")
}
