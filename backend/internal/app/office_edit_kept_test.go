package app_test

// Changes kept from an earlier edit in the Word-like editor (not saved) open
// in place of the CV (1.240.1): the person opening it is told so, and whose
// they are; closed unchanged, they are saved only when the person who made
// them opened the edit. Someone who opens the CV only to read it never saves
// another person's changes, nor is named as their editor. A late answer for
// an edit that has ended never changes the current edit.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// editedAudits counts the cv.edited entries for a candidate (editedBy: by whom, "" for anyone).
func editedAudits(t *testing.T, candidateID, editedBy string) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'cv.edited' AND ($2 = '' OR changes->>'editedBy' = $2)`,
		candidateID, editedBy).Scan(&n))
	return n
}

// keepEdit has the editor fail to save an edit by who (status 3 with its own copy): HyPlug keeps it.
func keepEdit(t *testing.T, a *testApp, office *fakeOffice, who testutil.User, documentID string, kept []byte) {
	t.Helper()
	_, editor := a.openOffice(who.Token, documentID)
	office.serve(kept, http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{
		"key": keyOf(editor), "status": 3, "url": output(keyOf(editor)), "users": []any{who.ID},
	}))
	require.JSONEq(t, `{"error":0}`, said)
	require.Equal(t, api.OfficeEditStateFailed, a.officeEdit(who.Token, documentID).State)
}

func TestSomeoneWhoOnlyReadsAKeptEditNeverSavesItNorIsNamedAsItsEditor(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin, api.RoleOwner)
	dana, arif, mei := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleOwner]
	c := a.createCandidate(dana.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	made, _ := a.formatCv(dana.Token, c.Id, map[string]any{}, http.StatusCreated)
	original := a.fileOf(dana.Token, made.DocumentId).Body

	// Arif's edit could not be saved by the editor: HyPlug keeps his copy.
	kept := simpleDocx(t, "Dana Lim | Arif's edit, not saved")
	keepEdit(t, a, office, arif, made.DocumentId, kept)

	// A week later Mei opens the CV to read it: she is told the file holds
	// Arif's unsaved changes, and closes it untouched.
	opened, editor := a.openOffice(mei.Token, made.DocumentId)
	assert.True(t, opened.Kept)
	assert.Equal(t, "Test admin", opened.KeptBy.MustGet(), "whose changes they are")
	assert.False(t, opened.KeptByYou)
	file := a.raw(http.MethodGet, editor.Config["document"].(map[string]any)["url"].(string), nil)
	assert.Equal(t, kept, file.Body.Bytes(), "the kept edit opens in place of the CV")
	office.serve(nil, http.StatusNotFound)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	read := a.officeEditByKey(mei.Token, made.DocumentId, keyOf(editor))
	assert.Equal(t, api.OfficeEditStateUnchanged, read.State, "nothing she did to save or to tell her")
	assert.True(t, read.SavedDocumentId.IsNull())
	still := a.fileOf(dana.Token, made.DocumentId)
	require.Equal(t, http.StatusOK, still.Status, "the CV is not replaced")
	assert.Equal(t, original, still.Body)
	assert.Zero(t, editedAudits(t, c.Id, ""), "no one recorded as its editor")
	again := a.officeEdit(arif.Token, made.DocumentId)
	assert.True(t, again.Kept, "still kept for Arif")
	assert.True(t, again.KeptByYou)

	// Arif opens it again and closes it as it is: his kept edit is saved, as his.
	_, editor = a.openOffice(arif.Token, made.DocumentId)
	_, said = a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	done := a.officeEditByKey(arif.Token, made.DocumentId, keyOf(editor))
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	saved := done.SavedDocumentId.MustGet()
	assert.Equal(t, kept, a.fileOf(arif.Token, saved).Body)
	assert.Equal(t, 1, editedAudits(t, c.Id, arif.ID), "Arif, whose changes they are")
	assert.Zero(t, editedAudits(t, c.Id, mei.ID))
	var createdBy string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT created_by FROM document WHERE id = $1`, saved).Scan(&createdBy))
	assert.Equal(t, arif.ID, createdBy)
	assert.False(t, a.officeEdit(arif.Token, made.DocumentId).Kept, "saved: nothing kept")
}

func TestALateAnswerForAnEndedEditNeverChangesTheCurrentOne(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin, api.RoleOwner)
	dana, arif, mei := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleOwner]
	c := a.createCandidate(dana.Token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	up := a.uploadFormatted(dana.Token, c.Id, "Mei Tan profile.docx", agencyCV(t))

	// Dana's edit is kept; she opens it again (K1), Arif joins, and closing it
	// as it is saves her kept edit beside the upload (C1).
	kept := simpleDocx(t, "Mei Tan | Dana's kept edit")
	keepEdit(t, a, office, dana, up.Id, kept)
	_, first := a.openOffice(dana.Token, up.Id)
	_, joined := a.openOffice(arif.Token, up.Id)
	k1 := keyOf(first)
	require.Equal(t, k1, keyOf(joined))
	_, said := a.callBack(first, signed(t, officeSecret, map[string]any{"key": k1, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	c1 := a.officeEditByKey(dana.Token, up.Id, k1).SavedDocumentId.MustGet()

	// Mei opens the upload: a new edit (K2).
	_, meis := a.openOffice(mei.Token, up.Id)
	k2 := keyOf(meis)
	require.NotEqual(t, k1, k2)

	// Arif's changes come for K1 while Mei edits: saved as their own copy (C2),
	// told as K1's outcome; Mei's edit goes on as it is.
	arifs := simpleDocx(t, "Mei Tan | Arif's changes")
	office.serve(arifs, http.StatusOK)
	late := ready(k1, output(k1))
	late["users"] = []any{arif.ID}
	_, said = a.callBack(joined, signed(t, officeSecret, late))
	assert.JSONEq(t, `{"error":0}`, said)
	now := a.officeEdit(mei.Token, up.Id)
	assert.Equal(t, k2, now.Key)
	assert.Equal(t, api.OfficeEditStateOpen, now.State, "Mei's edit is still open")
	assert.True(t, now.SavedDocumentId.IsNull())
	his := a.officeEditByKey(arif.Token, up.Id, k1)
	require.Equal(t, api.OfficeEditStateSaved, his.State, "%v", his.Message)
	c2 := his.SavedDocumentId.MustGet()
	assert.NotEqual(t, c1, c2, "Arif is shown his own copy, not Dana's")
	assert.Equal(t, arifs, a.fileOf(arif.Token, c2).Body)

	// Someone opening it now (room made for a third edit beside it) joins Mei's edit, not a third one.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+c1, dana.Token, nil).Status)
	_, joining := a.openOffice(dana.Token, up.Id)
	assert.Equal(t, k2, keyOf(joining))

	// Mei closes it unchanged: her edit ends unchanged, nothing of Arif's taken for hers.
	_, said = a.callBack(meis, signed(t, officeSecret, map[string]any{"key": k2, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	ended := a.officeEditByKey(mei.Token, up.Id, k2)
	assert.Equal(t, api.OfficeEditStateUnchanged, ended.State)
	assert.True(t, ended.SavedDocumentId.IsNull())
}

func TestALateAnswerForAMadeCVsSavedEditDoesNotTurnItFailed(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	dana, arif := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	c := a.createCandidate(dana.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	made, _ := a.formatCv(dana.Token, c.Id, map[string]any{}, http.StatusCreated)

	kept := simpleDocx(t, "Arif Rahman | Dana's kept edit")
	keepEdit(t, a, office, dana, made.DocumentId, kept)
	_, first := a.openOffice(dana.Token, made.DocumentId)
	_, joined := a.openOffice(arif.Token, made.DocumentId)
	k1 := keyOf(first)
	_, said := a.callBack(first, signed(t, officeSecret, map[string]any{"key": k1, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	saved := a.officeEditByKey(dana.Token, made.DocumentId, k1).SavedDocumentId.MustGet()
	assert.Equal(t, kept, a.fileOf(dana.Token, saved).Body, "in place of the CV")

	// Arif's changes come for K1 after the CV was replaced: kept (restore the
	// CV from the Bin to save them), and Dana's edit is still told as saved.
	office.serve(simpleDocx(t, "Arif Rahman | Arif's changes"), http.StatusOK)
	late := ready(k1, output(k1))
	late["users"] = []any{arif.ID}
	_, said = a.callBack(joined, signed(t, officeSecret, late))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEditByKey(dana.Token, made.DocumentId, k1)
	assert.Equal(t, api.OfficeEditStateSaved, got.State, "%v", got.Message)
	assert.Equal(t, saved, got.SavedDocumentId.MustGet())
	assert.Equal(t, kept, a.fileOf(dana.Token, saved).Body)
}

func TestALateAnswerSaidAgainIsSavedOnce(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	dana, mei := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleOwner]

	for _, uploaded := range []bool{true, false} {
		name := map[bool]string{true: "an uploaded CV", false: "a CV HyPlug made"}[uploaded]
		c := a.createCandidate(dana.Token, map[string]any{"firstName": "Mei", "lastName": "Tan"})
		var documentID string
		if uploaded {
			documentID = a.uploadFormatted(dana.Token, c.Id, "Mei Tan profile.docx", agencyCV(t)).Id
		} else {
			made, _ := a.formatCv(dana.Token, c.Id, map[string]any{}, http.StatusCreated)
			documentID = made.DocumentId
		}
		// Dana's tab closes unchanged; Mei opens the CV again (a new edit); then
		// Dana's changes come late, and the editor says it again.
		_, first := a.openOffice(dana.Token, documentID)
		k1 := keyOf(first)
		_, said := a.callBack(first, signed(t, officeSecret, map[string]any{"key": k1, "status": 4}))
		require.JSONEq(t, `{"error":0}`, said, name)
		_, meis := a.openOffice(mei.Token, documentID)
		require.NotEqual(t, k1, keyOf(meis), name)
		late := ready(k1, output(k1))
		late["users"] = []any{dana.ID}
		office.serve(simpleDocx(t, "Mei Tan | Dana's late changes"), http.StatusOK)
		for range 2 {
			_, said = a.callBack(first, signed(t, officeSecret, late))
			assert.JSONEq(t, `{"error":0}`, said, name)
		}
		assert.Equal(t, 1, editedAudits(t, c.Id, ""), "%s: the same answer twice is saved once", name)
		var formatted, notSaved int
		var kept bool
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM document WHERE candidate_id = $1 AND source = 'formatted' AND binned_at IS NULL`, c.Id).Scan(&formatted))
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'cv.office_not_saved'`, c.Id).Scan(&notSaved))
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT kept_docx IS NOT NULL FROM office_edit WHERE document_id = $1`, documentID).Scan(&kept))
		assert.Equal(t, map[bool]int{true: 2, false: 1}[uploaded], formatted, "%s: one copy beside the upload, or one in the CV's place", name)
		assert.Zero(t, notSaved, "%s: nothing kept as not saved", name)
		assert.False(t, kept, name)
		require.Equal(t, api.OfficeEditStateSaved, a.officeEditByKey(dana.Token, documentID, k1).State, name)
		assert.Equal(t, api.OfficeEditStateOpen, a.officeEdit(mei.Token, documentID).State, "%s: Mei's edit goes on", name)
	}
}
