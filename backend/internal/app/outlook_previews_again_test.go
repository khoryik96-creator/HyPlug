package app_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// runAgain runs the core job of kind that last finished for tenantID once
// more, with payload (the queue clears a finished job's payload): as a worker
// whose lease ran out would, finishing after another worker ran it.
func runAgain(t *testing.T, a *testApp, tenantID string, handlers jobqueue.Handlers, kind api.JobKind, payload any) {
	t.Helper()
	ctx := context.Background()
	var id string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT id FROM job WHERE tenant_id = $1 AND kind = $2 AND status = 'done'
		ORDER BY id DESC LIMIT 1`, tenantID, string(kind)).Scan(&id))
	body, err := json.Marshal(payload)
	require.NoError(t, err)
	job := jobqueue.Job{ID: id, TenantID: tenantID, Queue: "core", Kind: kind, Payload: body}
	require.NoError(t, database.InTx(ctx, a.deps.Pool, authz.System(tenantID), func(tx pgx.Tx) error { return handlers[kind](ctx, tx, job) }))
}

// A PDF that failed a while ago (perhaps for a passing reason: the worker
// without LibreOffice for a while) is made again when looked at; and one
// marked ready whose file is gone (deleted by a clean-up that was then rolled
// back) is made again rather than answering "not found".
func TestAFailedOrVanishedAttachmentPdfIsMadeAgain(t *testing.T) {
	t.Parallel()
	s := newPreviewSetup(t)
	ctx := context.Background()
	admin := testutil.Current.Admin

	_, _ = s.ask(t, s.recruiter)
	s.answer(t, nil) // could not be made
	_, made := s.ask(t, s.recruiter)
	require.Equal(t, api.PdfStatusFailed, made.Status)
	assert.EqualValues(t, 1, s.mailbox.fetched.Load(), "not tried again at once")
	_, err := admin.Exec(ctx, `UPDATE email_outlook_preview SET created_at = now() - interval '11 minutes' WHERE tenant_id = $1`, s.tenant.ID)
	require.NoError(t, err)
	_, made = s.ask(t, s.recruiter)
	assert.Equal(t, api.PdfStatusQueued, made.Status, "ten minutes on: made again")
	assert.EqualValues(t, 2, s.mailbox.fetched.Load())

	s.answer(t, []byte("%PDF-1.4 made"))
	key, _ := s.previews(t)[0]["pdf_key"].(string)
	require.NoError(t, s.a.deps.Files.Delete(key))
	_, made = s.ask(t, s.recruiter)
	assert.Equal(t, api.PdfStatusQueued, made.Status, "its file gone: made again")
	assert.EqualValues(t, 3, s.mailbox.fetched.Load())
}

// The job saving a PDF, run a second time (its lease ran out, and another
// worker claimed it), keeps the PDF the first run made live: it deleted it as
// its own late copy (the same job writes the same file). CVs' and job descriptions' PDFs are saved the same
// way (pdfcopy).
func TestAnAttachmentPdfSurvivesItsJobRunningTwice(t *testing.T) {
	t.Parallel()
	s := newPreviewSetup(t)
	_, _ = s.ask(t, s.recruiter)
	pdf := []byte("%PDF-1.4 an offer letter")
	id := s.answer(t, pdf)
	runAgain(t, s.a, s.tenant.ID, s.a.modules.Emails.JobHandlers(), api.JobKindEmailAttachmentPdfRendered, api.OutlookAttachmentPdfRenderedJob{
		PreviewId: id, PdfBase64: nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf)), Error: nullable.NewNullNullable[string](),
	})
	got := s.a.request(http.MethodGet, s.wordPath, s.recruiter, nil)
	require.Equal(t, http.StatusOK, got.Status, "%s", got.Body)
	assert.Equal(t, pdf, got.Body)
}

// A preview's job that waited past its link's life (or was held after a
// restore from another server) is queued again with a new link, as CVs' are:
// the preview is not failed, its file being there.
func TestAnAttachmentPdfWhoseLinkNoLongerWorksIsMadeWithANewLink(t *testing.T) {
	t.Parallel()
	s := newPreviewSetup(t)
	ctx := context.Background()
	_, _ = s.ask(t, s.recruiter)
	id, _ := s.previews(t)[0]["id"].(string)
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job SET payload = jsonb_set(payload, '{downloadUrl}',
		to_jsonb(regexp_replace(payload->>'downloadUrl', 'sig=[0-9a-f]+', 'sig=' || repeat('0', 64))))
		WHERE tenant_id = $1 AND payload->>'previewId' = $2`, s.tenant.ID, id)
	require.NoError(t, err)
	old := claimAIJobWhere(t, s.ai, "previewId", id)
	failAIJob(t, s.ai, old, true, linkExpired)
	runCoreJobsUntilIdle(t, s.a, s.tenant.ID)

	_, made := s.ask(t, s.recruiter)
	assert.Equal(t, api.PdfStatusQueued, made.Status, "not failed: its file is there")
	again := claimAIJobWhere(t, s.ai, "previewId", id)
	assert.Equal(t, string(api.JobKindEmailAttachmentRenderPdf), again.Kind)
	var before, after struct{ DownloadUrl string }
	require.NoError(t, json.Unmarshal(old.Payload, &before))
	require.NoError(t, json.Unmarshal(again.Payload, &after))
	require.NotEqual(t, before.DownloadUrl, after.DownloadUrl)
	link, err := url.Parse(after.DownloadUrl)
	require.NoError(t, err)
	assert.False(t, strings.HasPrefix(link.Query().Get("sig"), "0000"), "signed by this server")
	res := s.a.request(http.MethodGet, link.RequestURI(), "", nil)
	assert.Equal(t, http.StatusOK, res.Status, "the new link downloads the attachment's copy")
	assert.EqualValues(t, 1, s.mailbox.fetched.Load(), "not fetched from Outlook again")
}
