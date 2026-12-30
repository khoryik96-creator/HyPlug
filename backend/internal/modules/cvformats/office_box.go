package cvformats

// The About Him / Her box as the Word-like editor opens it (1.301.2).
//
// In a formatted CV that box is a group of drawings: a light purple rectangle
// with the title and the summary in text boxes on it. The editor (ONLYOFFICE
// 10) loses a text box that is in a group: after a double click in the empty
// space behind a line's last word, every click in the box lands in the text
// under it, until something is typed there. A text box on its own is never
// lost. So the editor is given a copy in which the box is one text box, of the
// same size and look, at the same place, with the title and the summary in it.
// Saving an edit saves that; a CV closed as it was stays as it is.

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"maps"
	"slices"
	"strconv"
	"strings"
)

const documentPart = "word/document.xml"

const (
	aboutPurple = "EAEAFE" // the box and its title's line
	aboutPanel  = "F4F4FE" // where the summary stands: half see-through white on that
	aboutFrame  = 95250    // EMU, 7.5 points: the purple around the summary, now the box's own line
)

// The box's parts, by the names they have in the template of every formatted
// CV (ai/cvstudio/engine/template.docx) and keep when the editor saves one.
// The two empty ones lay over it, unseen, in CVs made before 1.116.0.
const (
	aboutGroup   = "Group 28"
	aboutGround  = "Shape 6"
	aboutSummary = "Rectangle 5"
	aboutTitle   = "Rectangle 7"
)

var aboutEmpty = []string{"Rectangle 2", "Rectangle 4"}

// forEditor is a formatted CV as the Word-like editor opens it: a copy whose
// About Him / Her box takes every click. A file without that box, or whose box
// holds anything HyPlug did not put there, is given as it is.
func forEditor(docx []byte) []byte {
	files, contents, err := readSome(docx, func(name string) bool { return name == documentPart })
	if err != nil {
		return docx
	}
	part, ok := aboutBoxAlone(string(contents[documentPart]))
	if !ok {
		return docx
	}
	var out bytes.Buffer
	zw := zip.NewWriter(&out)
	for _, f := range files {
		if f.Name != documentPart {
			err = zw.Copy(f)
		} else if w, werr := zw.CreateHeader(&zip.FileHeader{Name: f.Name, Method: zip.Deflate, Modified: f.Modified}); werr == nil {
			_, err = io.WriteString(w, part)
		} else {
			err = werr
		}
		if err != nil {
			return docx
		}
	}
	if err := zw.Close(); err != nil {
		return docx
	}
	return out.Bytes()
}

// aboutBoxAlone is a document's XML with its About Him / Her box as one text
// box; false when there is none to change.
func aboutBoxAlone(part string) (string, bool) {
	if !strings.Contains(part, `name="`+aboutGroup+`"`) {
		return "", false // most uploaded CVs: nothing to look for
	}
	drawings, err := drawingsOf(part)
	if err != nil {
		return "", false
	}
	for _, d := range drawings {
		if alone, ok := aboutBoxOf(part, d); ok {
			return part[:d.start] + alone + part[d.end:], true
		}
	}
	return "", false
}

// aboutBoxOf is one drawing (with its older copy, for Word before 2010) as one
// text box, when it is the About Him / Her box as HyPlug made it.
func aboutBoxOf(part string, whole *element) (string, bool) {
	drawing := whole
	if whole.name == "mc:AlternateContent" {
		if drawing = whole.child("mc:Choice").child("w:drawing"); drawing == nil {
			return "", false
		}
	}
	anchor := drawing.child("wp:anchor")
	if anchor == nil {
		anchor = drawing.child("wp:inline")
	}
	extent, graphic := anchor.child("wp:extent"), anchor.child("a:graphic")
	group := graphic.child("a:graphicData").child("wpg:wgp")
	if extent == nil || group == nil || anchor.child("wp:docPr").attr("name") != aboutGroup {
		return "", false
	}
	shapes, ok := aboutShapes(group)
	if !ok {
		return "", false
	}
	width, err1 := strconv.Atoi(extent.attr("cx"))
	height, err2 := strconv.Atoi(extent.attr("cy"))
	if err1 != nil || err2 != nil || width <= 2*aboutFrame || height <= 2*aboutFrame {
		return "", false
	}

	title, summary := aboutTexts(part, shapes)
	var b strings.Builder
	b.WriteString(part[drawing.start:anchor.inner])
	for _, c := range anchor.children {
		switch c.name {
		case "wp:positionH", "wp:positionV":
			b.WriteString(movedIn(part, c))
		case "wp:extent":
			half := aboutFrame / 2 // the line is drawn half inside the box, half around it
			fmt.Fprintf(&b, `<wp:extent cx="%d" cy="%d"/><wp:effectExtent l="%d" t="%d" r="%d" b="%d"/>`,
				width-aboutFrame, height-aboutFrame, half, half, half, half)
		case "wp:effectExtent":
		case "a:graphic":
			b.WriteString(textBox(prefixesOf(shapes), width-aboutFrame, height-aboutFrame, title+summary))
		default:
			b.WriteString(part[c.start:c.end])
		}
	}
	b.WriteString(part[anchor.innerEnd:drawing.end])
	return b.String(), holdsTheSame(b.String(), part, group)
}

// holdsTheSame says whether the box made can be read, and has every letter and
// every picture of the one it stands for: what was written where HyPlug puts
// nothing is not given up for a box that takes every click.
func holdsTheSame(alone, part string, group *element) bool {
	made, err := drawingsOf(alone)
	if err != nil || len(made) != 1 {
		return false
	}
	letters, pictures := heldIn(alone, made[0])
	before, picturesBefore := heldIn(part, group)
	return letters == before && pictures == picturesBefore
}

// heldIn counts the letters written and the pictures put below an element.
func heldIn(part string, e *element) (letters, pictures int) {
	e.each(func(c *element) bool {
		switch c.name {
		case "w:t":
			letters += len(strings.Join(strings.Fields(part[c.inner:c.innerEnd]), ""))
		case "w:drawing", "w:pict", "w:object":
			pictures++
		}
		return true
	})
	return letters, pictures
}

func holdsNothing(part string, e *element) bool {
	letters, pictures := heldIn(part, e)
	return letters+pictures == 0
}

// aboutShapes are the box's shapes by name; false when there is one HyPlug did
// not put there, or one that a person turned or gave another look, and when
// what it stands on is gone.
func aboutShapes(group *element) (map[string]*element, bool) {
	shapes := map[string]*element{}
	ok := true
	group.each(func(e *element) bool {
		switch e.name {
		case "a:xfrm":
			ok = ok && !turned(e)
		case "wps:wsp", "pic:pic", "wpg:graphicFrame", "wpc:wpc", "w:contentPart":
			name := e.child("wps:cNvPr").attr("name")
			if e.name == "pic:pic" {
				name = e.child("pic:nvPicPr").child("pic:cNvPr").attr("name")
			}
			ok = ok && shapes[name] == nil && hasAboutLook(name, e)
			shapes[name] = e
			return false
		}
		return true
	})
	return shapes, ok && shapes[aboutGround] != nil && (shapes[aboutTitle] != nil || shapes[aboutSummary] != nil)
}

// hasAboutLook says whether a shape of the box looks as the template has it:
// an upright rectangle, plain, without a line, its text from the top.
func hasAboutLook(name string, shape *element) bool {
	if shape.name == "pic:pic" { // a faded picture under it, before 1.227.0: plain since
		return name == aboutGround && !turned(shape.child("pic:spPr").child("a:xfrm"))
	}
	look, text := shape.child("wps:spPr"), shape.child("wps:bodyPr")
	if look == nil || !slices.Contains([]string{"", "horz"}, text.attr("vert")) {
		return false
	}
	if read := name == aboutTitle || name == aboutSummary; read && !slices.Contains([]string{"", "t"}, text.attr("anchor")) {
		return false
	}
	for _, c := range look.children {
		known := false
		switch c.name {
		case "a:xfrm":
			known = !turned(c)
		case "a:prstGeom":
			known = c.attr("prst") == "rect"
		case "a:solidFill", "a:noFill":
			known = true // which one: below
		case "a:ln":
			known = c.child("a:noFill") != nil || len(c.children) == 0
		}
		if !known { // another form or fill, a shadow
			return false
		}
	}
	fill := look.child("a:solidFill")
	switch name {
	case aboutGround:
		return strings.EqualFold(fill.child("a:srgbClr").attr("val"), aboutPurple)
	case aboutSummary:
		return fill.child("a:schemeClr").attr("val") == "lt1"
	default:
		return fill == nil && (name == aboutTitle || slices.Contains(aboutEmpty, name))
	}
}

func turned(xfrm *element) bool {
	for _, how := range []string{"rot", "flipH", "flipV"} {
		if value := xfrm.attr(how); value != "" && value != "0" && value != "false" {
			return true
		}
	}
	return false
}

// aboutTexts is what is written in the box: the title as lines of its purple,
// and the summary as it was written, every paragraph with its own format.
func aboutTexts(part string, shapes map[string]*element) (title, summary string) {
	first := ""
	if content := textIn(shapes[aboutTitle]); content != nil {
		for _, p := range content.children {
			if p.name != "w:p" {
				continue
			}
			line := titleLine(part, p)
			if first == "" {
				first = line
			}
			if !holdsNothing(part, p) {
				title += line
			}
		}
	}
	if title == "" {
		title = first // its words were taken out: room to write others
	}
	if content := textIn(shapes[aboutSummary]); content != nil {
		summary = part[content.inner:content.innerEnd]
	}
	for _, name := range aboutEmpty { // someone may have typed in one of those
		if content := textIn(shapes[name]); content != nil && !holdsNothing(part, content) {
			summary += part[content.inner:content.innerEnd]
		}
	}
	if summary == "" {
		summary = `<w:p/>`
	}
	return title, summary
}

// textIn is the text in a shape of the box, or nil.
func textIn(shape *element) *element { return shape.child("wps:txbx").child("w:txbxContent") }

// movedIn is where the box stands (wp:positionH, wp:positionV), as far in as
// half its line is wide, so that the line's outer edge is where the box's was.
func movedIn(part string, position *element) string {
	offset := position.child("wp:posOffset")
	if offset == nil {
		return part[position.start:position.end]
	}
	at, err := strconv.Atoi(strings.TrimSpace(part[offset.inner:offset.innerEnd]))
	if err != nil {
		return part[position.start:position.end]
	}
	return part[position.start:offset.inner] + strconv.Itoa(at+aboutFrame/2) + part[offset.innerEnd:position.end]
}

// prefixesOf are those the texts of the box may use, declared on the shapes
// and groups that are left out.
func prefixesOf(shapes map[string]*element) string {
	prefixes := map[string]string{}
	for _, name := range append([]string{aboutSummary, aboutTitle}, aboutEmpty...) {
		textIn(shapes[name]).declares(prefixes)
	}
	var declared strings.Builder
	for _, prefix := range slices.Sorted(maps.Keys(prefixes)) {
		fmt.Fprintf(&declared, ` xmlns:%s="%s"`, prefix, escape(prefixes[prefix]))
	}
	return declared.String()
}

// textBox is the box itself. It keeps its size, as it did: what is too long
// for it is cut at its foot, rather than the rest of the CV moved down.
func textBox(prefixes string, width, height int, text string) string {
	return fmt.Sprintf(`<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">`+
		`<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">`+
		`<wps:wsp%s><wps:cNvSpPr txBox="1"/><wps:spPr>`+
		`<a:xfrm><a:off x="0" y="0"/><a:ext cx="%d" cy="%d"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`+
		`<a:solidFill><a:srgbClr val="%s"/></a:solidFill>`+
		`<a:ln w="%d"><a:solidFill><a:srgbClr val="%s"/></a:solidFill><a:miter lim="800000"/></a:ln></wps:spPr>`+
		`<wps:txbx><w:txbxContent>%s</w:txbxContent></wps:txbx>`+
		`<wps:bodyPr rot="0" vert="horz" wrap="square" lIns="91425" tIns="0" rIns="91425" bIns="45700" anchor="t" anchorCtr="0">`+
		`<a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic>`,
		prefixes, width, height, aboutPanel, aboutFrame, aboutPurple, text)
}

// titleLine is a paragraph of the title as a line of the box's purple, as wide
// as the box: its words with their own look, its place in the box anew.
func titleLine(part string, p *element) string {
	var b strings.Builder
	b.WriteString(`<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="8" w:color="` + aboutPurple + `"/></w:pBdr>` +
		`<w:shd w:val="clear" w:color="auto" w:fill="` + aboutPurple + `"/><w:spacing w:before="0" w:after="80"/>` +
		`<w:ind w:left="-144" w:right="-144"/></w:pPr>`)
	for _, c := range p.children {
		if c.name != "w:pPr" {
			b.WriteString(part[c.start:c.end])
		}
	}
	b.WriteString(`</w:p>`)
	return b.String()
}
