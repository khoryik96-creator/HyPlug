// Package fileprops is about what an uploaded file holds besides the text
// read from it when it came in: Beyond gives it (a PDF's link addresses, form
// fields and comments, a "write to me" link in any of them), so a CV is
// never said to be clean when only its pages are; Clear takes out the file's
// own properties, its title and author, which a viewer shows above the pages
// (a CV with the name taken off the page often still has the title "Dana Lim
// CV"). Both only look at the file's structure, in memory: no page is drawn
// or read again, so they are quick enough for a request.
//
// Word (.docx) files' own text is cvformats' to read.
package fileprops

import (
	"archive/zip"
	"bytes"
	"html"
	"io"
	"regexp"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// maxPart is the most one part of a file may unpack to.
const maxPart = 32 << 20

// Beyond returns what a file of a type shows, or holds a click away, that is
// not in the text read from it; whole is false when part of the file could
// not be looked into, or was left out of its text: a locked PDF, an old Word
// file (its page footers and text boxes).
func Beyond(contentType string, data []byte) (text string, whole bool) {
	switch contentType {
	case filekind.PDF:
		return pdfStrings(data)
	case filekind.ODT:
		var b strings.Builder
		whole = eachPart(data, func(name string, part []byte) {
			if name == "content.xml" || name == "styles.xml" {
				addresses(&b, hrefRe, part)
			}
		})
		return b.String(), whole
	case filekind.RTF:
		var b strings.Builder
		addresses(&b, rtfLinkRe, data)
		return b.String(), !bytes.Contains(data, []byte(`\shptxt`)) // a text box is not in its text
	case filekind.DOC:
		return "", false
	}
	return "", true
}

var (
	hrefRe    = regexp.MustCompile(`\bxlink:href="([^"]*)"`)
	rtfLinkRe = regexp.MustCompile(`HYPERLINK\s+"([^"]*)"`)
)

func addresses(b *strings.Builder, re *regexp.Regexp, data []byte) {
	for _, m := range re.FindAllSubmatch(data, -1) {
		b.WriteString(html.UnescapeString(string(m[1])) + "\n")
	}
}

// eachPart hands over the XML parts of a zipped document; false when one
// could not be read.
func eachPart(data []byte, visit func(name string, part []byte)) bool {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return false
	}
	whole := true
	for _, f := range zr.File {
		if !strings.HasSuffix(f.Name, ".xml") {
			continue
		}
		part, ok := unzip(f)
		if !ok {
			whole = false
			continue
		}
		visit(f.Name, part)
	}
	return whole
}

func unzip(f *zip.File) ([]byte, bool) {
	rc, err := f.Open()
	if err != nil {
		return nil, false
	}
	defer func() { _ = rc.Close() }()
	part, err := io.ReadAll(io.LimitReader(rc, maxPart+1))
	return part, err == nil && len(part) <= maxPart
}

// Clear returns the file without its properties (title, author, company...),
// its pages untouched. ok is false when they could not be taken out, or not
// all: an old Word file, a PDF that packs them in a way not known here.
func Clear(contentType string, data []byte) (out []byte, ok bool) {
	switch contentType {
	case filekind.PDF:
		return clearPDF(data)
	case filekind.DOCX, filekind.ODT:
		return clearZipped(data)
	case filekind.RTF:
		return clearRTF(data), true
	case filekind.DOC:
		return data, false
	}
	return data, true
}

const xmlHead = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n"

// emptyProps are a Word and an OpenDocument file's properties with nothing in them.
var emptyProps = map[string]string{
	"docProps/core.xml":   xmlHead + `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"/>`,
	"docProps/app.xml":    xmlHead + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>`,
	"docProps/custom.xml": xmlHead + `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"/>`,
	"meta.xml":            xmlHead + `<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"/>`,
}

// changedBy is who made a tracked change or a comment in a Word file.
var changedBy = regexp.MustCompile(`(\sw:(?:author|initials)=")[^"]*"`)

func clearZipped(data []byte) ([]byte, bool) {
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return data, false
	}
	var out bytes.Buffer
	zw := zip.NewWriter(&out)
	for _, f := range zr.File {
		part, swap := []byte(emptyProps[f.Name]), emptyProps[f.Name] != ""
		if !swap && strings.HasPrefix(f.Name, "word/") && strings.HasSuffix(f.Name, ".xml") {
			if whole, ok := unzip(f); ok && changedBy.Match(whole) {
				part, swap = changedBy.ReplaceAll(whole, []byte(`${1}"`)), true
			}
		}
		if !swap {
			if err := zw.Copy(f); err != nil {
				return data, false
			}
			continue
		}
		w, err := zw.Create(f.Name)
		if err != nil {
			return data, false
		}
		if _, err := w.Write(part); err != nil {
			return data, false
		}
	}
	if err := zw.Close(); err != nil {
		return data, false
	}
	return out.Bytes(), true
}

var rtfProps = regexp.MustCompile(`\{\\(?:info|\*\\userprops)\b`)

// clearRTF cuts the groups that hold an RTF file's properties.
func clearRTF(data []byte) []byte {
	for {
		at := rtfProps.FindIndex(data)
		if at == nil {
			return data
		}
		depth, end := 0, at[0]
		for ; end < len(data); end++ {
			switch data[end] {
			case '\\':
				end++ // \{ and \} are text
			case '{':
				depth++
			case '}':
				depth--
			}
			if depth == 0 {
				break
			}
		}
		data = append(bytes.Clone(data[:at[0]]), data[min(end+1, len(data)):]...)
	}
}
