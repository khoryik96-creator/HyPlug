package app_test

// Edits of one CV in the Word-like editor over time: each has its own key, a
// late word about an earlier one never changes or loses the current one, a
// new edit waits while one is being saved, and the person who changed it is
// the one recorded.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAnEditNeverTakesAnotherForItselfNorLosesIt(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)

	_, first := a.openOffice(token, made.DocumentId)
	_, said := a.callBack(first, signed(t, officeSecret, map[string]any{"key": keyOf(first), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	_, second := a.openOffice(token, made.DocumentId)
	require.NotEqual(t, keyOf(first), keyOf(second), "the first edit ended: a new one")

	// The first edit's file comes late (its tab was left open): saved, as it
	// is, as the first edit's outcome; the second edit goes on as it is.
	byFirst := simpleDocx(t, "edited in the first tab")
	office.serve(byFirst, http.StatusOK)
	_, said = a.callBack(first, signed(t, officeSecret, ready(keyOf(first), output(keyOf(first)))))
	assert.JSONEq(t, `{"error":0}`, said)
	firstDone := a.officeEditByKey(token, made.DocumentId, keyOf(first))
	require.Equal(t, api.OfficeEditStateSaved, firstDone.State, "%v", firstDone.Message)
	saved := firstDone.SavedDocumentId.MustGet()
	assert.Equal(t, byFirst, a.fileOf(token, saved).Body)
	assert.Equal(t, api.OfficeEditStateOpen, a.officeEdit(token, made.DocumentId).State, "the second edit is still open")

	// The first edit's "closed unchanged" said again: the outcome stays.
	_, said = a.callBack(first, signed(t, officeSecret, map[string]any{"key": keyOf(first), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	assert.Equal(t, api.OfficeEditStateSaved, a.officeEditByKey(token, made.DocumentId, keyOf(first)).State)

	// The second edit's file: not taken for the first (already saved), and not
	// lost: kept, since the CV it was opened from was replaced meanwhile.
	bySecond := simpleDocx(t, "edited in the second tab")
	office.serve(bySecond, http.StatusOK)
	_, said = a.callBack(second, signed(t, officeSecret, ready(keyOf(second), output(keyOf(second)))))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEdit(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateFailed, got.State)
	assert.Contains(t, got.Message.MustGet(), "replaced while it was edited")
	var kept []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT kept_docx FROM office_edit WHERE document_id = $1`, made.DocumentId).Scan(&kept))
	assert.Equal(t, bySecond, kept)
}

func TestANewEditWaitsWhileTheLastIsSaved(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	_, editor := a.openOffice(token, made.DocumentId)

	gate := make(chan struct{})
	office.serve(simpleDocx(t, "edited"), http.StatusOK)
	office.mu.Lock()
	office.gate = gate
	office.mu.Unlock()
	done := make(chan string, 1)
	go func() {
		_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
		done <- said
	}()
	require.Eventually(t, func() bool { return len(office.links()) == 1 }, 5*time.Second, 10*time.Millisecond, "the file is being fetched")

	res := a.request(http.MethodPost, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", token, nil)
	assert.Equal(t, api.ErrorCodeOFFICESAVING, res.Error().Error.Code, "never the same key again once the editor saves it")
	assert.Equal(t, api.OfficeEditStateOpen, a.officeEdit(token, made.DocumentId).State, "shown as still open: the page waits on")

	close(gate)
	assert.JSONEq(t, `{"error":0}`, <-done)
	assert.Equal(t, api.OfficeEditStateSaved, a.officeEdit(token, made.DocumentId).State)
}

func TestThePersonWhoChangedItIsRecorded(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	c := a.createCandidate(owner.Token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(owner.Token, c.Id, map[string]any{}, http.StatusCreated)
	_, editor := a.openOffice(owner.Token, made.DocumentId)
	_, _ = a.openOffice(recruiter.Token, made.DocumentId) // only looked, last

	office.serve(simpleDocx(t, "edited by the owner"), http.StatusOK)
	payload := ready(keyOf(editor), output(keyOf(editor)))
	payload["users"] = []any{owner.ID}
	_, said := a.callBack(editor, signed(t, officeSecret, payload))
	assert.JSONEq(t, `{"error":0}`, said)
	saved := a.officeEdit(owner.Token, made.DocumentId).SavedDocumentId.MustGet()
	var createdBy, editedBy string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT created_by FROM document WHERE id = $1`, saved).Scan(&createdBy))
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes->>'editedBy' FROM audit_log WHERE action = 'cv.edited' AND changes->>'documentId' = $1`, saved).Scan(&editedBy))
	assert.Equal(t, owner.ID, createdBy, "the editor says who changed it, not whoever opened it last")
	assert.Equal(t, owner.ID, editedBy)
}

func TestTheEditorsCallsMustExpire(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	_, editor := a.openOffice(token, made.DocumentId)

	for name, exp := range map[string]any{"no expiry": nil, "expired": time.Now().Add(-time.Minute).Unix()} {
		claims := jwt.MapClaims{"key": keyOf(editor), "status": 4}
		if exp != nil {
			claims["exp"] = exp
		}
		tok, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(officeSecret))
		require.NoError(t, err)
		code, said := a.callBack(editor, []byte(`{"token":"`+tok+`"}`))
		assert.Equal(t, http.StatusForbidden, code, name)
		assert.JSONEq(t, `{"error":1}`, said, name)
	}
	assert.Equal(t, api.OfficeEditStateOpen, a.officeEdit(token, made.DocumentId).State)
}
