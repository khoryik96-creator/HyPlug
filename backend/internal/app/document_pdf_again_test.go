package app_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/pdfcopy"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Previews from before PDFs were compared with their Word file may lack most
// of a formatted CV: the worker's upkeep has them made again on its own. The
// tests of it do not run in parallel: a round of the upkeep is for every
// company, so one test's would queue another's.

var pdfBefore, pdfAfter = []byte("%PDF-1.4 one page of three"), []byte("%PDF-1.4 all three pages")

// pdfAgain is a company with formatted CVs whose previews are from before.
type pdfAgain struct {
	*testApp
	office   *fakeOffice
	tenantID string
	token    string
}

func newPdfAgain(t *testing.T) *pdfAgain {
	t.Helper()
	office := newFakeOffice(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE tenant_id = $1`, tenant.ID)
	})
	return &pdfAgain{testApp: newTestApp(t, office.env()), office: office, tenantID: tenant.ID, token: tenant.Users[api.RoleRecruiter].Token}
}

// uploaded is a formatted CV uploaded, never edited, with a preview from before.
func (p *pdfAgain) uploaded(name string) (id, file string) {
	p.t.Helper()
	id = p.uploadFormatted(p.token, p.createCandidate(p.token, map[string]any{"firstName": name}).Id, name+".docx", agencyCV(p.t)).Id
	return id, p.asBefore(id)
}

// edited is one saved from the Word-like editor, with a preview from before.
func (p *pdfAgain) edited(name string) (id, file string) {
	p.t.Helper()
	cv := p.uploadFormatted(p.token, p.createCandidate(p.token, map[string]any{"firstName": name}).Id, name+".docx", agencyCV(p.t))
	id = p.saveOfficeEdit(p.office, p.token, cv.Id, simpleDocx(p.t, name+", edited in Word")).SavedDocumentId.MustGet()
	p.exec(`DELETE FROM job WHERE kind = 'document.render_pdf' AND payload->>'documentId' = $1`, cv.Id) // the one before the edit, in the Bin
	return id, p.asBefore(id)
}

// asBefore gives a CV the preview pdfBefore, saved as it was then: no mark in
// its key, which is returned.
func (p *pdfAgain) asBefore(id string) string {
	p.t.Helper()
	p.pdfResult(p.tenantID, id, pdfBefore, false)
	key := p.pdfKey(id)
	old := strings.Replace(key, pdfcopy.Mark, "_pdf_", 1)
	require.NotEqual(p.t, key, old)
	require.NoError(p.t, p.deps.Files.Put(old, pdfBefore))
	require.NoError(p.t, p.deps.Files.Delete(key))
	p.exec(`UPDATE document SET pdf_key = $2 WHERE id = $1`, id, old)
	return old
}

func (p *pdfAgain) exec(sql string, args ...any) {
	p.t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), sql, args...)
	require.NoError(p.t, err)
}

func (p *pdfAgain) pdfKey(id string) (key string) {
	p.t.Helper()
	require.NoError(p.t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT coalesce(pdf_key, '') FROM document WHERE id = $1`, id).Scan(&key))
	return key
}

// renders is the CVs whose preview is waiting to be made, in the order the AI
// worker takes them.
func (p *pdfAgain) renders() []string {
	p.t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT payload->>'documentId' FROM job WHERE tenant_id = $1
		AND kind = 'document.render_pdf' AND status = 'pending' ORDER BY priority, run_after, id`, p.tenantID)
	require.NoError(p.t, err)
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	require.NoError(p.t, err)
	return ids
}

func (p *pdfAgain) upkeep() { app.UpkeepOnce(context.Background(), p.deps, p.modules) }

func (p *pdfAgain) preview(id string) *response {
	return p.request(http.MethodGet, "/v1/documents/"+id+"/pdf", p.token, nil)
}

func (p *pdfAgain) makeAgain(id string) api.Document {
	p.t.Helper()
	res := p.request(http.MethodPost, "/v1/documents/"+id+"/pdf", p.token, map[string]any{"again": true})
	require.Equal(p.t, http.StatusAccepted, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	return doc
}

// pdfResult is the worker's answer for a document's PDF, saved by the core
// queue: the PDF; or nil: made but wrong (refused), or not made at all.
func (a *testApp) pdfResult(tenantID, documentID string, pdf []byte, refused bool) {
	a.t.Helper()
	result := api.DocumentPdfRenderedJob{DocumentId: documentID, PdfBase64: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Refused: &refused}
	if pdf == nil {
		result.Error = nullable.NewNullableWithValue("why there is none")
	} else {
		result.PdfBase64 = nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf))
	}
	a.pdfAnswer(tenantID, result)
}

func (a *testApp) pdfAnswer(tenantID string, result api.DocumentPdfRenderedJob) {
	a.t.Helper()
	payload, err := json.Marshal(result)
	require.NoError(a.t, err)
	ctx, admin := context.Background(), testutil.Current.Admin
	_, err = admin.Exec(ctx, `DELETE FROM job WHERE kind = 'document.render_pdf' AND payload->>'documentId' = $1`, result.DocumentId)
	require.NoError(a.t, err)
	_, err = admin.Exec(ctx, `SELECT job_enqueue($1, 'core', $2, $3::jsonb, NULL)`, tenantID, string(api.JobKindDocumentPdfRendered), string(payload))
	require.NoError(a.t, err)
	runCoreJobsUntilIdle(a.t, a, tenantID)
}

// Every formatted CV with a preview from before has it made again, those
// edited in the Word-like editor first (the others' tables can reach the
// About box too), also at a company without a job. The old preview is there
// until the new one is saved, then its file goes; none is made again twice.
func TestPreviewsOfFormattedCVsAreMadeAgainOnTheirOwn(t *testing.T) {
	p := newPdfAgain(t)
	dana, danaFile := p.edited("Dana")
	mei, _ := p.edited("Mei")
	arif, _ := p.uploaded("Arif")
	priya, _ := p.uploaded("Priya")

	p.upkeep()
	assert.ElementsMatch(t, []string{mei, dana, priya, arif}, p.renders())
	p.upkeep()
	assert.Len(t, p.renders(), 4, "on their way: not queued twice")
	assert.Equal(t, pdfBefore, p.preview(dana).Body, "the one there is shown until then")

	p.pdfResult(p.tenantID, dana, pdfAfter, false)
	assert.Equal(t, pdfAfter, p.preview(dana).Body)
	_, err := p.deps.Files.Open(danaFile)
	require.ErrorIs(t, err, os.ErrNotExist, "the old PDF's file is gone")
	p.pdfResult(p.tenantID, arif, pdfAfter, false)
	assert.Equal(t, pdfAfter, p.preview(arif).Body)
	p.upkeep()
	assert.ElementsMatch(t, []string{mei, priya}, p.renders(), "made again once")
}

// A company may hold thousands of formatted CVs: 40 of their previews are on
// their way at a time, those of CVs edited in the Word-like editor first,
// even when newer ones wait.
func TestFortyPreviewsAreMadeAgainAtATimeThoseEditedInWordFirst(t *testing.T) {
	p := newPdfAgain(t)
	edited, _ := p.edited("Dana")
	uploaded, _ := p.uploaded("Arif")
	p.exec(`INSERT INTO document (id, tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key, status, created_by, pdf_status, pdf_key)
		SELECT new_id('doc'), tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key || '_' || n, status, created_by, pdf_status, pdf_key
		FROM document, generate_series(1, 60) AS n WHERE id = $1`, uploaded)
	p.upkeep()
	assert.Len(t, p.renders(), 40)
	assert.Contains(t, p.renders(), edited)
	p.upkeep()
	assert.Len(t, p.renders(), 40, "no more until those are done")
}

// What a recruiter asks for never waits behind previews made again on their
// own, which come in turn: those named first, then the newest.
func TestARecruitersOwnPreviewNeverWaitsBehindThoseMadeAgain(t *testing.T) {
	p := newPdfAgain(t)
	ctx := context.Background()
	arif, _ := p.uploaded("Arif")
	mei, _ := p.uploaded("Mei")
	priya, _ := p.uploaded("Priya")
	round := func() (n int) {
		require.NoError(t, database.InTx(ctx, p.deps.Pool, authz.System(p.tenantID), func(tx pgx.Tx) (err error) {
			n, err = p.modules.Documents.RemakePDFs(ctx, tx, p.tenantID, []string{arif}, 1)
			return err
		}))
		return n
	}
	assert.Equal(t, 1, round())
	assert.Equal(t, 0, round(), "one at a time: it is still on its way")
	assert.Equal(t, []string{arif}, p.renders())

	upload := func(name string) string {
		return p.uploadFormatted(p.token, p.createCandidate(p.token, map[string]any{"firstName": name}).Id, name+".docx", agencyCV(t)).Id
	}
	own := upload("Dana")
	assert.Equal(t, []string{own, arif}, p.renders(), "asked for later, made first")
	p.exec(`UPDATE job SET status = 'dead', finished_at = now(), last_error = $2, payload = jsonb_set(payload, '{downloadUrl}',
		to_jsonb(regexp_replace(payload->>'downloadUrl', 'sig=[0-9a-f]+', 'sig=' || repeat('0', 64))))
		WHERE kind = 'document.render_pdf' AND payload->>'documentId' = $1`, arif, linkExpired)
	runCoreJobsUntilIdle(t, p.testApp, p.tenantID)
	later := upload("Wei")
	assert.Equal(t, []string{own, later, arif}, p.renders(), "queued again with a new link: still last")
	p.pdfResult(p.tenantID, arif, pdfAfter, false)
	assert.Equal(t, 1, round())
	assert.Equal(t, []string{own, later, priya}, p.renders())
	p.pdfResult(p.tenantID, priya, pdfAfter, false)
	assert.Equal(t, 1, round())
	assert.Equal(t, []string{own, later, mei}, p.renders())
}

// Someone who asks for a preview that HyPlug is to make again on its own
// gets it with people's own work, not after the others.
func TestAPreviewToBeMadeAgainIsMadeFirstOnceAskedFor(t *testing.T) {
	p := newPdfAgain(t)
	p.uploaded("Arif")
	p.uploaded("Mei")
	p.uploaded("Priya")
	p.upkeep()
	waiting := p.renders()
	require.Len(t, waiting, 3)
	assert.Equal(t, "8|8", adminText(t, `SELECT min(priority) || '|' || max(priority) FROM job WHERE tenant_id = $1 AND kind = 'document.render_pdf' AND status = 'pending'`, p.tenantID),
		"after people's own work, before an import's")
	p.makeAgain(waiting[2])
	assert.Equal(t, []string{waiting[2], waiting[0], waiting[1]}, p.renders(), "moved up, not queued twice")
}

// A preview that merely could not be made again (LibreOffice ran out of time,
// a full disk, a job that failed for good) leaves the one there is, and is
// tried again a day later, not every hour. One the worker made and found
// wrong takes it away: what was there was made the same way.
func TestAPreviewStaysWhenItCannotBeMadeAgain(t *testing.T) {
	died := func(p *pdfAgain, id string) {
		p.upkeep()
		require.Equal(p.t, []string{id}, p.renders())
		p.exec(`UPDATE job SET status = 'dead', finished_at = now(), last_error = 'DownloadError: HTTP 500'
			WHERE kind = 'document.render_pdf' AND payload->>'documentId' = $1`, id)
		runCoreJobsUntilIdle(p.t, p.testApp, p.tenantID)
	}
	for name, tried := range map[string]func(p *pdfAgain, id string){
		"it could not be made":         func(p *pdfAgain, id string) { p.pdfResult(p.tenantID, id, nil, false) },
		"its job failed for good":      died,
		"by a worker from before this": func(p *pdfAgain, id string) { p.pdfAnswer(p.tenantID, failedBefore(id)) },
	} {
		t.Run(name, func(t *testing.T) {
			p := newPdfAgain(t)
			id, file := p.edited("Dana")
			tried(p, id)
			assert.Equal(t, pdfBefore, p.preview(id).Body)
			assert.Equal(t, api.PdfStatusReady, p.getDocument(p.token, id).PdfStatus.MustGet())
			assert.Equal(t, file, p.pdfKey(id))
			p.upkeep()
			assert.Empty(t, p.renders(), "not every hour")
			p.exec(`UPDATE audit_log SET created_at = created_at - interval '25 hours' WHERE entity_id = $1`, id)
			p.upkeep()
			assert.Equal(t, []string{id}, p.renders(), "a day later")
		})
	}
	t.Run("made, but wrong", func(t *testing.T) {
		p := newPdfAgain(t)
		id, file := p.edited("Dana")
		p.pdfResult(p.tenantID, id, nil, true)
		assert.Equal(t, http.StatusNotFound, p.preview(id).Status)
		assert.Equal(t, api.PdfStatusFailed, p.getDocument(p.token, id).PdfStatus.MustGet(), "said so, with the CV's text")
		_, err := p.deps.Files.Open(file)
		require.ErrorIs(t, err, os.ErrNotExist)
		p.upkeep()
		assert.Empty(t, p.renders(), "nor tried again on its own")
		assert.Equal(t, api.PdfStatusQueued, p.makeAgain(id).PdfStatus.MustGet(), "a person can ask")
	})
}

func failedBefore(id string) api.DocumentPdfRenderedJob {
	return api.DocumentPdfRenderedJob{DocumentId: id, PdfBase64: nullable.NewNullNullable[string](),
		Error: nullable.NewNullableWithValue("LibreOffice could not turn this document into a PDF")}
}

// While the server is updated, a worker from before may still answer: its PDF
// was not compared with the Word file, so it is not taken for one that was.
func TestAPreviewFromAWorkerThatDoesNotCompareIsMadeAgain(t *testing.T) {
	p := newPdfAgain(t)
	id := p.uploadFormatted(p.token, p.createCandidate(p.token, map[string]any{"firstName": "Dana"}).Id, "Dana.docx", agencyCV(t)).Id
	p.pdfAnswer(p.tenantID, api.DocumentPdfRenderedJob{DocumentId: id, Error: nullable.NewNullNullable[string](),
		PdfBase64: nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdfBefore))})
	assert.Equal(t, pdfBefore, p.preview(id).Body)
	p.upkeep()
	assert.Equal(t, []string{id}, p.renders())
	p.pdfResult(p.tenantID, id, pdfAfter, false)
	assert.Equal(t, pdfAfter, p.preview(id).Body)
}

// "Make the PDF again" also works for a preview from before, which is shown
// until the new one is saved; one that was compared is left as it is.
func TestAPreviewFromBeforeCanBeMadeAgainOnRequest(t *testing.T) {
	p := newPdfAgain(t)
	id, _ := p.uploaded("Dana")
	assert.Equal(t, api.PdfStatusReady, p.makeAgain(id).PdfStatus.MustGet())
	p.makeAgain(id)
	assert.Equal(t, []string{id}, p.renders(), "queued once")
	assert.Equal(t, pdfBefore, p.preview(id).Body)
	p.pdfResult(p.tenantID, id, pdfAfter, false)
	assert.Equal(t, pdfAfter, p.preview(id).Body)
	p.makeAgain(id)
	assert.Empty(t, p.renders())
}

// The old PDF's file goes only once the new one is saved for good: when
// saving is undone, the CV still has the preview it had.
func TestThePreviewThereIsStaysWhenSavingTheNewOneIsUndone(t *testing.T) {
	t.Parallel()
	p := newPdfAgain(t)
	id, _ := p.edited("Dana")
	p.exec(`CREATE FUNCTION undo_` + id + `() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'undone'; END $$`)
	p.exec(`CREATE TRIGGER undo_` + id + ` BEFORE INSERT ON audit_log FOR EACH ROW WHEN (NEW.entity_id = '` + id + `') EXECUTE FUNCTION undo_` + id + `()`)
	undo := func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DROP FUNCTION IF EXISTS undo_`+id+`() CASCADE`)
	}
	t.Cleanup(undo)
	p.pdfResult(p.tenantID, id, pdfAfter, false)
	res := p.preview(id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, pdfBefore, res.Body)
	undo()
	p.exec(`UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'document.pdf_rendered' AND status = 'pending'`, p.tenantID)
	runCoreJobsUntilIdle(t, p.testApp, p.tenantID)
	assert.Equal(t, pdfAfter, p.preview(id).Body)
}
