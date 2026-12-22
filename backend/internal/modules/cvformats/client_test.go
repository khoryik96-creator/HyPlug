package cvformats

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// What a CV shows a client is said from all it says: the candidate's details
// as on their profile and as read from the CVs they sent.
func TestShowsOf(t *testing.T) {
	dana := Candidate{FirstName: "Dana", LastName: "Lim", Email: ptr("dana.lim@mail.test"), Phone: ptr("+60 12-345 6789"), LinkedIn: ptr("https://www.linkedin.com/in/dana-lim-kl/")}
	profile := theirsOf(dana, nil)
	assert.Equal(t, ClientShows{Name: true, Email: true, Phone: true, LinkedIn: true},
		showsOf("Dana Lim\nDANA.LIM@mail.test, 012-345 6789\nlinkedin.com/in/Dana-Lim-KL", profile))
	assert.Equal(t, ClientShows{Phone: true}, showsOf("Reach me at 012\u00a0\u2013\u00a0345\u00a06789", profile), "as Word writes a dash")
	assert.Equal(t, ClientShows{}, showsOf("Finance Manager, 2019 - 2023", profile))
	assert.Equal(t, ClientShows{Salary: true}, showsOf("Expected salary: MYR 6,500", profile))

	// An address only a CV they sent has is theirs in every CV; one no CV of
	// theirs has may be the agency's own.
	const cv = "Accountant | d.lim@other.test | 013-999 8888 | linkedin.com/in/dlim"
	assert.Equal(t, ClientShows{}, showsOf(cv, profile))
	assert.Equal(t, ClientShows{Email: true, Phone: true, LinkedIn: true},
		showsOf(cv, theirsOf(dana, []Contact{{Email: "x@y.test"}, {Email: "d.lim@other.test", Phone: "013-999 8888", LinkedIn: "linkedin.com/in/dlim"}})))
}

// Every way a file can fail to open leaves its CV unchecked, never clean.
func TestAllTextIsOnlyWholeWhenTheFileWasLookedInto(t *testing.T) {
	file := func(data []byte, err error) func() ([]byte, error) {
		return func() ([]byte, error) { return data, err }
	}
	word := docxParts(t, map[string]string{"word/document.xml": `<w:p><w:r><w:t>Finance Manager</w:t></w:r></w:p>`})
	pdf := []byte("%PDF-1.4\n1 0 obj <</URI(mailto:dana.lim@mail.test)>> endobj\ntrailer <<>>")
	for say, c := range map[string]struct {
		cv    CandidateCV
		text  string
		whole bool
	}{
		"a Word file not read yet":  {CandidateCV{ContentType: filekind.DOCX, File: file(word, nil)}, "Finance Manager", true},
		"a Word file that is not":   {CandidateCV{ContentType: filekind.DOCX, Text: "Read", ReadWhole: true, File: file([]byte("PK"), nil)}, "Read", false},
		"a PDF":                     {CandidateCV{ContentType: filekind.PDF, Text: "Read", ReadWhole: true, File: file(pdf, nil)}, "mailto:dana.lim@mail.test", true},
		"a PDF not read yet":        {CandidateCV{ContentType: filekind.PDF, File: file(pdf, nil)}, "mailto:dana.lim@mail.test", false},
		"a scan with nothing on it": {CandidateCV{ContentType: filekind.PDF, Text: " \n", ReadWhole: true, File: file(pdf, nil)}, "mailto:dana.lim@mail.test", false},
		"a file not there":          {CandidateCV{ContentType: filekind.PDF, Text: "Read", ReadWhole: true, File: file(nil, assert.AnError)}, "Read", false},
	} {
		text, whole := allText(c.cv)
		assert.Contains(t, text, c.text, say)
		assert.Equal(t, c.whole, whole, say)
	}
}

// What a reader sees of a Word file: its pages, header, footer and links, not
// its author.
func TestReadPagesTakesWhatAReaderSees(t *testing.T) {
	file := docxParts(t, map[string]string{
		"word/document.xml":            `<w:p><w:r><w:t>Finance Manager</w:t></w:r></w:p>`,
		"word/footer1.xml":             `<w:p><w:r><w:t>012-345 6789</w:t></w:r></w:p>`,
		"word/_rels/document.xml.rels": `<Relationship Target="mailto:dana.lim@mail.test"/>`,
		"docProps/core.xml":            `<dc:creator>Dana Lim</dc:creator>`,
		"word/media/photo.png":         "not read",
		"word/styles.xml":              "not read",
		"word/theme/theme1.xml":        "not read",
	})
	contents, err := readPages(file)
	require.NoError(t, err)
	assert.Len(t, contents, 3)
	text := fileText(contents)
	assert.Contains(t, text, "012-345 6789")
	assert.Contains(t, text, "dana.lim@mail.test")
	assert.NotContains(t, text, "Dana Lim")
	_, err = readPages([]byte("%PDF-1.4"))
	assert.Error(t, err)
}
