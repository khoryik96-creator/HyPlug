package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestAFilesTypeInJobAdderIsSaidInWords(t *testing.T) {
	for in, want := range map[string]string{"Terms": "Terms", "JobDescription": "Job description", "FormattedResume": "Formatted resume",
		"CompanyTerms": "Company terms", " Police  Check ": "Police Check", "CV": "CV", "Other": "", "other": "", " ": ""} {
		got := KindInWords(&in)
		assert.Equal(t, want, ptr(got), in)
		assert.Equal(t, want == "", got == nil, in)
	}
	assert.Nil(t, KindInWords(nil))
}
