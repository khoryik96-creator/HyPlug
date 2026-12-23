package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/saveonce"
)

// A screening call saved before update calls were recorded too (1.257.0) is
// known when it is sent again: what it was compared by then is as it was.
func TestAScreeningCallsPrintIsAsItWasBeforeUpdateCalls(t *testing.T) {
	t.Parallel()
	in := Screening{SaveKey: "4f1c8a52-9a70-4b0e", Notes: "Keen", Sensitive: true, Transcript: "Hello Dana", Outcome: "interested"}
	before := saveonce.Print("cand_1", in.Notes, in.Sensitive, in.Transcript, in.Outcome, in.Reminders, in.CalledOn, in.CalledBy)
	assert.Equal(t, before, screeningPrint("cand_1", in))
	in.Kind = CallScreening
	assert.Equal(t, before, screeningPrint("cand_1", in), "said to be one: the same call")
	in.Kind = CallUpdate
	assert.NotEqual(t, before, screeningPrint("cand_1", in), "another kind of call")
}

func TestTheSalaryGivenOnAnUpdateCallGoesOverTheProfiles(t *testing.T) {
	t.Parallel()
	typed := func(s string) *string { return &s }
	basic := &SalaryAmount{Description: typed("8500 basic, 500 allowance"), Amount: "9000.00", Currency: "MYR", Period: "month"}
	hoped := &SalaryRange{Min: "11000.00", Max: typed("12000.00"), Currency: "MYR", Period: "month"}
	now := &Compensation{Version: 3, Current: basic, Expected: hoped, SalaryNotes: typed("13th month paid")}
	month := func(amount string) *SalaryAmount {
		return &SalaryAmount{Amount: amount, Currency: "MYR", Period: "month"}
	}

	none := map[string]SalaryInput{
		"nothing":                  {},
		"the same figure":          {Current: month("9000")},
		"the same expected salary": {Expected: &SalaryRange{Min: "11000", Max: typed("12000"), Currency: "MYR", Period: "month"}},
		"the same notes":           {SalaryNotes: Change[*string]{Set: true, Value: typed("13th month paid")}},
	}
	for name, in := range none {
		assert.Nil(t, in.over(now), name)
	}
	assert.Nil(t, (*SalaryInput)(nil).over(now))

	in := SalaryInput{ExpectedVersion: 3, Expected: &SalaryRange{Min: "13000", Currency: "MYR", Period: "month"}}
	got := in.over(now)
	require.NotNil(t, got)
	assert.Equal(t, basic, got.Current, "the current salary, with its wording, as it was")
	assert.Equal(t, "13000", got.Expected.Min)
	assert.False(t, got.SalaryNotes.Set, "the notes as they are")
	assert.Equal(t, 3, got.ExpectedVersion)

	reworded := *basic
	reworded.Description = typed("9000 basic")
	got = (&SalaryInput{Current: &reworded}).over(now)
	require.NotNil(t, got, "the same figure, worked out otherwise")
	assert.Equal(t, hoped, got.Expected)
	require.NotNil(t, (&SalaryInput{Current: month("9000")}).over(nil), "the first salary kept")
}

func TestAnUpdateCallsNoteWithoutWords(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "Updated on the call: notice period, salary.", updateCallNote(saidNew, saidNew, true))
	assert.Equal(t, "Updated on the call: salary.", updateCallNote(notSaid, saidNew, false))
	assert.Equal(t, "Updated on the call: notice period.\nGiven on the call, but a later call's stays on the profile: salary.", updateCallNote(saidNew, saidBefore, false))
	assert.Equal(t, "Still the same on the call: notice period.", updateCallNote(saidAsIs, notSaid, false))
	assert.Equal(t, "Update call: the whole call is kept as a sensitive note.", updateCallNote(notSaid, notSaid, true))
	assert.Empty(t, updateCallNote(notSaid, notSaid, false))
}
