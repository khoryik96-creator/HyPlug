package app_test

// Saving an edit in place keeps what the CV it replaces had: a CV the
// candidate sent, tagged formatted, stays theirs (back among their own CVs,
// never to the Bin to be purged), and the main CV stays the main CV.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// uploadTheirs uploads a CV as the candidate's own.
func (a *testApp) uploadTheirs(token, candidateID, name string, data []byte) api.Document {
	a.t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "original", name, data)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	return doc
}

// saveOfficeEdit opens a formatted CV in the editor, closes it with data, and returns how it went.
func (a *testApp) saveOfficeEdit(office *fakeOffice, token, documentID string, data []byte) api.OfficeEdit {
	a.t.Helper()
	_, editor := a.openOffice(token, documentID)
	office.serve(data, http.StatusOK)
	_, said := a.callBack(editor, signed(a.t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	require.JSONEq(a.t, `{"error":0}`, said)
	return a.officeEdit(token, documentID)
}

func TestACVTheCandidateSentTaggedFormattedStaysTheirsWhenItsEditIsSaved(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	theirs := agencyCV(t)
	sent := a.uploadTheirs(token, c.Id, "Dana Lim - Northwind profile.docx", theirs)
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+sent.Id, token, map[string]any{"source": "formatted"}).Status)

	edited := simpleDocx(t, "Dana Lim | Regional Logistics Manager, edited")
	done := a.saveOfficeEdit(office, token, sent.Id, edited)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	saved := done.SavedDocumentId.MustGet()

	files := a.formattedFiles(token, c.Id)
	require.Len(t, files, 1)
	assert.Equal(t, saved, files[0].Id, "the edit takes its formatted place")
	assert.Equal(t, "Dana Lim - Northwind profile.docx", files[0].FileName)
	assert.Equal(t, edited, a.fileOf(token, saved).Body)

	back := a.getDocument(token, sent.Id)
	assert.Equal(t, api.DocumentSourceOriginal, back.Source, "back among their own CVs")
	assert.Equal(t, api.DocumentSourceOriginal, back.UploadedAs)
	assert.Equal(t, theirs, a.fileOf(token, sent.Id).Body, "as they sent it")
	var binned int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM document WHERE id = $1 AND binned_at IS NOT NULL`, sent.Id).Scan(&binned))
	assert.Zero(t, binned, "never to the Bin")
	purgeNow(t, a, tenant.ID)
	assert.Equal(t, theirs, a.fileOf(token, sent.Id).Body, "nothing purges it")
	res := a.request(http.MethodDelete, "/v1/documents/"+sent.Id, token, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeDOCUMENTNOTDELETABLE, res.Error().Error.Code, "theirs to keep")
	var tagged int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'document.tagged' AND changes->>'why' = 'edited'`, sent.Id).Scan(&tagged))
	assert.Equal(t, 1, tagged)
}

func TestACVTheCandidateSentWithNoRoomAmongTheirOwnKeepsItsEditUntilThereIs(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	sent := a.uploadTheirs(token, c.Id, "Arif Rahman profile.docx", agencyCV(t))
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+sent.Id, token, map[string]any{"source": "formatted"}).Status)
	var own []api.Document
	for _, n := range []string{"2023", "2024", "2025", "2026"} { // their four own CVs: no room for a fifth
		own = append(own, a.uploadTheirs(token, c.Id, "Arif Rahman CV "+n+".docx", docxSaying(t, "Arif Rahman, CV "+n)))
	}

	edited := simpleDocx(t, "Arif Rahman | edited")
	got := a.saveOfficeEdit(office, token, sent.Id, edited)
	assert.Equal(t, api.OfficeEditStateFailed, got.State)
	assert.Contains(t, got.Message.MustGet(), "one the candidate sent")
	assert.Contains(t, got.Message.MustGet(), "your edit is kept")
	assert.Equal(t, api.DocumentSourceFormatted, a.getDocument(token, sent.Id).Source, "nothing changed")
	require.Len(t, a.formattedFiles(token, c.Id), 1)

	// Room made: opened again and closed as it is, the kept edit is saved.
	require.Equal(t, http.StatusCreated, a.bin(tenant.Users[api.RoleAdmin].Token, map[string]any{"kind": "document", "id": own[0].Id}).Status)
	_, editor := a.openOffice(token, sent.Id)
	office.serve(nil, http.StatusNotFound)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	done := a.officeEdit(token, sent.Id)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	assert.Equal(t, edited, a.fileOf(token, done.SavedDocumentId.MustGet()).Body)
	assert.Equal(t, api.DocumentSourceOriginal, a.getDocument(token, sent.Id).Source)
}

func TestTheMainCVStaysTheMainCVWhenItsEditIsSaved(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	for name, documentID := range map[string]string{
		"uploaded": a.uploadFormatted(token, c.Id, "Mei Tan profile.docx", agencyCV(t)).Id,
		"made": func() string {
			made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
			return made.DocumentId
		}(),
	} {
		require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+documentID, token, map[string]any{"main": true}).Status, name)
		done := a.saveOfficeEdit(office, token, documentID, simpleDocx(t, "Mei Tan | edited, "+name))
		require.Equal(t, api.OfficeEditStateSaved, done.State, "%s: %v", name, done.Message)
		assert.True(t, a.getDocument(token, done.SavedDocumentId.MustGet()).Main, "%s: still the main CV", name)
	}

	// Also beside the only CV of their own, and as much a person's choice as
	// it was: one that was the main CV by itself still gives way to theirs.
	c = a.createCandidate(token, map[string]any{"firstName": "Wei", "lastName": "Tan"})
	theirs := a.adds(token, c.Id, "original", "Wei Tan.docx")
	made := a.uploadFormatted(token, c.Id, "Wei Tan profile.docx", agencyCV(t))
	a.tags(token, made.Id, map[string]any{"main": true})
	done := a.saveOfficeEdit(office, token, made.Id, simpleDocx(t, "Wei Tan | edited"))
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	assert.True(t, a.getDocument(token, done.SavedDocumentId.MustGet()).Main)
	assert.Empty(t, auditChanges(t, theirs.Id, "document.tagged"), "nor is it said that theirs was meanwhile")
	c = a.createCandidate(token, map[string]any{"firstName": "Cara", "lastName": "Tan"})
	made = a.uploadFormatted(token, c.Id, "Cara Tan profile.docx", agencyCV(t))
	a.tags(token, made.Id, map[string]any{"source": "original"})
	a.tags(token, made.Id, map[string]any{"source": "formatted"})
	a.saveOfficeEdit(office, token, made.Id, simpleDocx(t, "Cara Tan | edited"))
	require.NotEmpty(t, mainCVOf(t, c.Id), "the edit is it")
	a.adds(token, c.Id, "original", "Cara Tan.docx")
	assert.Equal(t, "Cara Tan.docx", mainCVOf(t, c.Id))
}

func TestAJoinedEditOfACVTheCandidateSentIsToldWhyItWasNotSavedOnceTheCVIsTheirsAgain(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Farah", "lastName": "Aziz"})
	sent := a.uploadTheirs(recruiter, c.Id, "Farah Aziz profile.docx", agencyCV(t))
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+sent.Id, recruiter, map[string]any{"source": "formatted"}).Status)

	// A kept edit, opened again and joined by a colleague, closed as it was:
	// saved in its place, and the CV they sent goes back among their own.
	_, editor := a.openOffice(recruiter, sent.Id)
	office.serve(simpleDocx(t, "Farah Aziz | kept edit"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 3, "url": output(keyOf(editor))}))
	assert.JSONEq(t, `{"error":0}`, said)
	_, first := a.openOffice(recruiter, sent.Id)
	_, joined := a.openOffice(admin, sent.Id)
	key := keyOf(first)
	_, said = a.callBack(first, signed(t, officeSecret, map[string]any{"key": key, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	keptSaved := a.officeEditByKey(recruiter, sent.Id, key).SavedDocumentId.MustGet()
	require.Equal(t, api.DocumentSourceOriginal, a.getDocument(recruiter, sent.Id).Source)

	// That saved CV is edited and saved in turn.
	done := a.saveOfficeEdit(office, recruiter, keptSaved, simpleDocx(t, "Farah Aziz | another edit"))
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)

	// The colleague's changes come late: kept, and told why, not as a
	// problem on the server.
	theirs := simpleDocx(t, "Farah Aziz | the colleague's edit")
	office.serve(theirs, http.StatusOK)
	_, said = a.callBack(joined, signed(t, officeSecret, ready(key, output(key))))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEditByKey(admin, sent.Id, key)
	assert.Equal(t, api.OfficeEditStateFailed, got.State)
	assert.Contains(t, got.Message.MustGet(), "back among the candidate's own CVs")
	assert.NotContains(t, got.Message.MustGet(), "problem on the server")
	var held []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT kept_docx FROM office_edit WHERE document_id = $1`, sent.Id).Scan(&held))
	assert.Equal(t, theirs, held, "kept, never lost")
}
