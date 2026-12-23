package app_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// studioContent is an invented CV in CV Studio's structure.
func studioContent(summary string) map[string]any {
	return map[string]any{
		"candidate":       map[string]any{"name": "SITI AISYAH", "current_position": "Senior Accountant", "current_company": "Contoh Berhad", "notice_period": "1 month"},
		"summary_bullets": []any{summary},
		"work_experiences": []any{map[string]any{"date_range": "2021 to Present", "company": "Contoh Berhad", "roles": []any{
			map[string]any{"title": "Senior Accountant", "bullets": []any{"Closed the books monthly.", "Sub point under it."}},
		}}},
		"education": []any{}, "certifications": []any{"ACCA"}, "skills": []any{},
	}
}

// formattedForEditing makes a CV Studio formatted CV, kept with what it says
// (content nil: one made before HyPlug kept it).
func formattedForEditing(t *testing.T, a *testApp, aiConn *pgx.Conn, token, candidateID string, blind bool, content map[string]any) api.StudioCv {
	t.Helper()
	return formattedSaying(t, a, aiConn, token, candidateID, blind, content, "Candidate | Senior Accountant")
}

// formattedSaying is formattedForEditing with what the Word file says.
func formattedSaying(t *testing.T, a *testApp, aiConn *pgx.Conn, token, candidateID string, blind bool, content map[string]any, text string) api.StudioCv {
	t.Helper()
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "original", "cv.docx", minimalDOCX(t))
	sourceID := ""
	if res.Status == http.StatusConflict { // the same CV, formatted again
		sourceID, _ = (*res.Error().Error.Details)["existingDocumentId"].(string)
	} else {
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var cv api.Document
		res.JSON(&cv)
		sourceID = cv.Id
	}
	require.NotEmpty(t, sourceID)
	res = a.request(http.MethodPost, "/v1/candidates/"+candidateID+"/studio-cvs", token, map[string]any{"documentId": sourceID, "blind": blind})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var run api.StudioCv
	res.JSON(&run)
	result := studioResult(run.Id, simpleDocx(t, text), "")
	if content != nil {
		result.Cv = nullable.NewNullableWithValue(content)
		result.BulletLevels = &[]api.StudioCvBulletLevel{{Text: "sub point under it.", Level: 1}}
	}
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "studioCvId", run.Id), api.JobKindCvStudioFormatted, result)
	for _, r := range a.studioCvs(token, candidateID) {
		if r.Id == run.Id {
			require.Equal(t, api.StudioCvStatusDone, r.Status)
			return r
		}
	}
	t.Fatal("the run is not listed")
	return api.StudioCv{}
}

func (a *testApp) studioContent(token, id string) api.StudioCvContent {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/studio-cvs/"+id+"/content", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.StudioCvContent
	res.JSON(&out)
	return out
}

// rendered answers a cv.render_studio job (its save, as sent).
func rendered(t *testing.T, job claimedJob, docx []byte, reason string) api.CvStudioRenderedJob {
	t.Helper()
	var asked api.CvRenderStudioJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	r := api.CvStudioRenderedJob{StudioCvId: asked.StudioCvId, Version: asked.Version, SavedAt: asked.SavedAt,
		DocxBase64: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string]()}
	if docx != nil {
		r.DocxBase64 = nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(docx))
	}
	if reason != "" {
		r.Error = nullable.NewNullableWithValue(reason)
	}
	return r
}

func aiConnection(t *testing.T) *pgx.Conn {
	t.Helper()
	conn, err := pgx.Connect(context.Background(), testutil.Current.AIURL)
	require.NoError(t, err)
	t.Cleanup(func() { _ = conn.Close(context.Background()) })
	return conn
}

func TestAFormattedCVIsEditedOnThePageAndSavedInItsPlace(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, false, studioContent("Accountant with **audit** experience."))
	assert.True(t, run.Editable, "what it says is kept")

	got := a.studioContent(token, run.Id)
	assert.Equal(t, 1, got.Version)
	assert.Equal(t, run.DocumentId.MustGet(), got.DocumentId)
	assert.Equal(t, []any{"Accountant with **audit** experience."}, got.Cv["summary_bullets"])
	assert.Equal(t, []api.StudioCvBulletLevel{{Text: "sub point under it.", Level: 1}}, got.BulletLevels)
	assert.False(t, got.Saving)
	assert.False(t, got.Error.IsSpecified() && !got.Error.IsNull())

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/studio-cvs/"+run.Id+"/content", tenant.Users[api.RoleViewer].Token, nil).Status)
	stranger := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/studio-cvs/"+run.Id+"/content", stranger, nil).Status)

	edit := studioContent("Accountant who led **3 audits** a year.")
	res := a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{
		"version": 1, "cv": edit, "bulletLevels": []any{map[string]any{"text": "  Sub   Point under it. ", "level": 2}, map[string]any{"text": "top", "level": 0}},
	})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var saving api.StudioCvContent
	res.JSON(&saving)
	assert.True(t, saving.Saving)
	assert.Equal(t, []any{"Accountant who led **3 audits** a year."}, saving.Cv["summary_bullets"], "the edit is what the page shows meanwhile")

	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	assert.Equal(t, api.ErrorCodeSTUDIOCVSAVING, res.Error().Error.Code, "one edit at a time")

	job := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	require.Equal(t, string(api.JobKindCvRenderStudio), job.Kind)
	var payload api.CvRenderStudioJob
	require.NoError(t, json.Unmarshal(job.Payload, &payload))
	assert.Equal(t, 1, payload.Version)
	assert.Equal(t, []any{"Accountant who led **3 audits** a year."}, payload.Cv["summary_bullets"])
	assert.Equal(t, []api.StudioCvBulletLevel{{Text: "sub point under it.", Level: 2}}, payload.BulletLevels, "matched as CV Studio matches them")
	assert.True(t, payload.Identity.IsNull(), "nothing to sweep for in one that is not blind")

	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, "Siti Aisyah | 3 audits"), ""))
	saved := a.studioContent(token, run.Id)
	require.False(t, saved.Error.IsSpecified() && !saved.Error.IsNull(), "not saved: %v", saved.Error)
	assert.Equal(t, 2, saved.Version)
	assert.False(t, saved.Saving)
	assert.Equal(t, []any{"Accountant who led **3 audits** a year."}, saved.Cv["summary_bullets"])
	assert.NotEqual(t, run.DocumentId.MustGet(), saved.DocumentId, "a new file")
	assert.Equal(t, run.FileName.MustGet(), saved.FileName, "under the same name")

	var list api.DocumentList
	a.request(http.MethodGet, "/v1/candidates/"+c.Id+"/documents", token, nil).JSON(&list)
	ids := []string{}
	for _, d := range list.Items {
		ids = append(ids, d.Id)
	}
	assert.Contains(t, ids, saved.DocumentId)
	assert.NotContains(t, ids, run.DocumentId.MustGet(), "the one it replaced went to the Bin")
	var doc api.Document
	a.request(http.MethodGet, "/v1/documents/"+saved.DocumentId, token, nil).JSON(&doc)
	status, _ := doc.PdfStatus.Get()
	assert.Equal(t, api.PdfStatusQueued, status, "and its PDF is made again")

	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	assert.Equal(t, api.ErrorCodeCONFLICTSTALEVERSION, res.Error().Error.Code, "a save from the page as it was before")
	page := a.auditLog(tenant.Users[api.RoleOwner].Token, "?entityId="+c.Id)
	assert.Contains(t, auditActions(page), "cv.edited")

	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 2, "cv": map[string]any{"candidate": map[string]any{}}, "bulletLevels": []any{}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "not CV Studio's structure: %s", res.Body)
}

func TestABlindEditStillShowingTheCandidateIsNotSavedAndIsKept(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti.aisyah@example.invalid"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, true, studioContent("Accountant with audit experience."))

	edit := studioContent("Siti Aisyah led the audits.")
	res := a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	job := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	var payload api.CvRenderStudioJob
	require.NoError(t, json.Unmarshal(job.Payload, &payload))
	who := payload.Identity.MustGet()
	assert.Equal(t, "Siti Aisyah", who.Name, "the AI worker sweeps the file for the candidate")
	assert.Equal(t, "siti.aisyah@example.invalid", who.Email)

	// The worker's sweep missed it: HyPlug's own check still refuses the file.
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, "Siti Aisyah led the audits."), ""))
	got := a.studioContent(token, run.Id)
	assert.Equal(t, 1, got.Version, "not saved")
	assert.Equal(t, run.DocumentId.MustGet(), got.DocumentId)
	assert.Contains(t, got.Error.MustGet(), "name")
	assert.Equal(t, []any{"Siti Aisyah led the audits."}, got.Cv["summary_bullets"], "the edit is kept to fix")
	assert.False(t, got.Saving)

	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "saved again after a refusal: %s", res.Body)
	again := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	answerAIJob(t, a, aiConn, again, api.JobKindCvStudioRendered,
		rendered(t, again, nil, "this blind CV would show the candidate's name: take it out and save again"))
	assert.Equal(t, "It was not saved: this blind CV would show the candidate's name: take it out and save again", a.studioContent(token, run.Id).Error.MustGet())

	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "studioCvId", run.Id), true, "RuntimeError: renderer crashed")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	given := a.studioContent(token, run.Id)
	assert.False(t, given.Saving, "a save given up never blocks editing")
	assert.Contains(t, given.Error.MustGet(), "could not be laid out")
}

func TestOnlyAFormattedCVKeptWithWhatItSaysCanBeEdited(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Lim", "lastName": "Wei Jie"})

	older := formattedForEditing(t, a, aiConn, token, c.Id, false, nil)
	assert.False(t, older.Editable, "made before HyPlug kept what it says")
	res := a.request(http.MethodGet, "/v1/studio-cvs/"+older.Id+"/content", token, nil)
	assert.Equal(t, api.ErrorCodeSTUDIOCVNOTEDITABLE, res.Error().Error.Code)
	res = a.request(http.MethodPut, "/v1/studio-cvs/"+older.Id+"/content", token, map[string]any{"version": 1, "cv": studioContent("x"), "bulletLevels": []any{}})
	assert.Equal(t, api.ErrorCodeSTUDIOCVNOTEDITABLE, res.Error().Error.Code)

	kept := formattedForEditing(t, a, aiConn, token, c.Id, false, studioContent("Analyst."))
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/documents/"+kept.DocumentId.MustGet(), token, nil).Status)
	res = a.request(http.MethodGet, "/v1/studio-cvs/"+kept.Id+"/content", token, nil)
	assert.Equal(t, api.ErrorCodeSTUDIOCVNOTEDITABLE, res.Error().Error.Code, "its formatted CV was deleted")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/studio-cvs/scv_01jbz6w0m0k8q9x2r3s4t5v6w7/content", token, nil).Status)

	// Formatted long ago: ten runs since. Its run is still found by its CV, to edit it.
	old := formattedForEditing(t, a, aiConn, token, c.Id, false, studioContent("Kept a while."))
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO studio_cv
		(tenant_id, candidate_id, source_document_id, blind, correct_language, alignment, created_by, status, created_at)
		SELECT tenant_id, candidate_id, source_document_id, false, false, 'left', created_by, 'failed', now() + make_interval(secs => g)
		FROM studio_cv, generate_series(1, 10) g WHERE id = $1`, old.Id)
	require.NoError(t, err)
	for _, r := range a.studioCvs(token, c.Id) {
		require.NotEqual(t, old.Id, r.Id, "not among the latest ten")
	}
	var found api.StudioCvList
	res = a.request(http.MethodGet, "/v1/candidates/"+c.Id+"/studio-cvs?documentId="+old.DocumentId.MustGet(), token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&found)
	require.Len(t, found.Items, 1)
	assert.Equal(t, old.Id, found.Items[0].Id)
	assert.True(t, found.Items[0].Editable)
}

func TestOnlyTheAnswerToTheLatestSaveIsKept(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Zulkifli"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, false, studioContent("Analyst."))

	first := studioContent("First edit.")
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token,
		map[string]any{"version": 1, "cv": first, "bulletLevels": []any{}}).Status)
	slow := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	// The worker took too long: the save is taken as lost, and made again.
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE studio_cv SET draft_since = draft_since - interval '20 minutes' WHERE id = $1`, run.Id)
	require.NoError(t, err)
	assert.Contains(t, a.studioContent(token, run.Id).Error.MustGet(), "not laid out in time")
	second := studioContent("Second edit.")
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token,
		map[string]any{"version": 1, "cv": second, "bulletLevels": []any{}}).Status)
	latest := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)

	answerAIJob(t, a, aiConn, slow, api.JobKindCvStudioRendered, rendered(t, slow, simpleDocx(t, "First edit."), ""))
	got := a.studioContent(token, run.Id)
	assert.Equal(t, 1, got.Version, "the late answer to the first save is not kept")
	assert.True(t, got.Saving, "the second is still being laid out")
	answerAIJob(t, a, aiConn, latest, api.JobKindCvStudioRendered, rendered(t, latest, simpleDocx(t, "Second edit."), ""))
	got = a.studioContent(token, run.Id)
	assert.Equal(t, 2, got.Version)
	assert.Equal(t, []any{"Second edit."}, got.Cv["summary_bullets"])
}
