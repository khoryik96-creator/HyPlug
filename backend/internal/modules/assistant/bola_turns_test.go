package assistant

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

func TestRelabelKeepsLabelsThatDidNotStartAgain(t *testing.T) {
	text := "Candidate 2 is stronger than Candidate 1."
	assert.Equal(t, text, relabel(text, Labels{dana, arif}, Labels{dana, arif, cara}))
}

func TestRelabelWritesEarlierLabelsWithTheLabelsNow(t *testing.T) {
	was := Labels{dana, arif, cara}
	now := Labels{mei, cara, arif} // started again: Dana has no label now
	assert.Equal(t, "Candidate 3 has the SAP years; Candidates 2 and 2 trail.", relabel("Candidate 2 has the SAP years; Candidates 3 and 3 trail.", was, now))
	assert.Equal(t, "Candidates 3 and 2 are on hold.", relabel("Candidates 2 and 3 are on hold.", was, now), "2 → 3 and 3 → 2 in one pass")
	assert.Equal(t, "a candidate was called.", relabel("Candidate 1 was called.", was, now), "no label now")
	assert.Equal(t, "a candidate is new.", relabel("Candidate 9 is new.", was, now), "never a label")
	assert.Equal(t, "some candidates fit.", relabel("Candidates 1 and 2 fit.", was, now))
	assert.Equal(t, "Seen a Candidate 2 weeks ago, the Candidate 3 today.", relabel("Seen a Candidate 2 weeks ago, the Candidate 2 today.", was, now), "a number with its unit is no label")
}

func TestEarlierTurnsAsTheAISeesThemNow(t *testing.T) {
	str := func(s string) *string { return &s }
	desk := Desk{Names: map[string]string{dana: "Dana Lim", arif: "Arif Rahman"}}
	labels := Labels{mei, arif, dana} // started again
	rows := []store.AssistantAnswer{
		{Question: str("And Dana?"), Status: "queued", People: Labels{dana}},
		{Question: str("Is Jane Doe open to relocating?"), QuestionAi: str("Is the person open to relocating?"), Answer: str("She may be."), Status: "done"},
		{Question: str("Gone"), Status: "failed"},
		{Question: str("Candidate 1 vs Arif Rahman?"), Answer: str("Candidate 1 is stronger. She wants RM 8,500 a month."), Status: "done", People: Labels{dana, arif}},
	}
	got := earlierTurns(rows, deskText(desk, labels), labels, redact.Identity{})
	assert.Equal(t, Turn{Question: "And Candidate 3?", Answer: stillAnswering}, got[0], "still being answered")
	assert.Equal(t, "Is the person open to relocating?", got[1].Question, "as the AI saw it then")
	assert.Empty(t, got[2].Question, "a failed one is left out")
	assert.Equal(t, "Candidate 3 vs Candidate 2?", got[3].Question, "relabelled before the names: Candidate 1 was Dana")
	assert.Contains(t, got[3].Answer, "Candidate 3 is stronger.")
	assert.Contains(t, got[3].Answer, "8,500", "an amount the recruiter was shown goes back (1.301.0)")
	assert.Len(t, RecentTurns(got), 3)
}

// What was done with an earlier answer goes back to the AI with the desk's
// names as labels: a folder add said in an older wording never names them.
func TestEarlierDoneNotesNeverNameACandidate(t *testing.T) {
	str := func(s string) *string { return &s }
	desk := Desk{Names: map[string]string{dana: "Dana Lim", arif: "Arif Rahman"}}
	acts := []byte(`[{"kind":"folder","label":"Add","candidateId":"` + arif + `","done":"Added Arif Rahman to Data engineers"}]`)
	rows := []store.AssistantAnswer{{Question: str("Add Arif too"), Answer: str("Offered."), Status: "done", Actions: acts}}
	got := earlierTurns(rows, deskText(desk, Labels{dana, arif}), Labels{dana, arif}, redact.Identity{})
	assert.Contains(t, got[0].Answer, "(Done from this answer: Added Candidate 2 to Data engineers)")
	assert.NotContains(t, got[0].Answer, "Arif")
}
