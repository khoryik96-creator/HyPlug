package companies

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/simpledoc"
)

// A downloaded list of benefits reads as the client's page does: a line for
// each fact, not all of them run together (1.297.0).
func TestBenefitsAreWrittenALineForEachFact(t *testing.T) {
	text := func(s string) *string { return &s }
	cells := func(b Benefits) [][]string {
		var out [][]string
		for _, x := range BenefitsDoc("Contoh Berhad", b) {
			if x.Kind == simpledoc.Row {
				out = append(out, x.Cells)
			}
		}
		return out
	}
	leave := Benefit{Label: "Other leave", Value: text("Sick leave: 28 days; Marriage leave: 3 days (once; paid)\n- Study leave"), Remarks: text("After 3 months; pro-rated")}
	assert.Equal(t, [][]string{{"Other leave", "Sick leave: 28 days\nMarriage leave: 3 days (once; paid)\n- Study leave", "After 3 months\npro-rated"}},
		cells(Benefits{Benefits: []Benefit{leave}}))
	typed := Benefit{Label: "Other leave", Value: text("Sick leave: 28 days;\nMarriage leave: 3 days;\n\nhttp://x;y; "), Remarks: text(" ")}
	assert.Equal(t, [][]string{{"Other leave", "Sick leave: 28 days\nMarriage leave: 3 days\nhttp://x;y", ""}},
		cells(Benefits{Benefits: []Benefit{typed}}), "a line that ends in a semicolon too")
	medical := Benefit{Label: "Medical", ByGrade: []GradeValue{{Grade: "Executive", Value: "Clinic: RM 1,500; Hospital: RM 60,000"}}}
	assert.Equal(t, [][]string{{"Medical", "Clinic: RM 1,500\nHospital: RM 60,000", "—", ""}},
		cells(Benefits{Grades: []string{"Executive", "Manager"}, Benefits: []Benefit{medical}}))
}
