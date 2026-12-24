package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const linkExpired = "LinkExpiredError: link expired (HTTP 403): the file's link no longer works; read it again"

// From the owner's post-migration report (P1): a CV waiting in the queue
// past its link's life, or held after a restore from another server, failed
// with "read it again" though its file was there. Its job is queued again
// with a new link, and the CV is read; a link that still works here is not
// renewed (whatever refused it would refuse a new one), so that CV fails.
func TestACVWhoseLinkNoLongerWorksIsReadWithANewLink(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	upload := func(name string) api.Document {
		c := a.createCandidate(token, map[string]any{"firstName": name})
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var doc api.Document
		res.JSON(&doc)
		return doc
	}

	// Signed by the server the backup came from: this one refuses it.
	doc := upload("Nurul")
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET payload = jsonb_set(payload, '{downloadUrl}',
		to_jsonb(regexp_replace(payload->>'downloadUrl', 'sig=[0-9a-f]+', 'sig=' || repeat('0', 64))))
		WHERE tenant_id = $1 AND payload->>'documentId' = $2`, tenant.ID, doc.Id)
	require.NoError(t, err)
	old := claimAIJobFor(t, conn, doc.Id)
	failAIJob(t, conn, old, true, linkExpired)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	assert.NotEqual(t, api.DocumentStatusFailed, a.getDocument(token, doc.Id).Status, "not failed: its file is there")
	again := claimAIJobFor(t, conn, doc.Id)
	assert.Equal(t, old.Kind, again.Kind, "the same work, queued again")
	var before, after struct{ DownloadUrl string }
	require.NoError(t, json.Unmarshal(old.Payload, &before))
	require.NoError(t, json.Unmarshal(again.Payload, &after))
	require.NotEqual(t, before.DownloadUrl, after.DownloadUrl)
	link, err := url.Parse(after.DownloadUrl)
	require.NoError(t, err)
	assert.False(t, strings.HasPrefix(link.Query().Get("sig"), "0000"), "signed by this server")
	res := a.request(http.MethodGet, link.RequestURI(), "", nil)
	assert.Equal(t, http.StatusOK, res.Status, "the new link downloads the CV")

	// A link that still works here is not renewed: the CV says it failed.
	other := upload("Wei")
	failAIJob(t, conn, claimAIJobFor(t, conn, other.Id), true, linkExpired)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, api.DocumentStatusFailed, a.getDocument(token, other.Id).Status)
	assert.Equal(t, 0, activeReadingJobs(t, other.Id))
}

// From the review of 1.62.0: a file link worked for seven days whatever
// became of its job, so one copied out of a payload or a log opened the CV
// all week. It works only while an AI job carrying it runs: a worker takes a
// job before it opens its link (1.261.2; one that waited opened it too).
func TestAFileLinkWorksOnlyWhileItsJobRuns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	c := a.createCandidate(token, map[string]any{"firstName": "Mei"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	var queued struct{ DownloadUrl string }
	var raw []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT payload FROM job WHERE tenant_id = $1 AND payload->>'documentId' = $2
		AND kind = 'document.extract_text'`, tenant.ID, doc.Id).Scan(&raw))
	require.NoError(t, json.Unmarshal(raw, &queued))
	link, err := url.Parse(queued.DownloadUrl)
	require.NoError(t, err)
	get := func() int { return a.request(http.MethodGet, link.RequestURI(), "", nil).Status }
	assert.Equal(t, http.StatusForbidden, get(), "its job waits: no worker has it")

	job := claimAIJobFor(t, conn, doc.Id)
	assert.Equal(t, http.StatusOK, get(), "its job runs")
	answerAIJob(t, a, conn, job, api.JobKindDocumentTextExtracted, extractedText(doc.Id, "SITI AISYAH"))
	assert.Equal(t, http.StatusForbidden, get(), "its job is done: the link is spent, though it has days to run")
}

// expireLinks signs the file links of the jobs whose payload has key = id
// as another server would: this one refuses them.
func expireLinks(t *testing.T, tenantID, key, id string) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE job SET payload = jsonb_set(payload, '{downloadUrl}',
		to_jsonb(regexp_replace(payload->>'downloadUrl', 'sig=[0-9a-f]+', 'sig=' || repeat('0', 64))))
		WHERE tenant_id = $1 AND payload->>$2 = $3`, tenantID, key, id)
	require.NoError(t, err)
}

// From the review of 1.62.0: only jobs whose kind has a dead-job handler
// were queued again with a new link, so a JD or a receipt whose link no
// longer worked stayed "reading" for ever. Each is queued again, and keeps
// its request id (the logs follow the work).
func TestAJDAndAReceiptWhoseLinksNoLongerWorkAreReadWithNewLinks(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()

	res := a.upload("/v1/jd-files", token, "", "JD.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var jd api.JdFile
	res.JSON(&jd)
	receipt := a.uploadReceipt(token, "taxi.png", receiptBytes("relink"))

	for _, c := range []struct{ key, id string }{{"jdFileId", jd.Id}, {"claimId", receipt.Id}} {
		expireLinks(t, tenant.ID, c.key, c.id)
		old := claimAIJobWhere(t, conn, c.key, c.id)
		require.NotEmpty(t, old.RequestID, "the upload's request id")
		failAIJob(t, conn, old, true, linkExpired)
		runCoreJobsUntilIdle(t, a, tenant.ID)

		again := claimAIJobWhere(t, conn, c.key, c.id)
		assert.NotEqual(t, old.ID, again.ID, "%s: queued again", c.key)
		assert.Equal(t, old.Kind, again.Kind, c.key)
		assert.Equal(t, old.RequestID, again.RequestID, "%s: the same request's work", c.key)
		var after struct{ DownloadUrl string }
		require.NoError(t, json.Unmarshal(again.Payload, &after))
		link, err := url.Parse(after.DownloadUrl)
		require.NoError(t, err)
		assert.Equal(t, http.StatusOK, a.request(http.MethodGet, link.RequestURI(), "", nil).Status, "%s: the new link downloads the file", c.key)
	}
}

// From the review of 1.62.0: a CV asked to be read again while its job with
// an expired link waited was then read twice. When the record already has a
// job of that kind under way, that one does the work.
func TestALinkIsNotRenewedWhenTheRecordIsAlreadyBeingReadAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	c := a.createCandidate(token, map[string]any{"firstName": "Aiko"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", "cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)

	expireLinks(t, tenant.ID, "documentId", doc.Id)
	old := claimAIJobFor(t, conn, doc.Id)
	// Read again meanwhile: a second job of the kind waits.
	_, err = testutil.Current.Admin.Exec(ctx, `SELECT job_enqueue(tenant_id, queue, kind, payload, request_id, now() + interval '1 hour')
		FROM job WHERE id = $1`, old.ID)
	require.NoError(t, err)
	failAIJob(t, conn, old, true, linkExpired)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	assert.Equal(t, 1, activeReadingJobs(t, doc.Id), "the waiting one reads it; none is added")
	assert.NotEqual(t, api.DocumentStatusFailed, a.getDocument(token, doc.Id).Status, "not failed: the waiting one decides")
}
