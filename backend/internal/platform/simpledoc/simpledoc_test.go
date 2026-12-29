package simpledoc

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFromText(t *testing.T) {
	got := FromText("About us\nWe hire.\n\n- One\n• Two\n* Three\nAfter")
	assert.Equal(t, Doc{{Kind: Paragraph, Text: "About us\nWe hire."}, {Kind: Bullet, Text: "One"}, {Kind: Bullet, Text: "Two"}, {Kind: Bullet, Text: "Three"}, {Kind: Paragraph, Text: "After"}}, got)
}

func TestDocxAndPDF(t *testing.T) {
	doc := Doc{{Kind: Title, Text: "Pengurus Kewangan & <Finance>"}, {Kind: Muted, Text: "KL · RM 8,000"}, {Kind: Paragraph, Text: "Line one\nline two"}, {Kind: Bullet, Text: "Close the books – monthly"}}
	data, err := doc.Docx()
	require.NoError(t, err)
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	require.NoError(t, err)
	var body string
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			r, err := f.Open()
			require.NoError(t, err)
			b, _ := io.ReadAll(r)
			body = string(b)
		}
	}
	assert.Contains(t, body, "Pengurus Kewangan &amp; &lt;Finance&gt;", "text is escaped")
	assert.Contains(t, body, "<w:br/>")

	pdf, err := doc.PDF()
	require.NoError(t, err)
	assert.True(t, bytes.HasPrefix(pdf, []byte("%PDF-")))
}

func TestTables(t *testing.T) {
	doc := Doc{
		{Kind: Heading, Text: "Benefits"},
		{Kind: HeaderRow, Cells: []string{"Item", "Value", "Remarks"}},
		{Kind: Row, Cells: []string{"Annual leave", "18 days", "21 after 3 years\nPro-rated"}},
		{Kind: Row, Cells: []string{"Medical & insurance", "RM 5,000 a year", ""}},
		{Kind: Paragraph, Text: "Between tables"},
		{Kind: HeaderRow, Cells: []string{"Item", "Applies"}},
	}
	data, err := doc.Docx()
	require.NoError(t, err)
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	require.NoError(t, err)
	var body string
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			r, err := f.Open()
			require.NoError(t, err)
			b, _ := io.ReadAll(r)
			body = string(b)
		}
	}
	assert.Equal(t, 2, strings.Count(body, "<w:tbl>"), "rows next to each other make one table")
	assert.Equal(t, 4, strings.Count(body, "<w:tr>"))
	assert.Equal(t, 5, strings.Count(body, `<w:gridCol `), "three columns, then two")
	assert.Contains(t, body, "Medical &amp; insurance")
	assert.Contains(t, body, `w:fill="F3F4F6"`, "the header row is shaded")

	// Many rows run onto more pages.
	long := Doc{{Kind: HeaderRow, Cells: []string{"Item", "Value"}}}
	for range 80 {
		long = append(long, Block{Kind: Row, Cells: []string{"Item", "A value that wraps onto a second line in its narrow column, to be sure"}})
	}
	pdf, err := long.PDF()
	require.NoError(t, err)
	assert.True(t, bytes.HasPrefix(pdf, []byte("%PDF-")))
	assert.Greater(t, bytes.Count(pdf, []byte("/Type /Page\n")), 1, "more than one page")
}

func TestSectionsLabelsAndQuotes(t *testing.T) {
	doc := Doc{{Kind: Section, Text: "Soft skills"}, {Kind: Label, Text: "Say it like"}, {Kind: Quote, Text: "My first call would be to [finance lead]."},
		{Kind: HeaderRow, Cells: []string{"A", "B"}}, {Kind: Row, Cells: []string{"1", "2"}}}
	data, err := doc.Docx()
	require.NoError(t, err)
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	require.NoError(t, err)
	var body string
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			r, err := f.Open()
			require.NoError(t, err)
			b, _ := io.ReadAll(r)
			body = string(b)
		}
	}
	assert.Contains(t, body, `<w:caps/>`, "a label is small capitals")
	assert.Contains(t, body, `w:fill="EDE7FC"`, "a quote is on a shaded band")
	assert.Contains(t, body, "[finance lead]")
	pdf, err := doc.PDF()
	require.NoError(t, err)
	assert.True(t, bytes.HasPrefix(pdf, []byte("%PDF-")))
}

// drawn is what a PDF of ours writes on its pages: each piece of text and how
// far above the foot of its page it stands (in points).
func drawn(t *testing.T, pdf []byte) (texts []string, above []float64) {
	t.Helper()
	text := regexp.MustCompile(`BT [\d.]+ (-?[\d.]+) Td \((.*?)\)\s?Tj`)
	for _, part := range bytes.Split(pdf, []byte("stream\n"))[1:] {
		r, err := zlib.NewReader(bytes.NewReader(part))
		if err != nil {
			continue // the "endstream" of the one before, or no page
		}
		page, _ := io.ReadAll(r)
		for _, m := range text.FindAllSubmatch(page, -1) {
			y, err := strconv.ParseFloat(string(m[1]), 64)
			require.NoError(t, err)
			texts, above = append(texts, string(m[2])), append(above, y)
		}
	}
	return texts, above
}

// A row taller than the page went over its foot: the end of a long list of
// benefits was not in the PDF (1.297.0).
func TestATallRowGoesOnOverThePages(t *testing.T) {
	var lines []string
	for i := range 130 {
		lines = append(lines, fmt.Sprintf("Benefit %d: %d days", i+1, i+1))
	}
	doc := Doc{
		{Kind: Title, Text: "Contoh Berhad: benefits"},
		{Kind: HeaderRow, Cells: []string{"Item", "Value", "Remarks"}},
		{Kind: Row, Cells: []string{"Annual leave", "18 days", ""}},
		{Kind: Row, Cells: []string{"Miscellaneous leave", strings.Join(lines, "\n"), "One remark"}},
		{Kind: Row, Cells: []string{"Work mode", "Hybrid", ""}},
	}
	pdf, err := doc.PDF()
	require.NoError(t, err)
	texts, above := drawn(t, pdf)
	for _, l := range lines {
		assert.Contains(t, texts, l)
	}
	assert.Equal(t, 1, strings.Count(strings.Join(texts, "\n"), "One remark"))
	assert.Equal(t, "Hybrid", texts[len(texts)-1], "the next row stands under it")
	margin := 20 / 25.4 * 72 // the page's margin, in points
	for i, y := range above {
		assert.GreaterOrEqual(t, y, margin, "%q is on the page", texts[i])
		assert.LessOrEqual(t, y, 842-margin, "%q is on the page", texts[i])
	}
	assert.Regexp(t, `/Count 3\b`, string(pdf), "begun under the row before it, not on a page of its own")
}

// A letter that is not in ASCII in a table stopped the PDF: the "—" of a
// grade without a benefit, an accent, a curly quote.
func TestATableOfAnyLettersIsAPDF(t *testing.T) {
	doc := Doc{
		{Kind: HeaderRow, Cells: []string{"Item", "Entitlement – per grade"}},
		{Kind: Row, Cells: []string{"Café allowance", "Manager: 18 days\nExecutive: —"}},
		{Kind: Row, Cells: []string{"Notes", strings.Repeat("the client’s own “rules” • ", 12)}},
		{Kind: Row, Cells: []string{"福利", "Yes"}},
	}
	pdf, err := doc.PDF()
	require.NoError(t, err)
	texts, _ := drawn(t, pdf)
	for _, want := range []string{"Entitlement \x96 per grade", "Caf\xe9 allowance", "Manager: 18 days", "Executive: \x97", "Yes"} { // in the font's code page
		assert.Contains(t, texts, want)
	}
	assert.Equal(t, 12, strings.Count(strings.Join(texts, " "), "client\x92s own"), "a long one goes on over the lines")
}
