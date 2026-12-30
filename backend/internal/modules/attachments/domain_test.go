package attachments

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFileName(t *testing.T) {
	long := strings.Repeat("é", 300)
	for in, want := range map[string]string{
		" Offer letter.pdf ":     "Offer letter.pdf",
		`C:\Users\aina\NDA.docx`: "NDA.docx",
		"../../etc/passwd":       "passwd",
		"":                       "file",
		"folder/":                "file",
		".":                      "file",
		long + ".pdf":            strings.Repeat("é", 251) + ".pdf",
		long:                     strings.Repeat("é", 255),
		"x." + long:              "x." + strings.Repeat("é", 253),
	} {
		assert.Equal(t, want, FileName(in), "%q", in)
	}
}
