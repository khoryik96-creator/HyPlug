package app_test

// Formatted CVs edited in the Word-like editor (ONLYOFFICE Docs, 1.78.0): a
// stand-in for the editor serves the edited file, and the editor's calls back
// are signed as it signs them.

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const officeSecret = "office-secret-for-tests-0123456789abcdef"

// fakeOffice stands in for the editor: it serves the edited file at the
// path its link names, and says which links it was asked for.
type fakeOffice struct {
	mu     sync.Mutex
	file   []byte
	status int
	asked  []string
	told   []string      // what it was sent through its command service
	gate   chan struct{} // when set, a fetch waits for it (a save in progress)
	srv    *httptest.Server
}

func newFakeOffice(t *testing.T) *fakeOffice {
	t.Helper()
	f := &fakeOffice{status: http.StatusOK}
	f.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/coauthoring/CommandService.ashx" { // as the editor answers a command it did
			body, _ := io.ReadAll(r.Body)
			f.mu.Lock()
			f.told = append(f.told, string(body))
			f.mu.Unlock()
			_, _ = w.Write([]byte(`{"error":0}`))
			return
		}
		f.mu.Lock()
		gate := f.gate
		f.asked = append(f.asked, r.URL.RequestURI())
		status, file := f.status, f.file
		f.mu.Unlock()
		if gate != nil {
			<-gate
		}
		w.WriteHeader(status)
		_, _ = w.Write(file)
	}))
	t.Cleanup(f.srv.Close)
	return f
}

func (f *fakeOffice) env() map[string]string {
	return map[string]string{"HP_OFFICE_URL": f.srv.URL, "HP_OFFICE_JWT_SECRET": officeSecret}
}

func (f *fakeOffice) serve(file []byte, status int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.file, f.status, f.asked = file, status, nil
}

func (f *fakeOffice) commands() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.told...)
}

func (f *fakeOffice) links() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.asked...)
}

// keyOf is the key the editor knows an edit by.
func keyOf(editor api.OfficeEditor) string {
	return editor.Config["document"].(map[string]any)["key"].(string)
}

// signed is a call back as the editor signs it (the token in the body, for
// five minutes), with secret.
func signed(t *testing.T, secret string, payload map[string]any) []byte {
	t.Helper()
	claims := jwt.MapClaims{"exp": time.Now().Add(5 * time.Minute).Unix()}
	for k, v := range payload {
		claims[k] = v
	}
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString([]byte(secret))
	require.NoError(t, err)
	body := map[string]any{"token": token}
	for k, v := range payload {
		body[k] = v
	}
	data, err := json.Marshal(body)
	require.NoError(t, err)
	return data
}

// raw calls the API as the editor does (no sign-in), at a link it was given.
func (a *testApp) raw(method, link string, body []byte, headers ...string) *httptest.ResponseRecorder {
	a.t.Helper()
	req := httptest.NewRequest(method, link, bytes.NewReader(body))
	for i := 0; i+1 < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	rec := httptest.NewRecorder()
	a.handler.ServeHTTP(rec, req)
	return rec
}

// callBack sends the editor's call back for a document; what the editor is told.
func (a *testApp) callBack(editor api.OfficeEditor, body []byte, headers ...string) (int, string) {
	a.t.Helper()
	rec := a.raw(http.MethodPost, editor.Config["editorConfig"].(map[string]any)["callbackUrl"].(string), body, headers...)
	return rec.Code, strings.TrimSpace(rec.Body.String())
}

func (a *testApp) openOffice(token, documentID string) (api.OfficeEdit, api.OfficeEditor) {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/formatted-cvs/"+documentID+"/office-edit", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.OfficeEdit
	res.JSON(&out)
	return out, out.Editor.MustGet()
}

func (a *testApp) officeEdit(token, documentID string) api.OfficeEdit {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/formatted-cvs/"+documentID+"/office-edit", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.OfficeEdit
	res.JSON(&out)
	return out
}

func (a *testApp) fileOf(token, documentID string) *response {
	a.t.Helper()
	return a.request(http.MethodGet, "/v1/documents/"+documentID+"/file", token, nil)
}

// output is a link to an edited file as the editor sends it: on the site's
// address, under its path there.
func output(key string) string {
	return "https://hire.example.com/office/cache/files/data/" + key + "_7/output.docx/output.docx?md5=Ab-9&expires=1900000000&filename=output.docx"
}

func ready(key, link string) map[string]any {
	return map[string]any{"key": key, "status": 2, "url": link, "users": []any{"usr_1"}}
}

func TestAFormattedCVIsEditedInTheWordEditorAndSavedInItsPlace(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti@example.com"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	original := a.fileOf(token, made.DocumentId).Body

	res := a.request(http.MethodGet, "/v1/formatted-cvs/office-editing", token, nil)
	require.Equal(t, http.StatusOK, res.Status)
	assert.JSONEq(t, `{"enabled":true}`, string(res.Body))

	edit, editor := a.openOffice(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateOpen, edit.State)
	assert.False(t, edit.Blind)
	assert.Equal(t, "/office/web-apps/apps/api/documents/api.js", editor.ScriptUrl, "the editor on this site's own address")
	doc := editor.Config["document"].(map[string]any)
	key := keyOf(editor)
	assert.True(t, strings.HasPrefix(key, made.DocumentId+"-"), "an edit of this document: %s", key)
	_, again := a.openOffice(token, made.DocumentId)
	assert.Equal(t, key, keyOf(again), "opened again while it is edited: edited together")
	assert.Equal(t, "docx", doc["fileType"])
	assert.True(t, strings.HasPrefix(doc["url"].(string), "http://api.test/internal/office/file?t="))
	custom := editor.Config["editorConfig"].(map[string]any)["customization"].(map[string]any)
	assert.Equal(t, false, custom["plugins"], "no plugins: nothing in a CV goes to an outside service")
	assert.Equal(t, false, custom["forcesave"])

	// The configuration is signed as it is given: the editor opens nothing else.
	claims := jwt.MapClaims{}
	_, err := jwt.ParseWithClaims(editor.Config["token"].(string), claims, func(*jwt.Token) (any, error) { return []byte(officeSecret), nil })
	require.NoError(t, err)
	unsigned := map[string]any{}
	for k, v := range editor.Config {
		if k != "token" {
			unsigned[k] = v
		}
	}
	exp, err := claims.GetExpirationTime()
	require.NoError(t, err)
	require.NotNil(t, exp, "taken for a day: a configuration copied from a browser does not open the CV later")
	assert.WithinDuration(t, time.Now().Add(24*time.Hour), exp.Time, time.Minute)
	delete(claims, "exp")
	delete(claims, "iat")
	want, _ := json.Marshal(unsigned)
	got, _ := json.Marshal(map[string]any(claims))
	assert.JSONEq(t, string(want), string(got))

	// The editor fetches the file with the link's token, and only with it.
	file := a.raw(http.MethodGet, doc["url"].(string), nil)
	require.Equal(t, http.StatusOK, file.Code, file.Body.String())
	assert.Equal(t, original, file.Body.Bytes())
	assert.Equal(t, http.StatusForbidden, a.raw(http.MethodGet, "http://api.test/internal/office/file", nil).Code)
	back := editor.Config["editorConfig"].(map[string]any)["callbackUrl"].(string)
	u, err := url.Parse(back)
	require.NoError(t, err)
	assert.Equal(t, http.StatusForbidden, a.raw(http.MethodGet, "http://api.test/internal/office/file?t="+url.QueryEscape(u.Query().Get("t")), nil).Code,
		"the link back is not one to the file")

	code, said := a.callBack(editor, signed(t, officeSecret, map[string]any{"key": key, "status": 1, "users": []any{"usr_1"}}))
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said, "being edited")
	assert.Equal(t, api.OfficeEditStateOpen, a.officeEdit(token, made.DocumentId).State)

	edited := simpleDocx(t, "Siti Aisyah | Finance Manager, edited")
	office.serve(edited, http.StatusOK)
	code, said = a.callBack(editor, signed(t, officeSecret, ready(key, output(key))))
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said)
	assert.Equal(t, []string{"/cache/files/data/" + key + "_7/output.docx/output.docx?md5=Ab-9&expires=1900000000&filename=output.docx"},
		office.links(), "fetched from the editor's own address, with its link's path and signature")

	done := a.officeEdit(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateSaved, done.State)
	saved := done.SavedDocumentId.MustGet()
	assert.NotEqual(t, made.DocumentId, saved)
	assert.Equal(t, edited, a.fileOf(token, saved).Body, "the edited file, in its place")
	assert.Equal(t, http.StatusNotFound, a.fileOf(token, made.DocumentId).Status, "the one it was opened from is in the Bin")
	var blind, salary bool
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT blind, include_salary FROM formatted_cv WHERE document_id = $1`, saved).Scan(&blind, &salary))
	assert.False(t, blind || salary)
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE entity_id = $1 AND action = 'cv.edited' AND changes->>'documentId' = $2`, c.Id, saved).Scan(&audited))
	assert.Equal(t, 1, audited)

	code, said = a.callBack(editor, signed(t, officeSecret, ready(key, output(key))))
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said, "said again: saved once")
	assert.Equal(t, saved, a.officeEdit(token, made.DocumentId).SavedDocumentId.MustGet())
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPost, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", token, nil).Status,
		"the one replaced is not opened again")

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/formatted-cvs/"+saved+"/office-edit", tenant.Users[api.RoleViewer].Token, nil).Status)
	stranger := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPost, "/v1/formatted-cvs/"+saved+"/office-edit", stranger, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", stranger, nil).Status)
}

func TestABlindCVEditedToShowTheCandidateIsNotSavedAndTheEditIsKept(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti@example.com"})
	made, _ := a.formatCv(token, c.Id, map[string]any{"blind": true}, http.StatusCreated)
	original := a.fileOf(token, made.DocumentId).Body
	_, editor := a.openOffice(token, made.DocumentId)
	first := keyOf(editor)

	leaked := simpleDocx(t, "Senior Accountant. Reach me at siti@example.com")
	office.serve(leaked, http.StatusOK)
	code, said := a.callBack(editor, signed(t, officeSecret, ready(first, output(first))))
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said, "kept by HyPlug: the editor may let it go")
	got := a.officeEdit(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateRefused, got.State)
	assert.True(t, got.Blind)
	assert.Contains(t, got.Message.MustGet(), "would show the candidate's email")
	assert.Equal(t, original, a.fileOf(token, made.DocumentId).Body, "the blind CV stays as it was")

	again, editor := a.openOffice(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateOpen, again.State, "opened again to fix it")
	assert.True(t, again.Message.IsNull())
	assert.NotEqual(t, first, keyOf(editor), "a new edit, with what was kept")
	file := a.raw(http.MethodGet, editor.Config["document"].(map[string]any)["url"].(string), nil)
	require.Equal(t, http.StatusOK, file.Code)
	assert.Equal(t, leaked, file.Body.Bytes(), "the edit kept, to take the email out")

	_, said = a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 4}))
	assert.JSONEq(t, `{"error":0}`, said)
	got = a.officeEdit(token, made.DocumentId)
	assert.Equal(t, api.OfficeEditStateRefused, got.State, "closed without fixing it: still not saved")
	assert.Contains(t, got.Message.MustGet(), "still not saved")

	_, editor = a.openOffice(token, made.DocumentId)
	fixed := simpleDocx(t, "Candidate | Senior Accountant")
	office.serve(fixed, http.StatusOK)
	_, said = a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	saved := a.officeEdit(token, made.DocumentId).SavedDocumentId.MustGet()
	assert.Equal(t, fixed, a.fileOf(token, saved).Body)
	var blind, kept bool
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT blind FROM formatted_cv WHERE document_id = $1`, saved).Scan(&blind))
	assert.True(t, blind, "still a blind CV: checked again whenever it is edited")
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT kept_docx IS NOT NULL FROM office_edit WHERE document_id = $1`, made.DocumentId).Scan(&kept))
	assert.False(t, kept, "saved: nothing kept")
}

func TestASalaryCVIsEditedOnlyByThoseWhoMaySeeSalariesAndStaysOne(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer].Token
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/candidates/"+c.Id+"/compensation", recruiter.Token, map[string]any{
		"expectedVersion": 0, "currentSalary": map[string]any{"amount": "8500", "currency": "MYR", "period": "month"}, "expectedSalary": nil,
	}).Status)
	made, _ := a.formatCv(recruiter.Token, c.Id, map[string]any{"includeSalary": true}, http.StatusCreated)

	res := a.request(http.MethodPost, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", sourcer, nil)
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	_, editor := a.openOffice(recruiter.Token, made.DocumentId)
	assert.Contains(t, a.seen(tenant.Users[api.RoleOwner].Token, recruiter.ID), "cv:"+c.Id, "opening it shows the salary")

	office.serve(simpleDocx(t, "Siti Aisyah | Current salary: MYR 8,500 a month"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	assert.JSONEq(t, `{"error":0}`, said)
	saved := a.officeEdit(recruiter.Token, made.DocumentId).SavedDocumentId.MustGet()
	assert.Equal(t, http.StatusForbidden, a.fileOf(sourcer, saved).Status, "still a CV with the salary")
}

func TestTheWordEditorsCallsAreRefusedUnlessSignedForTheirDocument(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	other, _ := a.formatCv(token, c.Id, map[string]any{"showContact": true}, http.StatusCreated)
	_, otherEditor := a.openOffice(token, other.DocumentId)
	_, editor := a.openOffice(token, made.DocumentId)
	key := keyOf(editor)
	office.serve(simpleDocx(t, "edited"), http.StatusOK)
	payload := ready(key, output(key))

	unsigned, _ := json.Marshal(payload)
	for name, body := range map[string][]byte{
		"unsigned":                unsigned,
		"signed with another key": signed(t, "not-the-office-secret-0123456789abcdef", payload),
		"for another document":    signed(t, officeSecret, ready(keyOf(otherEditor), output(keyOf(otherEditor)))),
		"for an earlier edit":     signed(t, officeSecret, ready(made.DocumentId, output(made.DocumentId))),
	} {
		code, said := a.callBack(editor, body)
		assert.Equal(t, http.StatusForbidden, code, name)
		assert.JSONEq(t, `{"error":1}`, said, name)
	}
	assert.Empty(t, office.links(), "nothing fetched")
	assert.Equal(t, api.OfficeEditStateOpen, a.officeEdit(token, made.DocumentId).State)

	// Signed in the header instead (under "payload"), as the editor may: taken.
	header, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"exp": time.Now().Add(time.Minute).Unix(), "payload": map[string]any{"key": key, "status": 4}}).SignedString([]byte(officeSecret))
	require.NoError(t, err)
	code, said := a.callBack(editor, []byte(`{"key":"`+key+`","status":2,"url":"https://evil.example/x"}`), "Authorization", "Bearer "+header)
	assert.Equal(t, http.StatusOK, code)
	assert.JSONEq(t, `{"error":0}`, said)
	assert.Equal(t, api.OfficeEditStateUnchanged, a.officeEdit(token, made.DocumentId).State, "what is signed counts, not the body")
	assert.Empty(t, office.links())
}

func TestTheEditedFileIsFetchedOnlyFromTheEditor(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	_, editor := a.openOffice(token, made.DocumentId)
	key := keyOf(editor)

	for _, link := range []string{"https://evil.example/latest/meta-data/", "https://hire.example.com/office/cache/files/../../internal/x"} {
		office.serve(simpleDocx(t, "edited"), http.StatusOK)
		_, said := a.callBack(editor, signed(t, officeSecret, ready(key, link)))
		assert.JSONEq(t, `{"error":1}`, said, link)
		assert.Empty(t, office.links(), "not one of the editor's files: nothing fetched (%s)", link)
		got := a.officeEdit(token, made.DocumentId)
		assert.Equal(t, api.OfficeEditStateFailed, got.State)
		assert.Contains(t, got.Message.MustGet(), "could not be fetched")
	}

	office.serve([]byte("<html>not a Word file</html>"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(key, output(key))))
	assert.JSONEq(t, `{"error":1}`, said)
	office.serve(nil, http.StatusForbidden)
	_, said = a.callBack(editor, signed(t, officeSecret, ready(key, output(key))))
	assert.JSONEq(t, `{"error":1}`, said)

	// Another host in the link: the file is still fetched from the editor.
	office.serve(simpleDocx(t, "edited"), http.StatusOK)
	_, said = a.callBack(editor, signed(t, officeSecret, ready(key, "https://evil.example/cache/files/data/"+key+"_1/output.docx?md5=x&expires=1")))
	assert.JSONEq(t, `{"error":0}`, said)
	assert.Equal(t, []string{"/cache/files/data/" + key + "_1/output.docx?md5=x&expires=1"}, office.links())
	assert.Equal(t, api.OfficeEditStateSaved, a.officeEdit(token, made.DocumentId).State)

	saved := a.officeEdit(token, made.DocumentId).SavedDocumentId.MustGet()
	_, editor = a.openOffice(token, saved)
	_, said = a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 3}))
	assert.JSONEq(t, `{"error":0}`, said, "the editor could not save, and sent nothing")
	assert.Equal(t, api.OfficeEditStateFailed, a.officeEdit(token, saved).State)

	// The editor's own copy of an edit it could not save is kept, never let go.
	_, editor = a.openOffice(token, saved)
	troubled := simpleDocx(t, "edited, then the editor had trouble")
	office.serve(troubled, http.StatusOK)
	_, said = a.callBack(editor, signed(t, officeSecret, map[string]any{"key": keyOf(editor), "status": 3, "url": output(keyOf(editor))}))
	assert.JSONEq(t, `{"error":0}`, said)
	got := a.officeEdit(token, saved)
	assert.Equal(t, api.OfficeEditStateFailed, got.State)
	assert.Contains(t, got.Message.MustGet(), "it is kept")
	_, editor = a.openOffice(token, saved)
	assert.Equal(t, troubled, a.raw(http.MethodGet, editor.Config["document"].(map[string]any)["url"].(string), nil).Body.Bytes(), "opened again as it was left")

	// A link that is not quite a path to its files never brings the server down.
	office.serve(simpleDocx(t, "edited"), http.StatusOK)
	_, said = a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), "https://hire.example.com/office/cache/fil%65s/data/x/output.docx")))
	assert.JSONEq(t, `{"error":1}`, said)
}

func TestWithoutTheWordEditorFormattedCVsAreEditedOnTheirPage(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)

	res := a.request(http.MethodGet, "/v1/formatted-cvs/office-editing", token, nil)
	assert.JSONEq(t, `{"enabled":false}`, string(res.Body))
	res = a.request(http.MethodPost, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", token, nil)
	assert.Equal(t, api.ErrorCodeOFFICEOFF, res.Error().Error.Code)
	assert.Equal(t, http.StatusNotFound, a.raw(http.MethodGet, "http://api.test/internal/office/file?t=x", nil).Code)
	assert.Equal(t, http.StatusNotFound, a.raw(http.MethodPost, "http://api.test/internal/office/callback?t=x", []byte("{}")).Code)

	office := newFakeOffice(t)
	on := newTestApp(t, office.env())
	res = on.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.docx", minimalDOCX(t))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var sent api.Document
	res.JSON(&sent)
	res = on.request(http.MethodPost, "/v1/formatted-cvs/"+sent.Id+"/office-edit", token, nil)
	assert.Equal(t, api.ErrorCodeOFFICENOTEDITABLE, res.Error().Error.Code, "only a formatted CV HyPlug made")
}
