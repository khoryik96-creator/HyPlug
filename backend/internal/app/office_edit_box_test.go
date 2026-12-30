package app_test

// The About Him / Her box of a formatted CV in the Word-like editor (1.302.0):
// the editor loses its text box when that is in a group of drawings, so it is
// given the box as one text box, which takes every click. The CV itself is
// changed by nothing but a saved edit.

import (
	"archive/zip"
	"bytes"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// cvWithAboutBox is a made-up formatted CV with the box in one of the forms
// the module's own tests hold it in.
func cvWithAboutBox(t *testing.T, form string) []byte {
	t.Helper()
	box, err := os.ReadFile("../modules/cvformats/testdata/" + form)
	require.NoError(t, err)
	namespaces := ""
	for prefix, uri := range map[string]string{
		"w":    "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
		"mc":   "http://schemas.openxmlformats.org/markup-compatibility/2006",
		"wp":   "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
		"wp14": "http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing",
		"wps":  "http://schemas.microsoft.com/office/word/2010/wordprocessingShape",
		"wpg":  "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup",
		"v":    "urn:schemas-microsoft-com:vml",
		"o":    "urn:schemas-microsoft-com:office:office",
	} {
		namespaces += ` xmlns:` + prefix + `="` + uri + `"`
	}
	var file bytes.Buffer
	zw := zip.NewWriter(&file)
	w, err := zw.Create("word/document.xml")
	require.NoError(t, err)
	_, err = io.WriteString(w, `<w:document`+namespaces+`><w:body><w:p><w:r>`+string(box)+
		`</w:r></w:p><w:p><w:r><w:t>Work experience</w:t></w:r></w:p></w:body></w:document>`)
	require.NoError(t, err)
	require.NoError(t, zw.Close())
	return file.Bytes()
}

func TestTheWordEditorIsGivenTheAboutBoxAsOneTextBoxAndTheCVStaysAsItIs(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	dana := tenant.Users[api.RoleRecruiter]
	c := a.createCandidate(dana.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	made := cvWithAboutBox(t, "about_box.xml")
	cv := a.uploadFormatted(dana.Token, c.Id, "Dana Lim profile.docx", made)

	oneTextBox := func(editor api.OfficeEditor) {
		t.Helper()
		file := a.raw(http.MethodGet, editor.Config["document"].(map[string]any)["url"].(string), nil)
		require.Equal(t, http.StatusOK, file.Code)
		zr, err := zip.NewReader(bytes.NewReader(file.Body.Bytes()), int64(file.Body.Len()))
		require.NoError(t, err)
		part, err := zr.Open("word/document.xml")
		require.NoError(t, err)
		given, err := io.ReadAll(part)
		require.NoError(t, err)
		assert.Equal(t, 1, strings.Count(string(given), "<wps:wsp"), "one text box")
		assert.NotContains(t, string(given), "<wpg:", "in no group")
		said := docxText(t, file.Body.Bytes())
		assert.Equal(t, 1, strings.Count(said, "Operations leader with"), "what is in it, once: %s", said)
		assert.True(t, strings.HasSuffix(said, "|Work experience"), "the CV goes on after it: %s", said)
	}

	_, editor := a.openOffice(dana.Token, cv.Id)
	oneTextBox(editor)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 4}))
	require.JSONEq(t, `{"error":0}`, said)
	assert.Equal(t, made, a.fileOf(dana.Token, cv.Id).Body, "only opened and closed: the very same CV")

	// So is an edit kept from before, with the box as the editor wrote it then.
	keepEdit(t, a, office, dana, cv.Id, cvWithAboutBox(t, "about_box_saved.xml"))
	opened, editor := a.openOffice(dana.Token, cv.Id)
	require.True(t, opened.Kept)
	oneTextBox(editor)
}
