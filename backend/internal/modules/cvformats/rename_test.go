package cvformats

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/config"
)

func TestARenamedCvKeepsItsWordExtensionAndIsANameNotAPath(t *testing.T) {
	for typed, want := range map[string]string{
		"Hyppies CV - Siti Aisyah.docx":  "Hyppies CV - Siti Aisyah.docx",
		"Hyppies CV - Siti Aisyah":       "Hyppies CV - Siti Aisyah.docx", // its extension added back
		"  For  ACME \t- Siti  .DOCX ":   "For ACME - Siti.docx",
		"../../etc/passwd":               "etc passwd.docx", // never a path
		"Q3\\shortlist/Siti":             "Q3 shortlist Siti.docx",
		"Siti\x00\nAisyah":               "Siti Aisyah.docx",
		"Si\u200bti \u202eAisyah\u2060":  "Siti Aisyah.docx", // unseen characters hide what a name says
		"CV....":                         "CV.docx",
		".docx":                          "",
		"   ":                            "",
		"Siti Aisyah — Senior Auditor 🙂": "Siti Aisyah — Senior Auditor 🙂.docx",
	} {
		assert.Equal(t, want, RenamedFile(typed, ".docx", false), typed)
	}
	long := RenamedFile(strings.Repeat("é", 300), ".docx", false)
	assert.Equal(t, maxNameRunes, len([]rune(long)), "at most the contract's 200 with its extension")
	assert.True(t, strings.HasSuffix(long, ".docx"))
}

func TestARenamedCvKeepsTheExtensionItsFileHas(t *testing.T) {
	// A formatted CV uploaded as a PDF stays a .pdf: a Word name would not open.
	assert.Equal(t, "Siti for ACME.pdf", RenamedFile("Siti for ACME", fileExt("Siti formatted.pdf"), false))
	assert.Equal(t, "Siti for ACME.pdf", RenamedFile("Siti for ACME.pdf", fileExt("x.pdf"), false))
	assert.Equal(t, "Siti for ACME.pdf.docx", RenamedFile("Siti for ACME.pdf", fileExt("x.docx"), false))
	assert.Equal(t, ".docx", fileExt("CV - Siti Aisyah"), "no extension: a Word file")
	assert.Equal(t, ".docx", fileExt("Siti_A.Rahman"), "a name with a dot in it")
	assert.Equal(t, ".docx", fileExt("CV v1.2"))
	long := RenamedFile("Shortlist", fileExt("v1."+strings.Repeat("x", 210)), true)
	assert.Equal(t, "Shortlist (Blinded).docx", long, "never a panic, never the old name's tail")
	assert.LessOrEqual(t, len([]rune(RenamedFile(strings.Repeat("a", 300), "."+strings.Repeat("b", 250), false))), 300)
}

func TestOnlyABlindCvsNameSaysBlinded(t *testing.T) {
	// The app tells blind CVs by "(Blinded)" in their name: a blind one keeps
	// it whatever is typed, another never takes it.
	for typed, want := range map[string]string{
		"Shortlist - Senior Auditor for ACME":           "Shortlist - Senior Auditor for ACME (Blinded).docx",
		"Contoh CV - Candidate C-4F2K9Q (Blinded).docx": "Contoh CV - Candidate C-4F2K9Q (Blinded).docx",
		"(blinded) Shortlist ( Blinded ).docx":          "Shortlist (Blinded).docx",
		"(Blinded)":                                     "",
	} {
		assert.Equal(t, want, RenamedFile(typed, ".docx", true), typed)
	}
	assert.Equal(t, "Siti for ACME.docx", RenamedFile("Siti for ACME (Blinded).docx", ".docx", false))
	long := RenamedFile(strings.Repeat("a", 300), ".docx", true)
	assert.Equal(t, maxNameRunes, len([]rune(long)))
	assert.True(t, strings.HasSuffix(long, " (Blinded).docx"))
}

func TestABlindCvsNameMayNotShowTheCandidateHoweverItIsWritten(t *testing.T) {
	linkedIn := "https://www.linkedin.com/in/siti-aisyah-88/"
	c := Candidate{FirstName: "Siti Aisyah", LastName: "binti Rahman", LinkedIn: &linkedIn}
	for _, name := range []string{
		"Shortlist - Siti Aisyah (Blinded).docx", "Shortlist - siti (Blinded).docx", "siti_aisyah (Blinded).docx",
		"siti-aisyah (Blinded).docx", "SitiAisyah (Blinded).docx", "aisyah (Blinded).docx", "RAHMAN (Blinded).docx",
		"sitiaisyah2024 (Blinded).docx", "CV siti-aisyah-88 (Blinded).docx",
	} {
		assert.Error(t, blindName(name, c), name)
	}
	for _, name := range []string{
		"Shortlist - Senior Auditor for ACME (Blinded).docx", "Candidate C-4F2K9Q (Blinded).docx",
		"Binti CV (Blinded).docx", // a lineage word is not the person
	} {
		assert.NoError(t, blindName(name, c), name)
	}
	obrien := Candidate{FirstName: "Mary", LastName: "O'Brien"}
	for _, name := range []string{"obrien shortlist (Blinded).docx", "OBrien_CV (Blinded).docx", "o'brien (Blinded).docx", "maryobrien (Blinded).docx"} {
		assert.Error(t, blindName(name, obrien), name)
	}
	grace := Candidate{FirstName: "Grace", LastName: "Tan"}
	assert.NoError(t, blindName("Grace period notes (Blinded).docx", grace), "an ordinary word alone")
	assert.Error(t, blindName("GraceTan (Blinded).docx", grace))
}

func TestTheEditorsTitleWaitsBriefly(t *testing.T) {
	release := make(chan struct{})
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer slow.Close()
	defer close(release)
	m := &Module{svc: &Service{}}
	m.UseOffice(config.Office{URL: slow.URL, JWTSecret: []byte(strings.Repeat("s", 32))}, "http://api")
	started := time.Now()
	m.svc.retitle(context.Background(), "doc_1", "key", "Siti for ACME.docx")
	require.Less(t, time.Since(started), retitleTimeout+3*time.Second, "the rename does not wait on a slow editor")
}
