package companies

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestCleanBenefitsReadKeepsOnlyTheTemplatesItems(t *testing.T) {
	yes := true
	in := BenefitsRead{
		Grades: []string{" Executive ", "executive", "Manager", ""},
		Benefits: []FoundBenefit{
			{Key: "annual_leave", ByGrade: []GradeValue{{Grade: "executive", Value: "18 days"}, {Grade: "Manager", Value: " 21 days "}, {Grade: "Director", Value: "30 days"}}, Value: ptr("18 days")},
			{Key: "annual_leave", Value: ptr("a second one is ignored")},
			{Key: "medical", Value: ptr("  RM 2,000 a year "), Remarks: ptr("Family\r\nincluded")},
			{Key: "made_up", Value: ptr("not in the template")},
			{Key: "dental_optical", Value: ptr("   "), Remarks: nil},
		},
		PreOffer:  []FoundStep{{Key: "background_check", Applies: &yes}, {Key: "payslips"}, {Key: "nope", Applies: &yes}},
		NotPlaced: []string{"Free parking", "free  parking", " ", strings.Repeat("x", 300)},
	}
	got := CleanBenefitsRead(in, map[string]bool{"annual_leave": true, "medical": true, "dental_optical": true}, map[string]bool{"background_check": true, "payslips": true})
	assert.Equal(t, []string{"Executive", "Manager"}, got.Grades, "each grade once, as read first")
	if assert.Len(t, got.Benefits, 2) {
		assert.Equal(t, "annual_leave", got.Benefits[0].Key)
		assert.Nil(t, got.Benefits[0].Value, "a value per grade stands for the value")
		assert.Equal(t, []GradeValue{{Grade: "Executive", Value: "18 days"}, {Grade: "Manager", Value: "21 days"}}, got.Benefits[0].ByGrade, "only the grades read")
		assert.Equal(t, "RM 2,000 a year", *got.Benefits[1].Value)
		assert.Equal(t, "Family\nincluded", *got.Benefits[1].Remarks)
	}
	assert.Equal(t, []FoundStep{{Key: "background_check", Applies: &yes}}, got.PreOffer, "a step it says nothing of is left as it is")
	assert.Equal(t, 3, got.Found())
	if assert.Len(t, got.NotPlaced, 2) {
		assert.Equal(t, "Free parking", got.NotPlaced[0])
		assert.Len(t, []rune(got.NotPlaced[1]), notPlacedChars)
	}
}

func TestCleanBenefitsReadOfNothingIsEmptyLists(t *testing.T) {
	got := CleanBenefitsRead(BenefitsRead{}, nil, nil)
	assert.NotNil(t, got.Grades)
	assert.NotNil(t, got.Benefits)
	assert.NotNil(t, got.PreOffer)
	assert.NotNil(t, got.NotPlaced)
	assert.Zero(t, got.Found())
}
