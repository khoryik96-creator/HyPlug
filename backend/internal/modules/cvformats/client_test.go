package cvformats

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// What a CV shows a client is said from its text: the candidate's details as
// on their profile and, in a CV they sent, as read from it.
func TestShowsOf(t *testing.T) {
	dana := Candidate{FirstName: "Dana", LastName: "Lim", Email: ptr("dana.lim@mail.test"), Phone: ptr("+60 12-345 6789"), LinkedIn: ptr("https://www.linkedin.com/in/dana-lim-kl/")}
	assert.Equal(t, ClientShows{Name: true, Email: true, Phone: true, LinkedIn: true},
		showsOf(CandidateCV{Source: "original", Text: "Dana Lim\nDANA.LIM@mail.test, 012-345 6789\nlinkedin.com/in/Dana-Lim-KL"}, dana))
	assert.Equal(t, ClientShows{}, showsOf(CandidateCV{Source: "original", Text: "Finance Manager, 2019 - 2023"}, dana))

	// An address only their CV has: theirs in one they sent; in one the
	// agency formatted it may be the agency's own.
	cv := CandidateCV{Source: "linkedin", Text: "Accountant | d.lim@other.test | 013-999 8888 | linkedin.com/in/dlim", Email: "d.lim@other.test", Phone: "013-999 8888", LinkedIn: "linkedin.com/in/dlim"}
	assert.Equal(t, ClientShows{Email: true, Phone: true, LinkedIn: true}, showsOf(cv, dana))
	cv.Source = "formatted"
	assert.Equal(t, ClientShows{}, showsOf(cv, dana))
	assert.Equal(t, ClientShows{Salary: true}, showsOf(CandidateCV{Source: "formatted", Text: "Expected salary: MYR 6,500"}, dana))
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
