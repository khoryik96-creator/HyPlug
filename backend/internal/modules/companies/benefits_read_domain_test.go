package companies

import (
	"fmt"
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
		NotPlaced: []string{"Free parking", "free  parking", " ", strings.Repeat("x", notPlacedChars+100)},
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
	assert.NotNil(t, got.CheckThese)
	assert.Zero(t, got.Found())
}

// A handbook's probation, notice and statutory notes are more than ten:
// the eleventh and later were dropped without a word (1.253.2).
func TestCleanBenefitsReadKeepsEveryFactNotPlacedTheWorkerKept(t *testing.T) {
	var many []string
	for i := range 25 {
		many = append(many, fmt.Sprintf("Fact %d not placed", i+1))
	}
	got := CleanBenefitsRead(BenefitsRead{NotPlaced: many}, nil, nil)
	assert.Len(t, got.NotPlaced, 25)
	long := "Notice period after confirmation: 1 month (Executive), 2 months (Manager), 3 months (Senior Manager); " +
		"during probation 2 weeks' written notice or salary in lieu, by either party"
	got = CleanBenefitsRead(BenefitsRead{NotPlaced: []string{long + "; " + long}}, nil, nil)
	assert.Equal(t, long+"; "+long, got.NotPlaced[0], "a fact of 300 characters is kept whole")
}

// What the reader's own check found is kept for the recruiter: on one line,
// each once, within limits.
func TestCleanBenefitsReadKeepsWhatToCheck(t *testing.T) {
	in := BenefitsRead{CheckThese: []string{
		"RM600 in \u201cDental: RM400 p.a. single / RM600 p.a. married\u201d", "rm600  in \u201cdental: rm400 p.a. single / rm600 p.a. married\u201d",
		"  ", "13% in\n\u201cEPF: employer 13%\u201d", strings.Repeat("y", checkChars+50),
	}}
	got := CleanBenefitsRead(in, nil, nil)
	if assert.Len(t, got.CheckThese, 3) {
		assert.Equal(t, "RM600 in \u201cDental: RM400 p.a. single / RM600 p.a. married\u201d", got.CheckThese[0])
		assert.Equal(t, "13% in \u201cEPF: employer 13%\u201d", got.CheckThese[1])
		assert.Len(t, []rune(got.CheckThese[2]), checkChars)
	}
	var lots []string
	for i := range checksMax + 5 {
		lots = append(lots, fmt.Sprintf("RM%d in a line", i))
	}
	assert.Len(t, CleanBenefitsRead(BenefitsRead{CheckThese: lots}, nil, nil).CheckThese, checksMax)
}
