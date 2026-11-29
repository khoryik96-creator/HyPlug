package dictations

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNumbersNeverReachTheAIAndComeBack(t *testing.T) {
	masked, amounts := Mask("Current RM 8,500 plus 2 months bonus, expects 9.5k; notice 1 month, left in 2023.")
	assert.Equal(t, "Current RM ⟨1⟩ plus ⟨2⟩ months bonus, expects ⟨3⟩k; notice ⟨4⟩ month, left in ⟨5⟩.", masked)
	assert.Equal(t, []string{"8,500", "2", "9.5", "1", "2023"}, amounts)

	asked := []Section{{"rfl", "RFL"}, {"current_salary", "Current salary"}, {"expected_salary", "Expected salary"}, {"np", "NP"}}
	sorted, problem := Restore(asked, []SortedText{
		{"current_salary", "Current RM ⟨1⟩ plus ⟨2⟩ months bonus"}, {"expected_salary", "expects ⟨3⟩k"},
		{"np", "notice <4> month"}, {"made_up", "ignored"},
	}, "left in ⟨5⟩.", amounts)
	assert.Empty(t, problem)
	assert.Equal(t, []SortedText{
		{"current_salary", "Current RM 8,500 plus 2 months bonus"}, {"expected_salary", "expects 9.5k"}, {"np", "notice 1 month"},
	}, sorted.Sections, "in the order asked, empty ones left out, sections not asked for dropped")
	assert.Equal(t, "left in 2023.", sorted.Other)
}

func TestASortThatLosesOrInventsANumberIsNotUsed(t *testing.T) {
	_, amounts := Mask("expects 9k, notice 1 month")
	asked := []Section{{"es", "ES"}}
	_, problem := Restore(asked, []SortedText{{"es", "expects ⟨1⟩k"}}, "", amounts)
	assert.Equal(t, lost, problem, "the notice period's number went missing")
	_, problem = Restore(asked, []SortedText{{"es", "expects ⟨1⟩k ⟨3⟩"}}, "notice ⟨2⟩ month", amounts)
	assert.Equal(t, lost, problem, "a number the notes did not have")
}

func TestTheLanguageIsEnglishUnlessChosen(t *testing.T) {
	for in, want := range map[string]string{"": "en", " MS ": "ms", "zh": "zh"} {
		got, ok := Language(in)
		assert.True(t, ok)
		assert.Equal(t, want, got)
	}
	_, ok := Language("fr")
	assert.False(t, ok)
}

func TestARecordingIsKnownByItsFirstBytes(t *testing.T) {
	assert.Equal(t, "audio/webm", AudioKind([]byte{0x1A, 0x45, 0xDF, 0xA3, 1}))
	assert.Equal(t, "audio/ogg", AudioKind([]byte("OggS....")))
	assert.Equal(t, "audio/mp4", AudioKind([]byte("\x00\x00\x00\x20ftypM4A ....")))
	assert.Equal(t, "audio/wav", AudioKind([]byte("RIFF\x00\x00\x00\x00WAVEfmt ")))
	assert.Equal(t, "audio/mpeg", AudioKind([]byte("ID3\x04....")))
	assert.Equal(t, "audio/flac", AudioKind([]byte("fLaC....")))
	assert.Empty(t, AudioKind([]byte("%PDF-1.7")))
}
