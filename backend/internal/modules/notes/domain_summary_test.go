package notes_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

func TestSummaryTextTakesPayOutSentenceBySentence(t *testing.T) {
	// One long line, as a call often is: pay said early takes nothing after it.
	call := "Call on 3 Dec 2026 by Aina Test\n\nWhy look? No growth. My salary is 8,200 now. Bonus was 2 months. " +
		"Expecting RM9k or nine thousand. I have 5 years in payroll since 2019. My notice is 1 month! Email me at a.test@example.com."
	got := notes.SummaryText(call)
	assert.Equal(t, "Why look? No growth. My [salary removed] Bonus was [number] months. "+
		"Expecting [amount removed] or [amount removed]. I have 5 years in payroll since 2019. My notice is 1 month! Email me at [email removed].", got)
}

func TestSummaryTextIsNeverLongerThanAFullCall(t *testing.T) {
	call := strings.Repeat("Expects 9k. ", notes.MaxBody(notes.KindTranscript)/12)
	assert.LessOrEqual(t, len([]rune(call)), notes.MaxBody(notes.KindTranscript))
	got := notes.SummaryText(call)
	assert.NotContains(t, got, "9k")
	n := len([]rune(got))
	assert.LessOrEqual(t, n, notes.MaxBody(notes.KindTranscript), "cut to what a full call may be")
	assert.Greater(t, n, notes.MaxBody(notes.KindTranscript)-20)
}

func TestCleanSummaryKeepsKnownHeadingsInOrderAsShortPlainPoints(t *testing.T) {
	long := strings.Repeat("word ", 100)
	got := notes.CleanSummary([]notes.SummarySection{
		{Heading: "next_steps", Points: []string{"1. Call back on Monday", "  "}},
		{Heading: "salary", Points: []string{"Earns a lot"}},
		{Heading: "situation", Points: []string{"- **Payroll lead**", "Payroll lead", "Wants RM 9,000"}},
		{Heading: "situation", Points: []string{long}},
		{Heading: "concerns", Points: []string{""}},
	})
	assert.Len(t, got, 2)
	assert.Equal(t, "situation", got[0].Heading)
	assert.Equal(t, []string{"Payroll lead", "Wants [amount removed]"}, got[0].Points[:2])
	assert.LessOrEqual(t, len([]rune(got[0].Points[2])), notes.MaxSummaryPoint)
	assert.True(t, strings.HasSuffix(got[0].Points[2], "…"))
	assert.Equal(t, notes.SummarySection{Heading: "next_steps", Points: []string{"Call back on Monday"}}, got[1])
}

func TestSummaryOfSaysTheAIIsOffUnlessWrittenOrBeingWritten(t *testing.T) {
	assert.Equal(t, notes.SummaryAIOff, notes.SummaryOf("", nil, "", false).Status)
	assert.Equal(t, notes.SummaryAIOff, notes.SummaryOf(notes.SummaryFailed, nil, "x", false).Status)
	assert.Equal(t, notes.SummaryNone, notes.SummaryOf("", nil, "", true).Status)
	assert.Equal(t, notes.Summary{Status: notes.SummaryFailed, Error: "x"}, notes.SummaryOf(notes.SummaryFailed, nil, "x", true))
	assert.Equal(t, notes.SummaryDone, notes.SummaryOf(notes.SummaryDone, nil, "", false).Status)
}
