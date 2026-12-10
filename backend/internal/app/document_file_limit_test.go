package app_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A candidate profile keeps at most 8 files (1.161.0): CVs, formatted CVs and
// reference files together, those the person adding may not see counted too.
func TestAProfileKeepsAtMostEightFiles(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahman"})
	path := "/v1/candidates/" + c.Id + "/documents"
	cv := func(i int) []byte {
		return fmt.Appendf(nil, "Aina Rahman\naina@mail.test\nCurriculum vitae, version %d: finance manager.", i)
	}
	var originals []string
	for i := range 4 {
		res := a.upload(path, token, "original", fmt.Sprintf("Aina CV %d.txt", i), cv(i))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var d api.Document
		res.JSON(&d)
		originals = append(originals, d.Id)
	}
	var formatted []string
	for i := range 3 {
		res := a.upload(path, token, "formatted", fmt.Sprintf("Aina formatted %d.txt", i), cv(10+i))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var d api.Document
		res.JSON(&d)
		formatted = append(formatted, d.Id)
	}
	a.referenceNote(token, c.Id, "reference.txt", []byte("Aina Rahman was a careful finance manager at Contoh Berhad."), nil)
	require.Len(t, a.candidateDocs(token, c.Id, "?references=true"), 8)

	// Full: no ninth file, a reference file included.
	res := a.recordReference(token, c.Id, "another reference.txt", []byte("A second referee says Aina Rahman was reliable."), nil)
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeFILELIMIT, res.Error().Error.Code)
	assert.Contains(t, res.Error().Error.Message, "keeps at most 8")

	// A CV that replaces one still fits: the replaced one goes to the Bin.
	res = a.upload(path, token, "original", "Aina CV new.txt", cv(99), originals[0])
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	// Someone who may not see the reference file is held to the same 8.
	sourcer := tenant.Users[api.RoleSourcer].Token
	assert.Len(t, a.candidateDocs(sourcer, c.Id, "?references=true"), 7, "the reference file is hidden from them")
	res = a.upload(path, sourcer, "original", "Aina CV again.txt", cv(100), originals[1])
	require.Equal(t, http.StatusCreated, res.Status, "a replacement fits for them too: %s", res.Body)

	// A formatted CV replaced goes to the Bin; once another is deleted and its room taken, restoring the first is refused.
	res = a.upload(path, token, "formatted", "Aina formatted new.txt", cv(200), formatted[0])
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+formatted[1], token, nil).Status)
	a.referenceNote(token, c.Id, "second reference.txt", []byte("A second referee says Aina Rahman was reliable."), nil)
	admin := tenant.Users[api.RoleAdmin].Token
	entry := a.binEntryOf(admin, formatted[0])
	require.NotNil(t, entry)
	res = a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", admin, nil)
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Contains(t, res.Error().Error.Message, "at most 8 files")
}
