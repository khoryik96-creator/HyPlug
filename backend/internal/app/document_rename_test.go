package app_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/golang-jwt/jwt/v5"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAFormattedCVIsRenamedAndABlindOneNeverShowsTheCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti@example.com", "phone": "+60 12 345 6789"})
	formatted, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	rename := func(tok, id, name string) *response {
		return a.request(http.MethodPut, "/v1/formatted-cvs/"+id+"/name", tok, map[string]any{"fileName": name})
	}

	res := rename(token, formatted.DocumentId, "  For ACME / Siti Aisyah ")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.FormattedCvName
	res.JSON(&got)
	assert.Equal(t, "For ACME Siti Aisyah.docx", got.FileName, "a name, never a path, and still a Word file")
	var doc api.Document
	a.request(http.MethodGet, "/v1/documents/"+formatted.DocumentId, token, nil).JSON(&doc)
	assert.Equal(t, "For ACME Siti Aisyah.docx", doc.FileName)
	file := a.request(http.MethodGet, "/v1/documents/"+formatted.DocumentId+"/file", token, nil)
	assert.Contains(t, file.Header.Get("Content-Disposition"), "Aisyah.docx", "downloaded under its new name")
	entry := auditEntryOf(t, a.auditLog(tenant.Users[api.RoleOwner].Token, "?limit=200"), "document.renamed", formatted.DocumentId)
	assert.Equal(t, "For ACME Siti Aisyah.docx", entry.Changes["to"])
	assert.NotEmpty(t, entry.Changes["from"], "the name it had")

	assert.Equal(t, http.StatusBadRequest, rename(token, formatted.DocumentId, " .docx ").Status, "a name is needed")
	assert.Equal(t, http.StatusForbidden, rename(tenant.Users[api.RoleViewer].Token, formatted.DocumentId, "Mine").Status)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, rename(other, formatted.DocumentId, "Mine").Status, "another company's CV")

	up := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.txt", []byte("Siti Aisyah\nAuditor"))
	require.Equal(t, http.StatusCreated, up.Status, "%s", up.Body)
	var own api.Document
	up.JSON(&own)
	res = rename(token, own.Id, "Renamed")
	assert.Equal(t, api.ErrorCodeCVNOTRENAMABLE, res.Error().Error.Code, "the candidate's own CV keeps its name")

	blind, _ := a.formatCv(token, c.Id, map[string]any{"blind": true}, http.StatusCreated)
	for name, kind := range map[string]string{"Shortlist - Siti Aisyah": "name", "Shortlist - siti@example.com": "email", "Shortlist 012-345 6789": "phone",
		"siti_aisyah": "name", "SitiAisyah": "name", "Shortlist - aisyah": "name"} {
		res = rename(token, blind.DocumentId, name)
		require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeCVNOTBLIND, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, kind)
	}
	res = rename(token, blind.DocumentId, "Shortlist - Senior Auditor for ACME")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	a.request(http.MethodGet, "/v1/documents/"+blind.DocumentId, token, nil).JSON(&doc)
	assert.Equal(t, "Shortlist - Senior Auditor for ACME (Blinded).docx", doc.FileName, "still told apart as blind")
	res = rename(token, formatted.DocumentId, "For ACME (Blinded)")
	res.JSON(&got)
	assert.Equal(t, "For ACME.docx", got.FileName, "a named CV never passes for a blind one")

	// A formatted CV uploaded as another kind of file keeps its own extension.
	pdf := a.upload("/v1/candidates/"+c.Id+"/documents", token, "formatted", "Siti formatted.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, pdf.Status, "%s", pdf.Body)
	var uploaded api.Document
	pdf.JSON(&uploaded)
	res = rename(token, uploaded.Id, "Siti for ACME")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	assert.Equal(t, "Siti for ACME.pdf", got.FileName)
}

func TestARenamedCVStudioCVKeepsItsNameWhenEditedOnThePage(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, false, studioContent("Accountant with **audit** experience."))
	res := a.request(http.MethodPut, "/v1/formatted-cvs/"+run.DocumentId.MustGet()+"/name", token, map[string]any{"fileName": "Siti for ACME"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	// The page editor shows it, and saves an edit under it (not the name it was made with).
	assert.Equal(t, "Siti for ACME.docx", a.studioContent(token, run.Id).FileName)
	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{
		"version": 1, "cv": studioContent("Accountant who led **3 audits** a year."), "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	job := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, "Candidate | 3 audits"), ""))
	saved := a.studioContent(token, run.Id)
	require.NotEqual(t, run.DocumentId.MustGet(), saved.DocumentId, "saved as a new file")
	var doc api.Document
	a.request(http.MethodGet, "/v1/documents/"+saved.DocumentId, token, nil).JSON(&doc)
	assert.Equal(t, "Siti for ACME.docx", doc.FileName, "the saved edit keeps the new name")

	// The copy that edit replaced (in the Bin) is never renamed: the name would be lost on it.
	res = a.request(http.MethodPut, "/v1/formatted-cvs/"+run.DocumentId.MustGet()+"/name", token, map[string]any{"fileName": "Too late"})
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
}

func TestACVRenamedWhileOpenInTheWordEditorGetsItsNewTitleThereToo(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, c.Id, map[string]any{}, http.StatusCreated)
	rename := func(name string) {
		res := a.request(http.MethodPut, "/v1/formatted-cvs/"+made.DocumentId+"/name", token, map[string]any{"fileName": name})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	rename("Not open yet")
	assert.Empty(t, office.commands(), "nothing to tell an editor that does not have it open")

	_, editor := a.openOffice(token, made.DocumentId)
	rename("Siti for ACME")
	require.Len(t, office.commands(), 1)
	var sent struct {
		C     string            `json:"c"`
		Key   string            `json:"key"`
		Meta  map[string]string `json:"meta"`
		Token string            `json:"token"`
	}
	require.NoError(t, json.Unmarshal([]byte(office.commands()[0]), &sent))
	assert.Equal(t, "meta", sent.C)
	assert.Equal(t, keyOf(editor), sent.Key, "the edit it has open")
	assert.Equal(t, "Siti for ACME.docx", sent.Meta["title"])
	claims := jwt.MapClaims{}
	_, err := jwt.ParseWithClaims(sent.Token, claims, func(*jwt.Token) (any, error) { return []byte(officeSecret), nil })
	require.NoError(t, err, "signed with the secret the editor shares")
	assert.Equal(t, "meta", claims["c"])
}
