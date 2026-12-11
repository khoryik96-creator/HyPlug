package documents

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
)

func zipWith(t *testing.T, name string) []byte {
	t.Helper()
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	_, err := z.Create(name)
	assert.NoError(t, err)
	assert.NoError(t, z.Close())
	return buf.Bytes()
}

func TestDetectContentType(t *testing.T) {
	got, ok := DetectContentType("cv.pdf", []byte("%PDF-1.7 ..."))
	assert.True(t, ok)
	assert.Equal(t, ContentTypePDF, got)

	got, ok = DetectContentType("cv.docx", zipWith(t, "word/document.xml"))
	assert.True(t, ok)
	assert.Equal(t, ContentTypeDOCX, got)

	got, ok = DetectContentType("cv.doc", []byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1, 0, 0})
	assert.True(t, ok)
	assert.Equal(t, ContentTypeDOC, got)

	for name, data := range map[string][]byte{
		"plain text without a .txt name": []byte("hello"),
		"a zip that is no CV":            zipWith(t, "photo.jpg"),
		"empty":                          nil,
		"a cut-off OLE header":           {0xD0, 0xCF, 0x11, 0xE0},
	} {
		_, ok := DetectContentType(name, data)
		assert.False(t, ok, name)
	}
}

func TestCleanFileName(t *testing.T) {
	assert.Equal(t, "cv.pdf", CleanFileName(`C:\Users\me\cv.pdf`))
	assert.Equal(t, "cv.pdf", CleanFileName("../../etc/cv.pdf"))
	assert.Equal(t, "my cv.pdf", CleanFileName("my\x00 cv.pdf\n"))
	assert.Equal(t, "upload", CleanFileName(".."))
	assert.Len(t, []rune(CleanFileName(strings.Repeat("é", 300))), 255)
}

func TestCleanExtractedTextRemovesNUL(t *testing.T) {
	assert.Equal(t, "ab", CleanExtractedText("a\x00b"))
}

func TestValuesMustBeReadableFromTheirQuote(t *testing.T) {
	for _, c := range []struct {
		kind, value, quote string
		ok                 bool
	}{
		{FieldText, "Siti Aisyah", "SITI AISYAH", true},
		{FieldText, "Siti Binti Ahmad", "SITI BINT] AHMAD", true}, // OCR's "]" for a final I
		{FieldText, "Excel", "Excel (Advanced)", true},
		{FieldText, "+60 12-345 6789", "+60 12-345 6789", true},
		{FieldText, "Python", "SAP", false},
		{FieldText, "", "SAP", false},
		{FieldURL, "https://www.linkedin.com/in/siti", "linkedin.com/in/siti", true},
		{FieldURL, "https://evil.example/siti", "linkedin.com/in/siti", false},
		{FieldCountry, "MY", "Nationality: Malaysian", true},
		{FieldCountry, "Malaysia", "Nationality: Malaysian", false},
		{FieldNoticePeriod, "1 month", "Notice period: one month", true},
		{FieldNoticePeriod, "forever", "Notice period: forever", false},
		// A name may reorder the quote's words (written surname first), never add one.
		{FieldName, "Siew Yee Koh", "Koh, Siew Yee", true},
		{FieldName, "Siew Yee Koh", "Dr. KOH, SIEW YEE", true},
		{FieldName, "Siti Aisyah", "SITI AISYAH", true},
		{FieldName, "Siew Yee Koh Koh", "Koh, Siew Yee", false},
		{FieldName, "Siew Yee Tan", "Koh, Siew Yee", false},
		{FieldText, "Siew Yee Koh", "Koh, Siew Yee", false}, // other text keeps its order
	} {
		assert.Equal(t, c.ok, ValueFromQuote(c.kind, c.value, c.quote), "%s %q from %q", c.kind, c.value, c.quote)
	}
}

// The reader turns "Koh, Siew Yee" (surname first) into "Siew Yee Koh": the
// name is kept, not dropped as unreadable from its quote.
func TestANameWrittenSurnameFirstIsKept(t *testing.T) {
	text := "Koh, Siew Yee\nsiewyee@example.com\n"
	got := groundProfile(text, "", api.ParsedProfile{FullName: nullable.NewNullableWithValue(api.SourcedText{Value: "Siew Yee Koh", Quote: "Koh, Siew Yee"})})
	assert.Equal(t, 0, got.Dropped)
	assert.Equal(t, "Siew Yee Koh", got.FullName.MustGet().Value)
}

func TestLengthLimitsCountCharactersNotBytes(t *testing.T) {
	name := strings.Repeat("陈", 200) // 200 characters, 600 bytes: within the 300-character limit
	got := groundProfile(name, "", api.ParsedProfile{FullName: nullable.NewNullableWithValue(api.SourcedText{Value: name, Quote: name})})
	assert.Equal(t, 0, got.Dropped)
	assert.Equal(t, name, got.FullName.MustGet().Value)
}

// A CV whose jobs have no titles takes the current one's from its file name
// (1.172.0): kept when quoted from the file name, for one job only, whichever
// the reader gave it to (a CV listing its jobs oldest first: its last);
// nothing else may be quoted from it.
func TestOneJobsTitleMayComeFromTheFileName(t *testing.T) {
	text := "Duration: 23 Feb 2016 - Till to date\nOrganization: Contoh Tech Pvt Ltd\n"
	job := func(title string) api.ParsedJob {
		j := api.ParsedJob{Company: nullable.NewNullableWithValue(api.SourcedText{Value: "Contoh Tech Pvt Ltd", Quote: "Contoh Tech Pvt Ltd"})}
		if title != "" {
			j.Title = nullable.NewNullableWithValue(api.SourcedText{Value: title, Quote: title})
		}
		return j
	}
	file := "Resume-Arjun_Example_(Sybase_DB_Architect).pdf"
	got := groundProfile(text, file, api.ParsedProfile{
		FullName:   nullable.NewNullableWithValue(api.SourcedText{Value: "Arjun Example", Quote: "Arjun Example"}),
		Experience: []api.ParsedJob{job(""), job("Sybase DB Architect"), job("Sybase DB Architect")},
	})
	require.Len(t, got.Experience, 3)
	assert.False(t, isSet(got.Experience[0].Title))
	assert.Equal(t, "Sybase DB Architect", got.Experience[1].Title.MustGet().Value, "the job the reader gave it to, not only the first")
	assert.False(t, isSet(got.Experience[2].Title), "one job's title only")
	assert.False(t, isSet(got.FullName), "nor anything but a job's title")
	assert.Equal(t, 2, got.Dropped)
	assert.Equal(t, "Resume Arjun Example Sybase DB Architect", FileNameWords(file))
}
