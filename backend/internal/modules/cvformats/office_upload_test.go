package cvformats

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

func TestAnUploadedCVsEditIsNamedAsItIsWithEdited(t *testing.T) {
	for name, want := range map[string]string{
		"Dana Lim - Northwind profile.docx": "Dana Lim - Northwind profile (edited).docx",
		"Dana Lim (edited).docx":            "Dana Lim (edited).docx",
		"Dana Lim (Edited).DOCX":            "Dana Lim (Edited).DOCX",
		"Dana Lim.v2.docx":                  "Dana Lim.v2 (edited).docx",
		"Dana Lim profile":                  "Dana Lim profile (edited).docx",
		"Dana Lim profile.doc":              "Dana Lim profile (edited).docx",
		"Dana Lim.v2":                       "Dana Lim.v2 (edited).docx",
		"":                                  "CV (edited).docx",
	} {
		assert.Equal(t, want, editedName(name), name)
	}
}

func TestOnlyAFormattedWordFileOpensInTheWordEditorAndOthersSayWhy(t *testing.T) {
	word := docx(t, `<w:p><w:r><w:t>Dana Lim</w:t></w:r></w:p>`)
	require.NoError(t, officeOpens(FormattedFile{Source: "formatted", FileName: "Dana Lim.docx", Data: word}))
	require.NoError(t, officeOpens(FormattedFile{Source: "formatted", FileName: "Dana Lim.pdf", Data: word}), "the bytes count, not the name")

	for name, tc := range map[string]struct {
		f    FormattedFile
		says string
	}{
		"pdf":      {FormattedFile{Source: "formatted", FileName: "cv.pdf", Data: []byte("%PDF-1.4\n%%EOF\n")}, "is a PDF"},
		"doc":      {FormattedFile{Source: "formatted", FileName: "cv.doc", Data: []byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0}}, "old Word file (.doc)"},
		"rtf":      {FormattedFile{Source: "formatted", FileName: "cv.rtf", Data: []byte(`{\rtf1 Dana Lim}`)}, "a Rich Text file (.rtf)"},
		"picture":  {FormattedFile{Source: "formatted", FileName: "cv.png", Data: []byte("\x89PNG\r\n\x1a\n0000")}, "a picture"},
		"unknown":  {FormattedFile{Source: "formatted", FileName: "cv.bin", Data: []byte("PK\x03\x04 not a zip")}, "not a Word file"},
		"theirs":   {FormattedFile{Source: "original", FileName: "cv.docx", Data: word}, "Only a formatted CV opens"},
		"linkedin": {FormattedFile{Source: "linkedin", FileName: "cv.docx", Data: word}, "tag this CV as formatted"},
	} {
		err := officeOpens(tc.f)
		e, ok := apperr.As(err)
		require.True(t, ok, name)
		assert.Equal(t, api.ErrorCodeOFFICENOTEDITABLE, e.Code, name)
		assert.Contains(t, e.Message, tc.says, name)
		assert.LessOrEqual(t, len(e.Message), 300, "%s: plain and short", name)
	}
}

func TestAnUploadedCVIsBlindWhenItsNameSaysSo(t *testing.T) {
	assert.True(t, uploadedMade("doc_1", FormattedFile{CandidateID: "cnd_1", FileName: "Candidate C-4F2K9Q (Blinded).docx"}).Blind)
	made := uploadedMade("doc_1", FormattedFile{CandidateID: "cnd_1", FileName: "Dana Lim profile.docx"})
	assert.False(t, made.Blind || made.IncludeSalary || made.FromUpload)
	assert.Equal(t, "cnd_1", made.CandidateID)
}
