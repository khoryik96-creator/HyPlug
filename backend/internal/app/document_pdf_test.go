package app_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/pdfcopy"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Review of 1.47.0: a Word CV whose PDF copy failed (its file unreadable
// after a restore, say) kept "No PDF copy" for good: asking for one did
// nothing once it had failed. A person asking ("Make the PDF again") queues
// it again, through a newly signed link; a page looking at it (no again)
// never does, so a failure is not retried on every view.
func TestAFailedPDFCopyCanBeMadeAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	admin := testutil.Current.Admin
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenant.ID)
	})
	c := a.createCandidate(token, map[string]any{"firstName": "Lim"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.docx", minimalDOCX(t))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var word api.Document
	res.JSON(&word)
	_, err := admin.Exec(ctx, `UPDATE job SET status = 'dead', finished_at = now(), last_error = 'DownloadGoneError: HTTP 403'
		WHERE kind = 'document.render_pdf' AND payload->>'documentId' = $1`, word.Id)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Equal(t, api.PdfStatusFailed, a.getDocument(token, word.Id).PdfStatus.MustGet())
	renders := func() []string {
		var urls []string
		rows, err := admin.Query(ctx, `SELECT payload->>'downloadUrl' FROM job WHERE kind = 'document.render_pdf' AND status = 'pending'
			AND payload->>'documentId' = $1`, word.Id)
		require.NoError(t, err)
		for rows.Next() {
			var u string
			require.NoError(t, rows.Scan(&u))
			urls = append(urls, u)
		}
		return urls
	}

	res = a.request(http.MethodPost, "/v1/documents/"+word.Id+"/pdf", token, nil)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	assert.Equal(t, api.PdfStatusFailed, a.getDocument(token, word.Id).PdfStatus.MustGet(), "looked at: left as it is")
	assert.Empty(t, renders())

	res = a.request(http.MethodPost, "/v1/documents/"+word.Id+"/pdf", tenant.Users[api.RoleViewer].Token, map[string]any{"again": true})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var again api.Document
	require.NoError(t, json.Unmarshal(res.Body, &again))
	assert.Equal(t, api.PdfStatusQueued, again.PdfStatus.MustGet())
	urls := renders()
	require.Len(t, urls, 1)
	u, err := url.Parse(urls[0])
	require.NoError(t, err)
	exp, err := strconv.ParseInt(u.Query().Get("exp"), 10, 64)
	require.NoError(t, err)
	assert.Greater(t, time.Unix(exp, 0), time.Now().Add(24*time.Hour), "a newly signed link")
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+word.Id+"/pdf", token, map[string]any{"again": true}).Status)
	assert.Len(t, renders(), 1, "being made: never queued twice")
}

// From the review of 1.89.0: the job saving a Word CV's PDF copy, run a second
// time (its lease ran out and another worker claimed it), found the copy no
// longer waited for and deleted "its own" file: the one the first run had made
// live, so the CV's PDF was gone. It keeps the live copy.
func TestAPDFCopySurvivesItsSavingJobRunningTwice(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenant.ID)
	})
	c := a.createCandidate(token, map[string]any{"firstName": "Lim"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.docx", minimalDOCX(t))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var word api.Document
	res.JSON(&word)
	pdf := []byte("%PDF-1.4 Lim's CV")
	result, err := json.Marshal(api.DocumentPdfRenderedJob{DocumentId: word.Id,
		PdfBase64: nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf)), Error: nullable.NewNullNullable[string]()})
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenant.ID, string(api.JobKindDocumentPdfRendered), string(result))
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	require.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/documents/"+word.Id+"/pdf", token, nil).Status)

	runAgain(t, a, tenant.ID, a.modules.Documents.JobHandlers(), api.JobKindDocumentPdfRendered, api.DocumentPdfRenderedJob{DocumentId: word.Id,
		PdfBase64: nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf)), Error: nullable.NewNullNullable[string]()})
	got := a.request(http.MethodGet, "/v1/documents/"+word.Id+"/pdf", token, nil)
	require.Equal(t, http.StatusOK, got.Status, "%s", got.Body)
	assert.Equal(t, pdf, got.Body)
}

// pdfResult is the worker's answer for a document's PDF, saved by the core
// queue; nil: it could not be made right.
func (a *testApp) pdfResult(tenantID, documentID string, pdf []byte) {
	a.t.Helper()
	result := api.DocumentPdfRenderedJob{DocumentId: documentID, PdfBase64: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string]()}
	if pdf == nil {
		result.Error = nullable.NewNullableWithValue("The preview came out wrong")
	} else {
		result.PdfBase64 = nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf))
	}
	payload, err := json.Marshal(result)
	require.NoError(a.t, err)
	ctx, admin := context.Background(), testutil.Current.Admin
	_, err = admin.Exec(ctx, `DELETE FROM job WHERE kind = 'document.render_pdf' AND payload->>'documentId' = $1`, documentID)
	require.NoError(a.t, err)
	_, err = admin.Exec(ctx, `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenantID, string(api.JobKindDocumentPdfRendered), string(payload))
	require.NoError(a.t, err)
	runCoreJobsUntilIdle(a.t, a, tenantID)
}

// A CV edited in the Word-like editor before PDFs were compared with their
// Word file may have a preview without most of the CV: the worker's upkeep
// has it made again on its own. The old one is there until the new one is
// saved, then its file goes; one that cannot be made right is not shown; and
// neither is made again on every round, nor the previews of other CVs.
func TestThePreviewsOfCVsEditedInWordAreMadeAgainOnTheirOwn(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	ctx, admin := context.Background(), testutil.Current.Admin
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenant.ID)
	})
	a.createJob(token, map[string]any{"title": "Orders Executive", "companyId": a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"}).Id}) // a company at work
	before, after := []byte("%PDF-1.4 one page of three"), []byte("%PDF-1.4 all three pages")
	preview := func(id string) *response { return a.request(http.MethodGet, "/v1/documents/"+id+"/pdf", token, nil) }
	// As it was saved before: no mark in its key.
	asBefore := func(id string) (key string) {
		a.pdfResult(tenant.ID, id, before)
		require.NoError(t, admin.QueryRow(ctx, `SELECT pdf_key FROM document WHERE id = $1`, id).Scan(&key))
		old := strings.Replace(key, pdfcopy.Mark, "_pdf_", 1)
		require.NotEqual(t, key, old)
		require.NoError(t, a.deps.Files.Put(old, before))
		require.NoError(t, a.deps.Files.Delete(key))
		_, err := admin.Exec(ctx, `UPDATE document SET pdf_key = $2 WHERE id = $1`, id, old)
		require.NoError(t, err)
		return old
	}
	edited := func(name string) string {
		c := a.createCandidate(token, map[string]any{"firstName": name})
		cv := a.uploadFormatted(token, c.Id, name+".docx", agencyCV(t))
		return a.saveOfficeEdit(office, token, cv.Id, simpleDocx(t, name+", edited in Word")).SavedDocumentId.MustGet()
	}
	dana, mei := edited("Dana"), edited("Mei")
	unedited := a.uploadFormatted(token, a.createCandidate(token, map[string]any{"firstName": "Arif"}).Id, "Arif.docx", agencyCV(t)).Id
	oldFile := asBefore(dana)
	asBefore(mei)
	asBefore(unedited)
	renders := func() (ids []string) {
		rows, err := admin.Query(ctx, `SELECT payload->>'documentId' FROM job WHERE tenant_id = $1 AND kind = 'document.render_pdf' AND status = 'pending'`, tenant.ID)
		require.NoError(t, err)
		ids, err = pgx.CollectRows(rows, pgx.RowTo[string])
		require.NoError(t, err)
		return ids
	}
	_, err := admin.Exec(ctx, `DELETE FROM job WHERE tenant_id = $1 AND kind = 'document.render_pdf'`, tenant.ID)
	require.NoError(t, err)

	app.UpkeepOnce(ctx, a.deps, a.modules)
	assert.ElementsMatch(t, []string{dana, mei}, renders())
	app.UpkeepOnce(ctx, a.deps, a.modules)
	assert.Len(t, renders(), 2, "on their way: not queued twice")
	assert.Equal(t, before, preview(dana).Body, "the one there is shown until then")

	a.pdfResult(tenant.ID, dana, after)
	assert.Equal(t, after, preview(dana).Body)
	_, err = a.deps.Files.Open(oldFile)
	require.ErrorIs(t, err, os.ErrNotExist, "the old PDF's file is gone")
	a.pdfResult(tenant.ID, mei, nil)
	assert.Equal(t, http.StatusNotFound, preview(mei).Status, "a wrong preview is not shown")
	assert.Equal(t, api.PdfStatusFailed, a.getDocument(token, mei).PdfStatus.MustGet())

	app.UpkeepOnce(ctx, a.deps, a.modules)
	assert.Empty(t, renders(), "made again once")
	assert.Equal(t, before, preview(unedited).Body)
}
