package shortlists

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func idsOf(cvs []ClientCV) []string {
	out := make([]string, len(cvs))
	for i, c := range cvs {
		out[i] = c.ID
	}
	return out
}

// Blind first, then with the name, then edited in HyPlug, then uploaded: the
// main CV first there; each group newest first.
func TestCVsAreOfferedInAClearOrder(t *testing.T) {
	newestFirst := []ClientCV{
		{ID: "new-upload", Kind: Uploaded}, {ID: "edited", Kind: Edited}, {ID: "named-2", Kind: Formatted}, {ID: "main-upload", Kind: Uploaded, Main: true},
		{ID: "blind", Kind: Blind}, {ID: "named-1", Kind: Formatted, Main: true}, {ID: "old-upload", Kind: Uploaded},
	}
	assert.Equal(t, []string{"blind", "named-2", "named-1", "edited", "main-upload", "new-upload", "old-upload"}, idsOf(Offered(newestFirst)))
	assert.Equal(t, "new-upload", newestFirst[0].ID, "the list given is left as it was")
	assert.Empty(t, Offered(nil))
}

func TestTheSuggestedCVIsTheBestFormattedOneElseTheirMain(t *testing.T) {
	blind, named, edited := ClientCV{ID: "blind", Kind: Blind}, ClientCV{ID: "named", Kind: Formatted}, ClientCV{ID: "edited", Kind: Edited}
	paid := ClientCV{ID: "paid", Kind: Formatted, WithSalary: true}
	main, newer, agency := ClientCV{ID: "main", Kind: Uploaded, Main: true}, ClientCV{ID: "newer", Kind: Uploaded}, ClientCV{ID: "agency", Kind: Uploaded, Source: "formatted"}
	for want, cvs := range map[string][]ClientCV{
		"blind":  {main, named, blind, edited},
		"named":  {main, paid, named},
		"edited": {paid, edited, main},
		"paid":   {main, paid},
		"agency": {main, agency},
		"main":   {newer, main},
		"newer":  {newer, {ID: "older", Kind: Uploaded}},
	} {
		got := Suggested(Offered(cvs))
		if assert.NotNil(t, got, want) {
			assert.Equal(t, want, *got)
		}
	}
	assert.Nil(t, Suggested(nil), "no CV at all")
}

func TestTheNameTheClientSees(t *testing.T) {
	const ref = "Candidate C-4F2K9Q"
	yes, no := true, false
	blind := ClientCV{Kind: Blind}
	showsName := ClientCV{Kind: Uploaded, Checked: true, Shows: Shows{Name: true}}
	blindElsewhere := ClientCV{Kind: Uploaded, Checked: true}
	scan := ClientCV{Kind: Uploaded}
	for _, c := range []struct {
		say  string
		cv   ClientCV
		hide *bool
		want string
	}{
		{"a blind CV has the reference", blind, nil, ref},
		{"whatever is asked", blind, &no, ref},
		{"the CV shows the name", showsName, nil, "Siti Tan"},
		{"hidden when asked, though the CV shows it", showsName, &yes, ref},
		{"a blind CV made elsewhere", blindElsewhere, nil, ref},
		{"with the name when asked", blindElsewhere, &no, "Siti Tan"},
		{"a CV that could not be checked", scan, nil, ref},
	} {
		assert.Equal(t, c.want, Label(c.cv, c.hide, " Siti Tan ", ref), c.say)
	}
	assert.Equal(t, ref, Label(showsName, nil, " ", ref), "no name on record")
}

func TestPickSaysWhyACVMayNotGo(t *testing.T) {
	cvs := ClientCVs{Items: []ClientCV{{ID: "a"}}, SalaryHeld: []string{"paid"}}
	cv, reason := cvs.Pick("a")
	assert.Equal(t, "a", cv.ID)
	assert.Empty(t, reason)
	_, reason = cvs.Pick("paid")
	assert.Contains(t, reason, "salary, which your role may not see")
	_, reason = cvs.Pick("binned")
	assert.Contains(t, reason, "not one of their CVs any more")
}
