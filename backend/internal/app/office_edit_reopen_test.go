package app_test

// A CV opened again in the Word-like editor while, or just after, an edit of
// it ends: no one's edit is lost, and each browser is told how its own edit
// went.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// officeEditByKey is how the edit key names went (GET ?key=).
func (a *testApp) officeEditByKey(token, documentID, key string) api.OfficeEdit {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/formatted-cvs/"+documentID+"/office-edit?key="+key, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.OfficeEdit
	res.JSON(&out)
	return out
}

func TestSomeoneWhoJoinedAKeptEditHasTheirEditSavedOverTheCVAsItIsNow(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Mei", "lastName": "Tan"})
	up := a.uploadFormatted(recruiter, c.Id, "Mei Tan profile.docx", agencyCV(t))

	// The editor had trouble saving an edit: HyPlug keeps its copy.
	_, editor := a.openOffice(recruiter, up.Id)
	kept := simpleDocx(t, "Mei Tan | kept edit")
	office.serve(kept, http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 3, "url": output(keyOf(editor))}))
	assert.JSONEq(t, `{"error":0}`, said)

	// Opened again (the kept edit), and joined by a colleague: one edit, one key.
	_, first := a.openOffice(recruiter, up.Id)
	_, joined := a.openOffice(admin, up.Id)
	key := keyOf(first)
	require.Equal(t, key, keyOf(joined))

	// Closed as it was: the kept edit is saved.
	_, said = a.callBack(first, signed(t, officeSecret, map[string]any{"key": key, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	done := a.officeEditByKey(recruiter, up.Id, key)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	keptSaved := done.SavedDocumentId.MustGet()
	assert.Equal(t, kept, a.fileOf(recruiter, keptSaved).Body)

	// The colleague's own changes, sent for the same key afterwards, are not
	// taken for the kept edit's save: the CV they opened was replaced
	// meanwhile, so they are saved over it as it is now, and told as saved.
	theirs := simpleDocx(t, "Mei Tan | the colleague's edit")
	office.serve(theirs, http.StatusOK)
	_, said = a.callBack(joined, signed(t, officeSecret, ready(key, output(key))))
	assert.JSONEq(t, `{"error":0}`, said)
	again := a.officeEditByKey(admin, up.Id, key)
	require.Equal(t, api.OfficeEditStateSaved, again.State, "%v", again.Message)
	saved := again.SavedDocumentId.MustGet()
	assert.NotEqual(t, keptSaved, saved, "not taken for the kept edit's save")
	assert.Equal(t, theirs, a.fileOf(admin, saved).Body, "in the CV as it is now")
	files := a.formattedFiles(admin, c.Id)
	require.Len(t, files, 1, "one CV, never one stranded in the Bin")
	assert.Equal(t, saved, files[0].Id)
	assert.Equal(t, "Mei Tan profile.docx", files[0].FileName)
	assert.Equal(t, http.StatusNotFound, a.fileOf(admin, keptSaved).Status, "the kept edit's save, replaced in turn")
	var held int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM office_edit WHERE document_id = $1 AND kept_docx IS NOT NULL`, up.Id).Scan(&held))
	assert.Zero(t, held, "nothing left kept on the replaced CV")
}

func TestAJoinedEditsChangesAreNeverSavedOverAnotherEditsAndAreToldAsNotSaved(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	up := a.uploadFormatted(recruiter, c.Id, "Arif Rahman profile.docx", agencyCV(t))

	// A kept edit, opened again and joined by a colleague, closed as it was: saved.
	_, editor := a.openOffice(recruiter, up.Id)
	office.serve(simpleDocx(t, "Arif Rahman | kept edit"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 3, "url": output(keyOf(editor))}))
	assert.JSONEq(t, `{"error":0}`, said)
	_, first := a.openOffice(recruiter, up.Id)
	_, joined := a.openOffice(admin, up.Id)
	key := keyOf(first)
	_, said = a.callBack(first, signed(t, officeSecret, map[string]any{"key": key, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	keptSaved := a.officeEditByKey(recruiter, up.Id, key).SavedDocumentId.MustGet()

	// Someone edits that saved CV in an edit of its own, and saves it.
	mine := simpleDocx(t, "Arif Rahman | another edit")
	done := a.saveOfficeEdit(office, recruiter, keptSaved, mine)
	require.Equal(t, api.OfficeEditStateSaved, done.State, "%v", done.Message)
	current := done.SavedDocumentId.MustGet()

	// The colleague's changes come for the first edit: never saved over the
	// other edit's, kept, and their browser is told they were not saved.
	theirs := simpleDocx(t, "Arif Rahman | the colleague's edit")
	office.serve(theirs, http.StatusOK)
	_, said = a.callBack(joined, signed(t, officeSecret, ready(key, output(key))))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEditByKey(admin, up.Id, key)
	assert.Equal(t, api.OfficeEditStateFailed, got.State, "never told as saved")
	assert.Contains(t, got.Message.MustGet(), "it is kept")
	assert.Equal(t, mine, a.fileOf(admin, current).Body, "the other edit stays as it was saved")
	var held []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT kept_docx FROM office_edit WHERE document_id = $1`, up.Id).Scan(&held))
	assert.Equal(t, theirs, held, "kept, never lost")
}

func TestTheBrowserIsToldHowItsOwnEditWentWhenTheCVWasOpenedAgain(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Bea", "lastName": "Lim"})
	up := a.uploadFormatted(recruiter, c.Id, "Bea Lim profile.docx", agencyCV(t))

	opened, editor := a.openOffice(recruiter, up.Id)
	mine := keyOf(editor)
	assert.Equal(t, mine, opened.Key, "the edit's key, to ask how it went")
	_, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": mine, "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)

	// A colleague opens the CV again before the first browser asked.
	theirs, _ := a.openOffice(admin, up.Id)
	require.NotEqual(t, mine, theirs.Key)
	got := a.officeEditByKey(recruiter, up.Id, mine)
	assert.Equal(t, mine, got.Key)
	assert.Equal(t, api.OfficeEditStateUnchanged, got.State, "its own outcome, not the new edit's")
	assert.True(t, got.SavedDocumentId.IsNull())
	now := a.officeEdit(recruiter, up.Id)
	assert.Equal(t, theirs.Key, now.Key)
	assert.Equal(t, api.OfficeEditStateOpen, now.State)
	assert.Equal(t, theirs.Key, a.officeEditByKey(recruiter, up.Id, up.Id+"-000000000000").Key,
		"an edit HyPlug no longer knows: the answer is about another one")
}

func TestAnEditWhoseSaveNeverFinishedDoesNotKeepTheCVShut(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Yusof"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	_, editor := a.openOffice(token, made.DocumentId)
	stuck := keyOf(editor)
	saving := func(ago string) {
		_, err := testutil.Current.Admin.Exec(context.Background(),
			`UPDATE office_edit SET state = 'saving', updated_at = now() - $2::interval WHERE document_id = $1`, made.DocumentId, ago)
		require.NoError(t, err)
	}

	saving("1 minute")
	res := a.request(http.MethodPost, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", token, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeOFFICESAVING, res.Error().Error.Code, "a save in progress is waited for")

	saving("16 minutes") // the server stopped mid-save
	opened, again := a.openOffice(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateOpen, opened.State)
	assert.NotEqual(t, stuck, keyOf(again), "a new edit")
	was := a.officeEditByKey(token, made.DocumentId, stuck)
	assert.Equal(t, api.OfficeEditStateFailed, was.State)
	assert.Contains(t, was.Message.MustGet(), "did not finish")
}
