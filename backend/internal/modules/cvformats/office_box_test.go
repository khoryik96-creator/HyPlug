package cvformats

// The About Him / Her box as the Word-like editor opens it (office_box.go):
// as HyPlug makes it (testdata/about_box.xml, which
// ai/tests/test_cvstudio_summary_box.py holds to what the generator writes), as
// the editor saves it (about_box_saved.xml), and as it was before 1.116.0 (the
// template's own: a picture under it, two empty boxes over it).

import (
	"encoding/xml"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

const (
	beforeTheBox = `<w:document xmlns:w="w:main" xmlns:mc="mc:2006" xmlns:wp="wp:2006" xmlns:wps="wps:2010" xmlns:wpg="wpg:2010"` +
		` xmlns:wp14="wp:2010" xmlns:w14="w:2010" xmlns:r="r:2006" xmlns:v="v:vml" xmlns:o="o:office" xmlns:w10="w:10">` +
		`<w:body><w:p><w:r><w:t>Dana Lim</w:t></w:r></w:p><w:p><w:r>`
	afterTheBox = `</w:r></w:p><w:p><w:r><w:t xml:space="preserve">Head of  Operations</w:t></w:r></w:p></w:body></w:document>`
)

func aboutBox(t *testing.T, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", name))
	require.NoError(t, err)
	return strings.TrimSpace(string(data))
}

// theTemplatesBox is the box in the template of every formatted CV.
func theTemplatesBox(t *testing.T) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "ai", "cvstudio", "engine", "template.docx"))
	require.NoError(t, err)
	body := part(t, data, documentPart)
	drawings, err := drawingsOf(body)
	require.NoError(t, err)
	for _, d := range drawings {
		if box := body[d.start:d.end]; strings.Contains(box, `name="`+aboutGroup+`"`) {
			return box
		}
	}
	t.Fatal("the template has no " + aboutGroup)
	return ""
}

// asOpened is what the editor gets for a CV with this box: the box, after a
// look at the rest of the file.
func asOpened(t *testing.T, box string) string {
	t.Helper()
	cv := docxParts(t, map[string]string{documentPart: beforeTheBox + box + afterTheBox, "word/styles.xml": "<w:styles/>"})
	given := forEditor(cv)
	assert.Equal(t, "<w:styles/>", part(t, given, "word/styles.xml"), "the rest of the file as it was")
	body := part(t, given, documentPart)
	require.True(t, strings.HasPrefix(body, beforeTheBox) && strings.HasSuffix(body, afterTheBox), "the rest of the CV as it was")
	everyPrefixIsKnown(t, body)
	if body == beforeTheBox+box+afterTheBox {
		assert.Equal(t, cv, given, "nothing to change: the very same file")
	} else {
		assert.Equal(t, given, forEditor(given), "opened again: nothing more to change")
	}
	return strings.TrimSuffix(strings.TrimPrefix(body, beforeTheBox), afterTheBox)
}

// everyPrefixIsKnown: the editor refuses a file whose elements it cannot name.
func everyPrefixIsKnown(t *testing.T, body string) {
	t.Helper()
	dec := xml.NewDecoder(strings.NewReader(body))
	for {
		token, err := dec.Token()
		if errors.Is(err, io.EOF) {
			return
		}
		require.NoError(t, err)
		if e, ok := token.(xml.StartElement); ok { // the names of the namespaces here all hold a colon
			require.Contains(t, e.Name.Space, ":", "<%s:%s>: its prefix is not declared", e.Name.Space, e.Name.Local)
		}
	}
}

// written are the lines of a box that say anything.
func linesIn(box string) []string {
	var said []string
	for _, line := range lines(box) {
		if line = strings.TrimSpace(line); line != "" {
			said = append(said, line)
		}
	}
	return said
}

var danasLines = []string{
	"ABOUT HIM / HER",
	"Operations leader with more than 15 years in trading, warehousing and transport, most recently as Head of Operations at Northwind Trading Sdn Bhd.",
	"Led a team of 140 across four warehouses and two transport hubs, reporting to the Managing Director and working daily with sales, finance and customer service.",
	"Opened a new 12,000 square metre warehouse two months ahead of plan, from choosing the site to hiring and training its first forty people.",
}

func TestTheEditorOpensTheAboutBoxAsOneTextBox(t *testing.T) {
	for name, box := range map[string]string{
		"as HyPlug makes it":          aboutBox(t, "about_box.xml"),
		"as the editor saves it":      aboutBox(t, "about_box_saved.xml"),
		"as it was before 1.116.0":    theTemplatesBox(t),
		"without a copy for old Word": strings.TrimSuffix(strings.SplitAfter(aboutBox(t, "about_box.xml"), `<mc:Choice Requires="wpg">`)[1], ""),
	} {
		t.Run(name, func(t *testing.T) {
			if name == "without a copy for old Word" {
				box = box[:strings.Index(box, "</mc:Choice>")]
			}
			got := asOpened(t, box)
			require.NotEqual(t, box, got)
			assert.Equal(t, 1, strings.Count(got, "<wps:wsp"), "one text box")
			assert.Equal(t, 1, strings.Count(got, "<w:drawing>"))
			for _, left := range []string{"wpg:", "pic:", "<w:pict", "mc:Fallback"} {
				assert.NotContains(t, got, left, "no group: the editor loses a text box in one")
			}
			if strings.Contains(name, "1.116.0") {
				assert.Equal(t, []string{"ABOUT HIM / HER", "*Summary*"}, linesIn(got))
				return
			}
			assert.Equal(t, danasLines, linesIn(got), "its title and its points, each once")
			assert.Equal(t, strings.Count(box[:strings.Index(box+"<mc:Fallback", "<mc:Fallback")], "<w:numPr>"), strings.Count(got, "<w:numPr>"), "still points")
			assert.Contains(t, got, `<w:b/>`, "in bold what was")
		})
	}
}

func TestTheAboutBoxStaysWhereItWasAndAsLarge(t *testing.T) {
	for _, name := range []string{"about_box.xml", "about_box_saved.xml"} {
		got := asOpened(t, aboutBox(t, name))
		// Its line, 95250 wide, is drawn half outside the box: its outer edge is where the box's was.
		assert.Contains(t, got, `<wp:extent cx="5635625" cy="2994025"/>`, name)
		assert.Contains(t, got, `<a:ext cx="5635625" cy="2994025"/>`, name)
		assert.Contains(t, got, `<wp:effectExtent l="47625" t="47625" r="47625" b="47625"/>`, name)
		assert.Equal(t, 1, strings.Count(got, "<wp:effectExtent"), name)
		assert.Contains(t, got, `<wp:positionH relativeFrom="margin"><wp:posOffset>-22225</wp:posOffset></wp:positionH>`, name)
		assert.Contains(t, got, `<wp:positionV relativeFrom="paragraph"><wp:posOffset>2266315</wp:posOffset></wp:positionV>`, name)
		assert.Contains(t, got, `<wp:wrapTopAndBottom`, name, "the CV goes on under it")
		assert.Contains(t, got, `<a:noAutofit/>`, "it keeps its size: nothing under it moves")
	}
	centred := strings.Replace(aboutBox(t, "about_box.xml"), `<wp:posOffset>-69850</wp:posOffset>`, `<wp:align>center</wp:align>`, 1)
	assert.Contains(t, asOpened(t, centred), `<wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>`)
}

func TestWhatSomeoneWroteInTheAboutBoxIsKept(t *testing.T) {
	made := aboutBox(t, "about_box.xml")
	change := func(old, new string) string {
		require.Contains(t, made, old)
		return strings.Replace(made, old, new, 1)
	}
	assert.Equal(t, append([]string{"PROFILE & MORE"}, danasLines[1:]...),
		linesIn(asOpened(t, change("ABOUT HIM / HER", "PROFILE &amp; MORE"))), "another title")

	untitled := asOpened(t, change("ABOUT HIM / HER", ""))
	assert.Equal(t, danasLines[1:], linesIn(untitled))
	assert.Equal(t, 1, strings.Count(untitled, `<w:shd w:val="clear" w:color="auto" w:fill="EAEAFE"/>`), "its line stays, to write another title in")

	start := strings.Index(made, "<w:txbxContent>") + len("<w:txbxContent>")
	points := made[start : start+strings.Index(made[start:], "</w:txbxContent>")]
	empty := asOpened(t, change(points, ""))
	assert.Equal(t, danasLines[:1], linesIn(empty))
	assert.Contains(t, empty, `<w:p/></w:txbxContent>`, "a line to write a summary in")

	// Words in an element of Word's own, its prefix declared on a drawing that goes.
	marked := asOpened(t, strings.NewReplacer(`<wpg:wgp>`, `<wpg:wgp xmlns:w15="w15:2012">`,
		"ABOUT HIM / HER", "ABOUT HIM / HER</w:t><w15:note/><w:t>").Replace(made))
	assert.Contains(t, marked, ` xmlns:w15="w15:2012"`)
	assert.Contains(t, marked, `<w15:note/>`)

	// The two boxes over it, unseen in older CVs: a click could land in one.
	older := theTemplatesBox(t)
	unseen := older[strings.Index(older, `name="Rectangle 2"`):]
	unseen = unseen[strings.Index(unseen, "<w:txbxContent>"):strings.Index(unseen, "</w:txbxContent>")]
	typed := strings.Replace(older, unseen, `<w:txbxContent><w:p><w:r><w:t>Speaks Tamil</w:t></w:r></w:p>`, 1)
	assert.Equal(t, []string{"ABOUT HIM / HER", "*Summary*", "Speaks Tamil"}, linesIn(asOpened(t, typed)))
}

func TestAnAboutBoxHyPlugDoesNotKnowIsOpenedAsItIs(t *testing.T) {
	made := aboutBox(t, "about_box.xml")
	ground := `<wps:cNvPr id="6" name="Shape 6"/>`
	shape := func(name, holds string) string {
		return `<wps:wsp><wps:cNvPr id="9" name="` + name + `"/><wps:cNvSpPr/><wps:spPr><a:prstGeom prst="ellipse"/></wps:spPr>` + holds + `<wps:bodyPr/></wps:wsp>`
	}
	words := `<wps:txbx><w:txbxContent><w:p><w:r><w:t>Speaks Tamil</w:t></w:r></w:p></w:txbxContent></wps:txbx>`
	for why, c := range map[string][2]string{
		"another group":           {`name="Group 28"`, `name="Group 29"`},
		"a shape someone added":   {`<wpg:grpSp><wpg:cNvPr id="3"`, shape("Oval 9", "") + `<wpg:grpSp><wpg:cNvPr id="3"`},
		"a second purple one":     {theShape(made, "Shape 6"), theShape(made, "Shape 6") + theShape(made, "Shape 6")},
		"a picture someone added": {`<wpg:grpSp><wpg:cNvPr id="3"`, `<pic:pic xmlns:pic="pic:2006"><pic:nvPicPr><pic:cNvPr id="9" name="Logo"/></pic:nvPicPr></pic:pic><wpg:grpSp><wpg:cNvPr id="3"`},
		"another colour under it": {`<a:srgbClr val="EAEAFE"/>`, `<a:srgbClr val="FFE4C4"/>`},
		"another colour in it":    {`<a:schemeClr val="lt1">`, `<a:schemeClr val="accent1">`},
		"a line round it":         {`<a:ln><a:noFill/></a:ln>`, `<a:ln w="12700"><a:solidFill><a:srgbClr val="000000"/></a:solidFill></a:ln>`},
		"a shaded ground":         {`<a:solidFill><a:srgbClr val="EAEAFE"/></a:solidFill>`, `<a:gradFill><a:gsLst/></a:gradFill>`},
		"a shadow":                {`<a:solidFill><a:srgbClr val="EAEAFE"/></a:solidFill>`, `<a:solidFill><a:srgbClr val="EAEAFE"/></a:solidFill><a:effectLst><a:outerShdw/></a:effectLst>`},
		"another form":            {`<a:prstGeom prst="rect">`, `<a:prstGeom prst="roundRect">`},
		"its text from the side":  {`<wps:bodyPr spcFirstLastPara="1"`, `<wps:bodyPr vert="vert270" spcFirstLastPara="1"`},
		"its text at the foot":    {`bIns="45700" anchor="t"`, `bIns="45700" anchor="b"`},
		"turned with all in it":   {`<a:xfrm><a:off x="2482150"`, `<a:xfrm flipV="1"><a:off x="2482150"`},
		"turned":                  {`<a:xfrm><a:off x="97832"`, `<a:xfrm rot="5400000"><a:off x="97832"`},
		"words under the summary": {ground, ground + words},
		"nothing under it":        {theShape(made, "Shape 6"), ""},
		"no size":                 {`<wp:extent cx="5730875" cy="3089275"/>`, `<wp:extent cx="5730875"/>`},
		"next to no size":         {`<wp:extent cx="5730875" cy="3089275"/>`, `<wp:extent cx="5730875" cy="95250"/>`},
	} {
		require.Contains(t, made, c[0], why)
		box := strings.Replace(made, c[0], c[1], 1)
		assert.Equal(t, box, asOpened(t, box), why)
	}
	within := strings.NewReplacer(`name="Group 28"`, `name="Group 29"`, `name="Group 1"`, `name="Group 28"`).Replace(made)
	assert.Equal(t, within, asOpened(t, within), "its name on a group within another")
}

// theShape is one of the box's shapes, by its name.
func theShape(box, name string) string {
	named := strings.Index(box, `name="`+name+`"`)
	start := strings.LastIndex(box[:named], "<wps:wsp>")
	return box[start : named+strings.Index(box[named:], "</wps:wsp>")+len("</wps:wsp>")]
}

func TestAFileWithoutTheAboutBoxIsOpenedAsItIs(t *testing.T) {
	made := aboutBox(t, "about_box.xml")
	for why, file := range map[string][]byte{
		"no Word file":          []byte("%PDF-1.4"),
		"an uploaded CV":        docx(t, `<w:p><w:r><w:t>Dana Lim</w:t></w:r></w:p>`),
		"no document in it":     docxParts(t, map[string]string{"word/styles.xml": "<w:styles/>"}),
		"cut off in the middle": docx(t, made[:len(made)/2]),
		"closed out of order":   docx(t, strings.Replace(made, "</wpg:grpSp></wpg:grpSp></wpg:wgp>", "</wpg:grpSp></wpg:wgp></wpg:grpSp>", 1)),
	} {
		assert.Equal(t, file, forEditor(file), why)
	}
}
