package notes

import (
	"math"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOnlyCallsTakeAnOutcome(t *testing.T) {
	for _, kind := range []string{"screening", "call", "update_call", "bd_call"} {
		assert.True(t, TakesOutcome(kind), kind)
		assert.Empty(t, CheckOutcome(kind, "call_back"), kind)
	}
	for _, kind := range []string{"general", "reference", "client_meeting", "internal_interview", "transcript", "whatsapp"} {
		assert.False(t, TakesOutcome(kind), kind)
		assert.Len(t, CheckOutcome(kind, "interested"), 1, kind)
		assert.Empty(t, CheckOutcome(kind, ""), "none is always fine")
	}
	assert.Len(t, CheckOutcome("call", "maybe"), 1, "not an outcome")
	assert.Len(t, Outcomes, 6)
}

func TestAnOutcomeChangeIsAuditedAsTheOutcomeOnly(t *testing.T) {
	changes := WithOutcomeChange(map[string]any{"changed": []string{"body"}}, "call_back", "", false)
	assert.Equal(t, []string{"body", "outcome"}, changes["changed"])
	assert.Equal(t, map[string]any{"from": "call_back", "to": nil}, changes["outcome"])
	assert.NotContains(t, changes, "sensitive")
	changes = WithOutcomeChange(map[string]any{}, "", "interested", true)
	assert.Equal(t, map[string]any{"from": nil, "to": "interested"}, changes["outcome"])
	assert.Equal(t, true, changes["sensitive"])
}

func TestASensitiveCallsOutcomeIsSeenOnlyByThoseWhoMayReadIt(t *testing.T) {
	created := map[string]any{"noteId": "note_1", "kind": "call", "sensitive": true, "outcome": "not_interested"}
	assert.Equal(t, map[string]any{"noteId": "note_1", "kind": "call", "sensitive": true}, OutcomeSeenBy(created, false))
	assert.Equal(t, created, OutcomeSeenBy(created, true), "with notes.sensitive:read, as kept")
	assert.Contains(t, created, "outcome", "the entry itself is untouched")
	edited := WithOutcomeChange(map[string]any{"noteId": "note_1"}, "call_back", "interested", true)
	seen := OutcomeSeenBy(edited, false)
	assert.NotContains(t, seen, "outcome")
	assert.Equal(t, []string{"outcome"}, seen["changed"], "that it changed is still said")
	plain := map[string]any{"noteId": "note_2", "sensitive": false, "outcome": "interested"}
	assert.Equal(t, plain, OutcomeSeenBy(plain, false), "a plain call's outcome is seen by all")
}

func TestACallBacksReminderSaysSo(t *testing.T) {
	assert.Equal(t, "Call back: Driving, ring after lunch", ReminderTitleOf("Driving, ring after lunch 📅 12 Dec 2026", false, "call_back"))
	assert.Equal(t, "Call back: a sensitive note", ReminderTitleOf("Salary talk", true, "call_back"))
	assert.Equal(t, "Reminder: Driving", ReminderTitleOf("Driving", false, "interested"), "other outcomes keep the usual title")
	assert.Equal(t, ReminderTitle("Driving", false), ReminderTitleOf("Driving", false, ""))
}

func model(active bool, examples int) OutcomeModel {
	w := [][]float32{make([]float32, Dimensions), make([]float32, Dimensions)}
	w[0][0], w[1][1] = 4, 4
	return OutcomeModel{Model: "m@1", Labels: []string{"interested", "call_back"}, Weights: w, Bias: []float32{0, 0}, Examples: examples, Active: active}
}

func meaning(at int) []float32 {
	v := make([]float32, Dimensions)
	v[at] = 1
	return v
}

func TestTheOutcomeModelSuggestsOnlyWhenSureAndLearnedFromEnough(t *testing.T) {
	m := model(true, MinOutcomeExamples)
	got, sure := m.Suggest("m@1", meaning(1))
	assert.Equal(t, "call_back", got)
	assert.InDelta(t, 1/(1+math.Exp(-4)), sure, 1e-6)
	got, _ = m.Suggest("m@1", meaning(5))
	assert.Empty(t, got, "an even split is not sure enough")
	got, _ = m.Suggest("other@2", meaning(1))
	assert.Empty(t, got, "a meaning read by another model is not weighed")
	got, _ = m.Suggest("m@1", meaning(1)[:10])
	assert.Empty(t, got)

	assert.False(t, model(true, MinOutcomeExamples-1).Usable(), "too few calls")
	assert.False(t, model(false, 1000).Usable(), "not better than the baseline")
	broken := model(true, 1000)
	broken.Weights[1] = broken.Weights[1][:3]
	assert.False(t, broken.Usable())
	got, _ = model(false, 1000).Suggest("m@1", meaning(1))
	assert.Empty(t, got)

	assert.True(t, BeatsBaseline(0.6, 0.5))
	assert.False(t, BeatsBaseline(0.53, 0.5))
}

func TestWeightsAreKeptFlatAndReadBack(t *testing.T) {
	w := model(true, 1000).Weights
	flat := Flatten(w)
	require.Len(t, flat, 2*Dimensions)
	assert.Equal(t, w, Unflatten(flat, 2))
	assert.Nil(t, Unflatten(flat[:10], 2))
	assert.Nil(t, Unflatten(nil, 0))
}

func TestWhatTheMeaningModelReadsOfACallHasNoSalaryOrNumbers(t *testing.T) {
	got := LearnText("Call on 8 Dec 2026 by Hafiz\n\nExpected salary: RM 9,500\nEarns 8.2k now; call me on 012-345 6789 after lunch")
	for _, leak := range []string{"Hafiz", "9,500", "8.2k", "345", "6789"} {
		assert.NotContains(t, got, leak)
	}
	assert.Contains(t, got, "after lunch")
	assert.NotContains(t, got, "\n", "one line")
	assert.Empty(t, LearnText("No answer"), "only the outcome's name")
	assert.Empty(t, LearnText("Call back."), "only the outcome's name")
	assert.Empty(t, LearnText("Rang twice"), "too few words")
}

func TestALongCallIsReadByItsStartAndItsEndAlikeLearningAndSuggesting(t *testing.T) {
	long := "Rang about the Finance Manager role. " + strings.Repeat("Talked through the team and the systems they use. ", 60) +
		"In the end she was driving and asked me to ring back on Friday."
	got := LearnText(long)
	assert.LessOrEqual(t, len([]rune(got)), maxMeaningText, "about what the meaning model reads")
	assert.True(t, strings.HasPrefix(got, "Rang about the Finance Manager role."), got)
	assert.True(t, strings.HasSuffix(got, "asked me to ring back on Friday."), "how it ended, said last, is read: %q", got)
	assert.Contains(t, got, " … ")
	assert.Equal(t, got, SuggestText(long), "a suggestion reads a call as the model learned calls")
	short := "Keen on the role, send the JD."
	assert.Equal(t, short, LearnText(short))
}
