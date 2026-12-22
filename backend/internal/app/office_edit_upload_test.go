package app_test

// A formatted CV the agency uploaded (a Word file in its own format) opens in
// the Word-like editor too (1.238.0): the file it opens is the upload itself,
// as it is (header, tables, lists and all), and its edit is saved in its
// place, under its own name, as an edit of one HyPlug made is (1.248.0).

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

// formattedFiles is a candidate's formatted CVs in their files list (not those in the Bin).
func (a *testApp) formattedFiles(token, candidateID string) []api.Document {
	a.t.Helper()
	var list api.DocumentList
	res := a.request(http.MethodGet, "/v1/candidates/"+candidateID+"/documents", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	var out []api.Document
	for _, d := range list.Items {
		if d.Source == api.DocumentSourceFormatted {
			out = append(out, d)
		}
	}
	return out
}

func TestAnUploadedWordCVOpensInTheWordEditorAndItsEditIsSavedInItsPlace(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(token, tenant.ID, map[string]map[string]any{"Dana": {}})
	c := sj.candidates["Dana"]
	original := agencyCV(t)
	const name = "Dana Lim - Northwind profile.docx"
	up := a.uploadFormatted(token, c.Id, name, original)
	before := len(a.formattedFiles(token, c.Id)) // the upload, and the one the shortlist made
	namesOf := func() map[string]string {
		names := map[string]string{}
		for _, d := range a.formattedFiles(token, c.Id) {
			names[d.Id] = d.FileName
		}
		return names
	}

	edit, editor := a.openOffice(token, up.Id)
	assert.False(t, edit.Blind)
	assert.Equal(t, api.OfficeEditStateOpen, edit.State)
	doc := editor.Config["document"].(map[string]any)
	assert.Equal(t, "docx", doc["fileType"])
	assert.Equal(t, name, doc["title"])
	file := a.raw(http.MethodGet, doc["url"].(string), nil)
	require.Equal(t, http.StatusOK, file.Code, file.Body.String())
	assert.Equal(t, original, file.Body.Bytes(), "the upload itself, as it is: header, tables and lists kept")

	edited := simpleDocx(t, "NORTHWIND TRADING SDN BHD | Dana Lim | Regional Logistics Manager, edited")
	office.serve(edited, http.StatusOK)
	key := keyOf(editor)
	code, said := a.callBack(editor, signed(t, officeSecret, ready(key, output(key))))
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said)

	// Saved in its place, as an edit of a CV HyPlug made is: one file, its own
	// name, no "(edited)" copy; the upload as it was goes to the Bin.
	done := a.officeEdit(token, up.Id)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	saved := done.SavedDocumentId.MustGet()
	names := namesOf()
	assert.Len(t, names, before, "no new file: the edit is in the CV's own place")
	assert.Equal(t, name, names[saved], "under its own name, nothing added")
	assert.NotContains(t, names, up.Id)
	for _, n := range names {
		assert.NotContains(t, n, "(edited)")
	}
	assert.Equal(t, edited, a.fileOf(token, saved).Body, "the edit")
	assert.Equal(t, http.StatusNotFound, a.fileOf(token, up.Id).Status, "the upload as it was is in the Bin")
	var binned int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM document WHERE id = $1 AND binned_at IS NOT NULL`, up.Id).Scan(&binned))
	assert.Equal(t, 1, binned, "in the Bin, to restore")
	assert.True(t, fromUpload(t, saved), "recorded as an edit of an uploaded CV")
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'cv.edited' AND changes->>'documentId' = $2
		   AND changes->>'replaced' = $3 AND changes->>'uploaded' = 'true' AND NOT changes ? 'editedFrom'
		   AND changes::text NOT LIKE '%Regional Logistics%'`, c.Id, saved, up.Id).Scan(&audited))
	assert.Equal(t, 1, audited, "audited, with no CV text")

	// It goes to a client like any CV of theirs (1.253.15; before, it was
	// refused as "not a formatted CV made by HyPlug"), and is said to be an
	// edit of an uploaded one.
	created, link := a.makeShortlist(token, sj.job.Id, map[string]any{"candidates": []any{
		map[string]any{"applicationId": sj.apps["Dana"].Id, "documentId": saved},
	}}, http.StatusCreated)
	item := created.Shortlist.Candidates[0]
	assert.Equal(t, "Dana Tan", item.Label, "HyPlug's record of them; the CV shows the first name")
	assert.False(t, item.Blind)
	cv := a.request(http.MethodGet, "/v1/public/client-shortlists/"+link+"/candidates/"+item.Id+"/cv", "", nil)
	require.Equal(t, http.StatusOK, cv.Status, "%s", cv.Body)
	assert.Equal(t, edited, cv.Body, "the edited CV itself")
	assert.Contains(t, cv.Header.Get("Content-Disposition"), "Dana Tan CV.docx")
	kinds := map[string]api.ClientCvKind{}
	for _, x := range a.clientCvs(token, c.Id).Items {
		kinds[x.DocumentId] = x.Kind
	}
	assert.Equal(t, map[string]api.ClientCvKind{sj.cvs["Dana"]: api.ClientCvKindFormatted, saved: api.ClientCvKindEdited}, kinds)

	// Edited again: in its place again, under the same name, still an uploaded CV's edit.
	_, editor = a.openOffice(token, saved)
	office.serve(simpleDocx(t, "Dana Lim | edited again"), http.StatusOK)
	_, said = a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	second := a.officeEdit(token, saved).SavedDocumentId.MustGet()
	names = namesOf()
	assert.Len(t, names, before)
	assert.Equal(t, name, names[second])
	assert.True(t, fromUpload(t, second))
}

func TestAnUploadedWordCVOpensAndSavesInItsPlaceWhenTheCandidatesFormattedCVsAreFull(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	up := a.uploadFormatted(token, c.Id, "Arif Rahman profile.docx", agencyCV(t))
	_, _ = a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	_, _ = a.formatCv(token, c.Id, map[string]any{"showContact": true}, http.StatusCreated)
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "formatted", "Arif Rahman another.docx", docxSaying(t, "Arif Rahman, another"))
	require.Equal(t, http.StatusConflict, res.Status, "every formatted CV slot is taken: %s", res.Body)
	assert.Equal(t, api.ErrorCodeDOCUMENTLIMIT, res.Error().Error.Code)
	before := a.formattedFiles(token, c.Id)
	require.Len(t, before, 3)

	_, editor := a.openOffice(token, up.Id) // no room asked: nothing is added beside it
	edited := simpleDocx(t, "Arif Rahman | edited")
	office.serve(edited, http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	done := a.officeEdit(token, up.Id)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	saved := done.SavedDocumentId.MustGet()
	assert.Equal(t, edited, a.fileOf(token, saved).Body)
	after := a.formattedFiles(token, c.Id)
	require.Len(t, after, 3, "still three: the edit took the upload's place")
	names := map[string]string{}
	for _, d := range after {
		names[d.Id] = d.FileName
	}
	assert.Equal(t, "Arif Rahman profile.docx", names[saved])
	assert.NotContains(t, names, up.Id)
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
	office.serve(simpleDocx(t, "Senior planner. Write to farah.aziz@example.com"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEdit(token, up.Id)
	assert.Equal(t, api.OfficeEditStateRefused, got.State)
	assert.True(t, got.Blind)
	assert.Contains(t, got.Message.MustGet(), "would show the candidate's email")
}
