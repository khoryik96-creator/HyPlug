package cvformats

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestARenamedCvKeepsItsWordExtensionAndIsANameNotAPath(t *testing.T) {
	for typed, want := range map[string]string{
		"Hyppies CV - Siti Aisyah.docx":   "Hyppies CV - Siti Aisyah.docx",
		"Hyppies CV - Siti Aisyah":        "Hyppies CV - Siti Aisyah.docx", // its extension added back
		"  For  ACME \t- Siti  .DOCX ":    "For ACME - Siti.docx",
		"../../etc/passwd":                "etc passwd.docx", // never a path
		"Q3\\shortlist/Siti":              "Q3 shortlist Siti.docx",
		"Siti\x00\nAisyah":                "Siti Aisyah.docx",
		"CV....":                          "CV.docx",
		".docx":                           "",
		"   ":                             "",
		"Siti Aisyah — Senior Auditor 🙂": "Siti Aisyah — Senior Auditor 🙂.docx",
	} {
		assert.Equal(t, want, RenamedFile(typed), typed)
	}
	long := RenamedFile(strings.Repeat("é", 300))
	assert.Equal(t, maxNameRunes+len([]rune(wordExtension)), len([]rune(long)), "at most the contract's 200 with its extension")
	assert.True(t, strings.HasSuffix(long, ".docx"))
}
