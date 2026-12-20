package app_test

// A formatted CV the agency uploaded (a Word file in its own format) opens in
// the Word-like editor too (1.238.0): the file it opens is the upload itself,
// as it is (header, tables, lists and all), and the uploaded file stays as it
// was: the edit is saved beside it, as a new formatted CV.

import (
	"bytes"
	"context"
	"net/http"
	"os"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// agencyCV is a made-up CV in an agency's own format, made with python-docx:
// the agency's name in the header, a title, sections, bullet and numbered
// lists, a career table and a footer.
func agencyCV(t *testing.T) []byte {
	t.Helper()
	data, err := os.ReadFile("testdata/agency-formatted-cv.docx")
	require.NoError(t, err)
	return data
}

// uploadFormatted uploads a file as the candidate's formatted CV.
func (a *testApp) uploadFormatted(token, candidateID, name string, data []byte) api.Document {
	a.t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "formatted", name, data)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	return doc
}

func fromUpload(t *testing.T, documentID string) bool {
	t.Helper()
	var from bool
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT from_upload FROM formatted_cv WHERE document_id = $1`, documentID).Scan(&from))
	return from
}

func TestAnUploadedWordCVOpensInTheWordEditorAndItsEditIsSavedBesideIt(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(token, tenant.ID, map[string]map[string]any{"Dana": {}})
	c := sj.candidates["Dana"]
	original := agencyCV(t)
	up := a.uploadFormatted(token, c.Id, "Dana Lim - Northwind profile.docx", original)

	edit, editor := a.openOffice(token, up.Id)
	assert.True(t, edit.Uploaded, "one the agency uploaded")
	assert.False(t, edit.Blind)
	assert.Equal(t, api.OfficeEditStateOpen, edit.State)
	doc := editor.Config["document"].(map[string]any)
	assert.Equal(t, "docx", doc["fileType"])
	assert.Equal(t, "Dana Lim - Northwind profile.docx", doc["title"])
	file := a.raw(http.MethodGet, doc["url"].(string), nil)
	require.Equal(t, http.StatusOK, file.Code, file.Body.String())
	assert.Equal(t, original, file.Body.Bytes(), "the upload itself, as it is: header, tables and lists kept")
	assert.True(t, a.officeEdit(token, up.Id).Uploaded)

	edited := simpleDocx(t, "NORTHWIND TRADING SDN BHD | Dana Lim | Regional Logistics Manager, edited")
	office.serve(edited, http.StatusOK)
	key := keyOf(editor)
	code, said := a.callBack(editor, signed(t, officeSecret, ready(key, output(key))))
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said)

	done := a.officeEdit(token, up.Id)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	saved := done.SavedDocumentId.MustGet()
	assert.NotEqual(t, up.Id, saved)
	assert.Equal(t, edited, a.fileOf(token, saved).Body, "the edit, as a new formatted CV")
	copyDoc := a.getDocument(token, saved)
	assert.Equal(t, api.DocumentSourceFormatted, copyDoc.Source)
	assert.Equal(t, "Dana Lim - Northwind profile (edited).docx", copyDoc.FileName)
	still := a.fileOf(token, up.Id)
	require.Equal(t, http.StatusOK, still.Status, "the uploaded CV is kept, never moved to the Bin")
	assert.Equal(t, original, still.Body, "and never changed")
	assert.Equal(t, "Dana Lim - Northwind profile.docx", a.getDocument(token, up.Id).FileName)
	assert.True(t, fromUpload(t, saved), "recorded as an edit of an uploaded CV")
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'cv.edited' AND changes->>'documentId' = $2
		   AND changes->>'editedFrom' = $3 AND changes->>'uploaded' = 'true' AND NOT changes ? 'replaced'`, c.Id, saved, up.Id).Scan(&audited))
	assert.Equal(t, 1, audited)

	// Still not one HyPlug made: it does not go to a client as one.
	res := a.request(http.MethodPost, "/v1/jobs/"+sj.job.Id+"/client-shortlists", token, map[string]any{"candidates": []any{
		map[string]any{"applicationId": sj.apps["Dana"].Id, "documentId": saved},
	}})
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeSHORTLISTCVNOTSHAREABLE, res.Error().Error.Code)
	assert.Contains(t, res.Error().Error.Message, "not a formatted CV made by HyPlug")

	// The edited one is edited as any formatted CV: in its own place, and still an uploaded CV's edit.
	again, editor := a.openOffice(token, saved)
	assert.False(t, again.Uploaded, "HyPlug keeps it: its next edit replaces it")
	office.serve(simpleDocx(t, "Dana Lim | edited again"), http.StatusOK)
	_, said = a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	second := a.officeEdit(token, saved).SavedDocumentId.MustGet()
	assert.Equal(t, http.StatusNotFound, a.fileOf(token, saved).Status, "the earlier edit is in the Bin")
	assert.Equal(t, "Dana Lim - Northwind profile (edited).docx", a.getDocument(token, second).FileName)
	assert.True(t, fromUpload(t, second))
	assert.Equal(t, original, a.fileOf(token, up.Id).Body, "the uploaded CV, as it was")
}

func TestAnUploadedWordCVOpensOnlyWithRoomForItsEditBesideIt(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	original := agencyCV(t)
	up := a.uploadFormatted(token, c.Id, "Arif Rahman profile.docx", original)
	first, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	_, editor := a.openOffice(token, up.Id) // room for one more: opened
	second, _ := a.formatCv(token, c.Id, map[string]any{"showContact": true}, http.StatusCreated)

	// Room taken while it was edited: the edit is kept, the upload as it was.
	edited := simpleDocx(t, "Arif Rahman | edited")
	office.serve(edited, http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said, "kept by HyPlug")
	got := a.officeEdit(token, up.Id)
	assert.Equal(t, api.OfficeEditStateFailed, got.State)
	assert.Contains(t, got.Message.MustGet(), "no room for another formatted CV")
	assert.Contains(t, got.Message.MustGet(), "it is kept")
	assert.Equal(t, original, a.fileOf(token, up.Id).Body)

	// No room: it does not open, and says why and what to do.
	res := a.request(http.MethodPost, "/v1/formatted-cvs/"+up.Id+"/office-edit", token, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeOFFICENOTEDITABLE, res.Error().Error.Code)
	assert.Contains(t, res.Error().Error.Message, "saved beside it as a new formatted CV")
	assert.Contains(t, res.Error().Error.Message, "Move one of their formatted CVs")
	_, _ = a.openOffice(token, first.DocumentId) // one HyPlug made still opens: its edit takes its place

	// Room made: it opens with the edit kept; closed as it is, as the message
	// says, the edit is saved beside it (nothing fetched: HyPlug kept it).
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+second.DocumentId, token, nil).Status)
	_, editor = a.openOffice(token, up.Id)
	kept := a.raw(http.MethodGet, editor.Config["document"].(map[string]any)["url"].(string), nil)
	assert.Equal(t, edited, kept.Body.Bytes(), "the edit kept, to save")
	office.serve(nil, http.StatusNotFound)
	_, said = a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	assert.Empty(t, office.links())
	done := a.officeEdit(token, up.Id)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	saved := done.SavedDocumentId.MustGet()
	assert.Equal(t, edited, a.fileOf(token, saved).Body)
	assert.Equal(t, original, a.fileOf(token, up.Id).Body)
}

func TestAFormattedCVThatIsNotAWordFileSaysWhyItDoesNotOpen(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	oldWord := append([]byte{0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1}, bytes.Repeat([]byte{0}, 512)...)
	for name, tc := range map[string]struct {
		file   []byte
		source string
		says   string
	}{
		"Mei Tan profile.pdf": {pdfWith("agency"), "formatted", "is a PDF"},
		"Mei Tan profile.doc": {oldWord, "formatted", "old Word file (.doc)"},
		"Mei Tan own CV.docx": {docxSaying(t, "Mei Tan, her own CV"), "original", "Only a formatted CV opens"},
	} {
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, tc.source, name, tc.file)
		require.Equal(t, http.StatusCreated, res.Status, "%s: %s", name, res.Body)
		var doc api.Document
		res.JSON(&doc)
		res = a.request(http.MethodPost, "/v1/formatted-cvs/"+doc.Id+"/office-edit", token, nil)
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeOFFICENOTEDITABLE, res.Error().Error.Code, name)
		assert.Contains(t, res.Error().Error.Message, tc.says, name)
		assert.NotContains(t, res.Error().Error.Message, "HyPlug made", name)
		assert.Equal(t, tc.file, a.fileOf(token, doc.Id).Body, "%s stays as it is", name)
	}
}

func TestAnUploadedBlindCVIsCheckedBeforeItsEditIsSaved(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Farah", "lastName": "Aziz", "email": "farah.aziz@example.com"})
	up := a.uploadFormatted(token, c.Id, "Candidate C-1 (Blinded).docx", agencyCV(t))

	edit, editor := a.openOffice(token, up.Id)
	assert.True(t, edit.Blind, "named a blind CV: checked as one")
	assert.True(t, edit.Uploaded)
	office.serve(simpleDocx(t, "Senior planner. Write to farah.aziz@example.com"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEdit(token, up.Id)
	assert.Equal(t, api.OfficeEditStateRefused, got.State)
	assert.True(t, got.Blind)
	assert.Contains(t, got.Message.MustGet(), "would show the candidate's email")
}
