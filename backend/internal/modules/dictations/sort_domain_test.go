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
