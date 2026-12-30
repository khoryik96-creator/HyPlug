package app_test

// Tagging a candidate's CVs (1.228.0): one is the main CV, shown first; a CV
// uploaded as the candidate's own can be tagged formatted (and back), within
// the CV limits, and a CV the candidate sent is never deleted, even tagged
// formatted. Made-up files only.

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestTaggingCVs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	path := "/v1/candidates/" + c.Id + "/documents"
	upload := func(source, name string) api.Document {
		res := a.upload(path, token, source, name, docxSaying(t, name))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var d api.Document
		res.JSON(&d)
		return d
	}
	tag := func(id string, body map[string]any) (*response, api.Document) {
		res := a.request(http.MethodPatch, "/v1/documents/"+id, token, body)
		var d api.Document
		if res.Status == http.StatusOK {
			res.JSON(&d)
		}
		return res, d
	}
	list := func() map[string]api.Document {
		res := a.request(http.MethodGet, path, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var l api.DocumentList
		res.JSON(&l)
		out := map[string]api.Document{}
		for _, d := range l.Items {
			out[d.Id] = d
		}
		return out
	}

	cv := upload("original", "Aina CV.docx")
	older := upload("linkedin", "Aina LinkedIn.docx")
	sentFormatted := upload("original", "Aina - Agency CV.docx") // a formatted CV uploaded as their own
	assert.True(t, cv.Main, "the first of their own (first_cv_main_test.go)")
	assert.False(t, older.Main)
	assert.Equal(t, api.DocumentSourceOriginal, cv.UploadedAs)

	// The main CV: one a candidate.
	res, d := tag(older.Id, map[string]any{"main": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, d.Main)
	_, _ = tag(cv.Id, map[string]any{"main": true})
	docs := list()
	assert.True(t, docs[cv.Id].Main)
	assert.False(t, docs[older.Id].Main, "the one that was main no longer is")
	res, d = tag(cv.Id, map[string]any{"main": false})
	require.Equal(t, http.StatusOK, res.Status)
	assert.False(t, d.Main)
	assert.False(t, list()[cv.Id].Main, "none: the newest they sent is shown")

	// Their own CV tagged formatted: formatted now, still theirs to keep.
	res, d = tag(sentFormatted.Id, map[string]any{"source": "formatted", "main": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, api.DocumentSourceFormatted, d.Source)
	assert.Equal(t, api.DocumentSourceOriginal, d.UploadedAs, "what it was when added")
	assert.True(t, d.Main, "a formatted CV can be the main one")
	del := a.request(http.MethodDelete, "/v1/documents/"+sentFormatted.Id, token, nil)
	assert.Equal(t, http.StatusConflict, del.Status, "a CV the candidate sent is kept: %s", del.Body)
	assert.Equal(t, api.ErrorCodeDOCUMENTNOTDELETABLE, del.Error().Error.Code)
	res, d = tag(sentFormatted.Id, map[string]any{"source": "original"})
	require.Equal(t, http.StatusOK, res.Status)
	assert.Equal(t, api.DocumentSourceOriginal, d.Source)
	assert.Equal(t, api.DocumentSourceOriginal, d.UploadedAs)

	// A formatted CV uploaded as such, tagged theirs and back: deletable again.
	agency := upload("formatted", "Aina - Hyppies CV.docx")
	_, d = tag(agency.Id, map[string]any{"source": "other"})
	assert.Equal(t, api.DocumentSourceFormatted, d.UploadedAs)
	_, _ = tag(agency.Id, map[string]any{"source": "formatted"})
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+agency.Id, token, nil).Status)

	// The limits hold: 4 of their own at most.
	upload("formatted", "Aina - Hyppies CV 2.docx")
	upload("original", "Aina CV 2025.docx")
	res, _ = tag(list()[cv.Id].Id, map[string]any{"source": "jobstreet"}) // own to own: no slot taken
	require.Equal(t, http.StatusOK, res.Status)
	formatted := upload("formatted", "Aina - Hyppies CV 3.docx")
	res, _ = tag(formatted.Id, map[string]any{"source": "original"})
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeDOCUMENTLIMIT, res.Error().Error.Code)
	assert.Equal(t, api.DocumentSourceFormatted, list()[formatted.Id].Source, "left as it was")

	// The main CV moved to the Bin is main no more, and is not found to tag.
	_, _ = tag(cv.Id, map[string]any{"main": true})
	require.Equal(t, http.StatusCreated, a.request(http.MethodPost, "/v1/bin", tenant.Users[api.RoleAdmin].Token, map[string]any{"kind": "document", "id": cv.Id}).Status)
	assert.Equal(t, "false", adminText(t, `SELECT is_main::text FROM document WHERE id = $1`, cv.Id))
	res, _ = tag(cv.Id, map[string]any{"main": true})
	assert.Equal(t, http.StatusNotFound, res.Status)

	// Asking nothing, or something no CV is, is refused; a viewer may not tag.
	res, _ = tag(older.Id, map[string]any{})
	assert.Equal(t, http.StatusBadRequest, res.Status)
	res, _ = tag(older.Id, map[string]any{"source": "reference"})
	assert.Equal(t, http.StatusBadRequest, res.Status)
	viewer := a.request(http.MethodPatch, "/v1/documents/"+older.Id, tenant.Users[api.RoleViewer].Token, map[string]any{"main": true})
	assert.Equal(t, http.StatusForbidden, viewer.Status)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPatch, "/v1/documents/"+older.Id, other, map[string]any{"main": true}).Status)

	assert.Equal(t, "original|formatted", adminText(t, `SELECT changes->'source'->>'from' || '|' || (changes->'source'->>'to')
		FROM audit_log WHERE tenant_id = $1 AND action = 'document.tagged' AND entity_id = $2 ORDER BY created_at LIMIT 1`, tenant.ID, sentFormatted.Id))
}

// Two candidates merged, each with a main CV: the kept one's stays main, the
// other's comes over as a CV like any other (one main CV a candidate).
func TestMergingKeepsOneMainCV(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	main := func(c api.Candidate, name string) string {
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", name, docxSaying(t, name))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var d api.Document
		res.JSON(&d)
		require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+d.Id, token, map[string]any{"main": true}).Status)
		return d.Id
	}
	keep := a.createCandidate(token, map[string]any{"firstName": "Hafiz", "email": "hafiz@example.test"})
	dup := a.createCandidate(token, map[string]any{"firstName": "Hafiz", "email": "hafiz.o@example.test"})
	kept, moved := main(keep, "Hafiz CV.docx"), main(dup, "Hafiz CV 2024.docx")
	res := a.mergeInto(token, keep, dup.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "true|false", adminText(t, `SELECT (SELECT is_main::text FROM document WHERE id = $1) || '|' || (SELECT is_main::text FROM document WHERE id = $2)`, kept, moved))
}

// A formatted CV made with the salary stays formatted, and only those who may
// see salaries tag it at all: as the candidate's own it would lose its
// protection (opened by all, read by search and matching).
func TestASalaryCVStaysFormatted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	c := a.withSalary(recruiter, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti.tags@example.com"})
	res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/formatted-cvs", recruiter, map[string]any{"includeSalary": true})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var withPay api.FormattedCv
	res.JSON(&withPay)

	res = a.request(http.MethodPatch, "/v1/documents/"+withPay.DocumentId, recruiter, map[string]any{"source": "original"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, "formatted", adminText(t, `SELECT source FROM document WHERE id = $1`, withPay.DocumentId))
	assert.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/documents/"+withPay.DocumentId, recruiter, map[string]any{"main": true}).Status,
		"one who may see salaries may make it the main CV")
	res = a.request(http.MethodPatch, "/v1/documents/"+withPay.DocumentId, tenant.Users[api.RoleSourcer].Token, map[string]any{"main": false})
	assert.Equal(t, http.StatusForbidden, res.Status, "a role that may not see salaries does not tag it: %s", res.Body)
}

// Several CVs made the main one at the same moment: one wins, none fails.
func TestMainCVsTaggedAtOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Mei"})
	var ids []string
	for _, name := range []string{"Mei CV.docx", "Mei CV 2025.docx", "Mei LinkedIn.docx"} {
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", name, docxSaying(t, name))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var d api.Document
		res.JSON(&d)
		ids = append(ids, d.Id)
	}
	for round := 0; round < 5; round++ {
		statuses := make(chan int, len(ids))
		for _, id := range ids {
			go func() {
				statuses <- a.request(http.MethodPatch, "/v1/documents/"+id, token, map[string]any{"main": true}).Status
			}()
		}
		for range ids {
			assert.Equal(t, http.StatusOK, <-statuses)
		}
		assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM document WHERE candidate_id = $1 AND is_main`, c.Id))
	}
}
