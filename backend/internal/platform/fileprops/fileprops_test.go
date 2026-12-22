package fileprops

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/filekind"
)

// aPDF is a made-up CV whose page names no one: her details are in a link, a
// form field and a comment, and her name in the file's properties, plain or
// (packed) in an object stream as Word and Acrobat write them.
func aPDF(isPacked bool) []byte {
	var b bytes.Buffer
	b.WriteString("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
	stream := func(num int, dict string, data []byte) {
		fmt.Fprintf(&b, "%d 0 obj\n<<%s /Length %d>>\nstream\r\n%s\r\nendstream\nendobj\n", num, dict, len(data), data)
	}
	stream(4, "/Filter/FlateDecode", deflated([]byte("BT (Finance Manager) Tj ET endstream 9 0 obj")))
	stream(5, "/Type/Metadata/Subtype/XML", []byte("<x:xmpmeta><dc:title>Dana Lim CV</dc:title></x:xmpmeta>"))
	stream(6, "/Type /Metadata /Filter /FlateDecode", deflated([]byte("<x:xmpmeta><dc:creator>Dana Lim, 12 Jalan Contoh, Kuala Lumpur</dc:creator></x:xmpmeta>")))
	objects := []string{
		`<</Type/Annot/Subtype/Link/A<</S/URI/URI(mailto:dana.lim@mail.test)>>>>`,
		`<</FT/Tx/T(Mobile \(own\))/V<FEFF003000310032002D0033003400350020003600370038 0039>>>`,
		`<</Title(Dana Lim \(final\) >> CV)/Author<44616E61204C696D>/Creator(Writer)/CreationDate(D:20261222)>>`,
		`<</Type/Catalog/Pages 1 0 R/Metadata 5 0 R>>`,
	}
	if isPacked {
		var head, body strings.Builder
		for i, o := range objects {
			fmt.Fprintf(&head, "%d %d ", 10+i, body.Len())
			body.WriteString(o + " ")
		}
		stream(20, fmt.Sprintf("/Type/ObjStm/N %d/First %d/Filter/FlateDecode", len(objects), head.Len()), deflated([]byte(head.String()+body.String())))
		stream(21, "/Type/XRef/Root 13 0 R/Info 12 0 R", []byte("index"))
	} else {
		for i, o := range objects {
			fmt.Fprintf(&b, "%d 0 obj\n%s\nendobj\n", 10+i, o)
		}
		b.WriteString("trailer\n<</Root 13 0 R/Info 12 0 R>>\n")
	}
	b.WriteString("startxref\n0\n%%EOF\n")
	return b.Bytes()
}

func TestWhatAPDFHoldsBesidesItsPages(t *testing.T) {
	for _, isPacked := range []bool{false, true} {
		text, whole := Beyond(filekind.PDF, aPDF(isPacked))
		assert.True(t, whole)
		assert.Contains(t, text, "mailto:dana.lim@mail.test\n", "the address behind \"Email me\"")
		assert.Contains(t, text, "012-345 6789\n", "a form field as filled in")
		assert.Contains(t, text, "Mobile (own)\n")
		assert.NotContains(t, text, "Dana Lim", "its properties are not something it shows: Clear takes them out")
	}
	_, whole := Beyond(filekind.PDF, bytes.Replace(aPDF(false), []byte("/Info 12 0 R"), []byte("/Info 12 0 R/Encrypt 30 0 R"), 1))
	assert.False(t, whole, "a locked PDF's words cannot be read here")
	_, whole = Beyond(filekind.PDF, bytes.ReplaceAll(aPDF(true), []byte("/FlateDecode /Length"), []byte("/LZWDecode /Length")))
	assert.False(t, whole, "nor those packed in a way not known here")
	_, whole = Beyond(filekind.PDF, []byte("%PDF-1.4\n1 0 obj <</V (never closed"))
	assert.False(t, whole)
}

func TestAPDFsTitleAndAuthorAreTakenOutWhereTheyStand(t *testing.T) {
	for _, isPacked := range []bool{false, true} {
		was := aPDF(isPacked)
		got, ok := Clear(filekind.PDF, was)
		require.True(t, ok)
		assert.Len(t, got, len(was), "every offset in the file stays true")
		assert.Equal(t, aPDF(isPacked), was, "the stored file is not touched")
		p := readPDF(got)
		all := string(got)
		for _, o := range p.objects {
			if packedRe.Match(got[o.value[0]:o.value[1]]) {
				in, read := p.unpack(o)
				require.True(t, read)
				all += string(in.data)
				assert.Contains(t, string(in.data), "/Type/Catalog", "what is packed with them stays")
			}
		}
		assert.NotContains(t, all, "Dana Lim")
		assert.NotContains(t, all, "44616E61", "nor written as hex")
		text, whole := Beyond(filekind.PDF, got)
		assert.True(t, whole)
		assert.Contains(t, text, "mailto:dana.lim@mail.test", "the rest is as it was")
	}
	// A number used again for something else is not emptied.
	page := []byte("%PDF-1.4\n5 0 obj <</Type/Page/Title(x)>> endobj\ntrailer <</Info 5 0 R>>")
	got, _ := Clear(filekind.PDF, page)
	assert.Equal(t, page, got)
}

func zipped(t *testing.T, parts map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	zw := zip.NewWriter(&b)
	for name, body := range parts {
		w, err := zw.Create(name)
		require.NoError(t, err)
		_, _ = w.Write([]byte(body))
	}
	require.NoError(t, zw.Close())
	return b.Bytes()
}

func unzipped(t *testing.T, data []byte) map[string]string {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	require.NoError(t, err)
	out := map[string]string{}
	for _, f := range zr.File {
		rc, err := f.Open()
		require.NoError(t, err)
		b, err := io.ReadAll(rc)
		require.NoError(t, err)
		out[f.Name] = string(b)
	}
	return out
}

func TestAWordFilesPropertiesAreTakenOut(t *testing.T) {
	page := `<w:p><w:ins w:id="1" w:author="Dana Lim" w:date="2026-12-22"><w:r><w:t>Finance Manager</w:t></w:r></w:ins></w:p>`
	got, ok := Clear(filekind.DOCX, zipped(t, map[string]string{
		"word/document.xml": page, "word/media/photo.png": "a picture", "docProps/core.xml": "<dc:title>Dana Lim CV</dc:title>",
		"docProps/app.xml": "<Company>Dana Lim</Company>", "docProps/custom.xml": "<vt:lpwstr>Dana Lim</vt:lpwstr>",
	}))
	require.True(t, ok)
	parts := unzipped(t, got)
	assert.Len(t, parts, 5)
	assert.NotContains(t, fmt.Sprint(parts), "Dana Lim")
	assert.Equal(t, strings.Replace(page, "Dana Lim", "", 1), parts["word/document.xml"])
	assert.Equal(t, "a picture", parts["word/media/photo.png"])

	got, ok = Clear(filekind.ODT, zipped(t, map[string]string{"content.xml": `<text:p>Finance Manager</text:p>`, "meta.xml": "<dc:title>Dana Lim</dc:title>"}))
	require.True(t, ok)
	assert.NotContains(t, unzipped(t, got)["meta.xml"], "Dana Lim")
}

func TestOtherFiles(t *testing.T) {
	rtf := []byte(`{\rtf1{\info{\title Dana Lim \{CV\}}{\author Dana Lim}}{\*\userprops{\propname x}{\staticval Dana Lim}}{\field{\*\fldinst HYPERLINK "mailto:dana.lim@mail.test"}{\fldrslt Email me}}}`)
	text, whole := Beyond(filekind.RTF, rtf)
	assert.Equal(t, "mailto:dana.lim@mail.test\n", text)
	assert.True(t, whole)
	_, whole = Beyond(filekind.RTF, []byte(`{\rtf1{\shp{\*\shpinst{\shptxt 012-345 6789}}}}`))
	assert.False(t, whole, "a text box is not in its text")
	got, ok := Clear(filekind.RTF, rtf)
	assert.True(t, ok)
	assert.Equal(t, `{\rtf1{\field{\*\fldinst HYPERLINK "mailto:dana.lim@mail.test"}{\fldrslt Email me}}}`, string(got))

	text, whole = Beyond(filekind.ODT, zipped(t, map[string]string{"content.xml": `<text:a xlink:href="mailto:dana.lim@mail.test?subject=a&amp;b">Email me</text:a>`}))
	assert.Equal(t, "mailto:dana.lim@mail.test?subject=a&b\n", text)
	assert.True(t, whole)

	_, whole = Beyond(filekind.DOC, []byte("old"))
	assert.False(t, whole, "its reader leaves out page footers and text boxes")
	_, ok = Clear(filekind.DOC, []byte("old"))
	assert.False(t, ok)
	got, ok = Clear(filekind.TXT, []byte("plain"))
	assert.True(t, ok)
	assert.Equal(t, "plain", string(got))
}
