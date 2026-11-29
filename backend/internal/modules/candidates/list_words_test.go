package candidates

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestNotInListsAllowsListWordsAndOnesAlreadyThere(t *testing.T) {
	lists := map[string]map[string]string{
		"it_skill":       {"Python": "Python", "PHP": "PHP"},
		"certification":  {"ACCA": "ACCA"},
		"specialization": {"Marketing": "Marketing"},
	}
	before := &Profile{Skills: []string{"Cobol"}}
	ok := Profile{Skills: []string{"python", "Cobol"}, Certifications: []string{"acca"}, Specialization: ptr("marketing")}
	assert.Empty(t, NotInLists(lists, before, ok), "in the lists ignoring case, or already the candidate's")

	bad := Profile{Skills: []string{"Rust", "Go"}, Certifications: []string{"PMP"}, Specialization: ptr("Astrology")}
	errs := NotInLists(lists, nil, bad)
	fields := make([]string, len(errs))
	for i, e := range errs {
		fields[i] = e.Field
	}
	assert.Equal(t, []string{"specialization", "skills", "certifications"}, fields, "one problem per field")
	assert.Contains(t, errs[1].Message, `"Rust"`)
}
