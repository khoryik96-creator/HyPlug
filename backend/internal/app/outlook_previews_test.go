package app_test

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"mime"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// wordMailbox is the fake Outlook's email with a Word file and a PDF attached,
// counting how often the Word file is fetched.
type wordMailbox struct {
	*outlookMailFixture
	docx    []byte
	fetched atomic.Int32
}

func (m *wordMailbox) serve(w http.ResponseWriter, r *http.Request) {
	const root = "/me/messages/remote-message/attachments"
	if !strings.HasPrefix(r.URL.Path, root) {
		m.outlookMailFixture.serve(w, r)
		return
	}
	word := map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": "word-1", "name": "Offer letter.docx", "size": len(m.docx)}
	pdf := map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": "pdf-1", "name": "CV.pdf", "size": len(outlookFixtureCV)}
	big := map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": "big-1", "name": "Scanned contract.docx", "size": 1 << 20} // over the test upload limit (256 KiB)
	write := func(v any) { w.Header().Set("Content-Type", "application/json"); _ = json.NewEncoder(w).Encode(v) }
	switch strings.TrimPrefix(r.URL.Path, root) {
	case "":
		write(map[string]any{"value": []any{word, pdf, big}})
	case "/word-1":
		write(word)
	case "/word-1/$value":
		m.fetched.Add(1)
		_, _ = w.Write(m.docx)
	case "/pdf-1":
		write(pdf)
	case "/pdf-1/$value":
		_, _ = w.Write([]byte(outlookFixtureCV))
	case "/big-1":
		write(big)
	case "/big-1/$value":
		m.fetched.Add(1)
		_, _ = w.Write(make([]byte, 1<<20))
	default:
		w.WriteHeader(http.StatusNotFound)
	}
}

type previewSetup struct {
	a          *testApp
	tenant     testutil.Tenant
	recruiter  string
	owner      string
	mailbox    *wordMailbox
	messageID  string
	ai         *pgx.Conn
	wordPath   string
	pdfFileURL string
	bigPath    string
}

func newPreviewSetup(t *testing.T) *previewSetup {
	t.Helper()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	s := &previewSetup{a: a, tenant: tenant, recruiter: tenant.Users[api.RoleRecruiter].Token, owner: tenant.Users[api.RoleOwner].Token}
	s.mailbox = &wordMailbox{outlookMailFixture: &outlookMailFixture{folder: "inbox"}, docx: minimalDOCX(t)}
	for _, token := range []string{s.recruiter, s.owner} { // one fake Outlook serves both mailboxes
		connectTestOutlook(t, a, token, http.HandlerFunc(s.mailbox.serve))
	}
	for _, token := range []string{s.recruiter, s.owner} {
		require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/outlook/mail", token, nil).Status)
	}
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var page api.OutlookMailPage
	a.request(http.MethodGet, "/v1/outlook/mail", s.recruiter, nil).JSON(&page)
	require.Len(t, page.Items, 1)
	s.messageID = page.Items[0].Id
	attachment := func(id string) string {
		return "/v1/outlook/messages/" + s.messageID + "/attachments/" + base64.RawURLEncoding.EncodeToString([]byte(id)) + "/pdf"
	}
	s.wordPath, s.pdfFileURL, s.bigPath = attachment("word-1"), attachment("pdf-1"), attachment("big-1")
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	t.Cleanup(func() {
		_ = conn.Close(ctx)
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenant.ID)
	})
	s.ai = conn
	return s
}

func (s *previewSetup) ask(t *testing.T, token string) (int, api.OutlookAttachmentPdf) {
	t.Helper()
	res := s.a.request(http.MethodPost, s.wordPath, token, nil)
	var out api.OutlookAttachmentPdf
	if res.Status == http.StatusAccepted {
		res.JSON(&out)
	}
	return res.Status, out
}

// previews are the person's PDFs kept, as the database has them.
func (s *previewSetup) previews(t *testing.T) []map[string]any {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(),
		`SELECT id, status, source_key, pdf_key FROM email_outlook_preview WHERE tenant_id = $1 ORDER BY created_at`, s.tenant.ID)
	require.NoError(t, err)
	out, err := pgx.CollectRows(rows, pgx.RowToMap)
	require.NoError(t, err)
	return out
}

func (s *previewSetup) answer(t *testing.T, pdf []byte) string {
	t.Helper()
	rows := s.previews(t)
	require.NotEmpty(t, rows)
	id, _ := rows[len(rows)-1]["id"].(string)
	j := claimAIJobWhere(t, s.ai, "previewId", id)
	require.Equal(t, string(api.JobKindEmailAttachmentRenderPdf), j.Kind)
	result := api.OutlookAttachmentPdfRenderedJob{PreviewId: id, PdfBase64: nullable.NewNullNullable[string](), Error: nullable.NewNullableWithValue("LibreOffice could not turn this document into a PDF")}
	if pdf != nil {
		result = api.OutlookAttachmentPdfRenderedJob{PreviewId: id, PdfBase64: nullable.NewNullableWithValue(base64.StdEncoding.EncodeToString(pdf)), Error: nullable.NewNullNullable[string]()}
	}
	answerAIJob(t, s.a, s.ai, j, api.JobKindEmailAttachmentPdfRendered, result)
	return id
}

// A Word file attached to an email or a draft is previewed as it looks, as
// Outlook previews it: the AI worker makes a PDF of it, once; only the person
// whose mailbox it is sees it.
func TestAWordAttachmentIsPreviewedAsAPdf(t *testing.T) {
	t.Parallel()
	s := newPreviewSetup(t)
	a := s.a

	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodPost, s.wordPath, "", nil).Status)
	status, made := s.ask(t, s.recruiter)
	require.Equal(t, http.StatusAccepted, status)
	assert.Equal(t, api.PdfStatusQueued, made.Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, s.wordPath, s.recruiter, nil).Status, "not made yet")
	status, made = s.ask(t, s.recruiter)
	require.Equal(t, http.StatusAccepted, status)
	assert.Equal(t, api.PdfStatusQueued, made.Status)
	assert.EqualValues(t, 1, s.mailbox.fetched.Load(), "fetched from Outlook once, not each time the browser asks")
	require.Len(t, s.previews(t), 1)

	status, _ = s.ask(t, s.owner)
	assert.Equal(t, http.StatusNotFound, status, "another person's email")

	pdf := []byte("%PDF-1.4 an offer letter")
	s.answer(t, pdf)
	status, made = s.ask(t, s.recruiter)
	require.Equal(t, http.StatusAccepted, status)
	assert.Equal(t, api.PdfStatusReady, made.Status)
	assert.True(t, made.Error.IsNull())
	got := a.request(http.MethodGet, s.wordPath, s.recruiter, nil)
	require.Equal(t, http.StatusOK, got.Status, "%s", got.Body)
	assert.Equal(t, pdf, got.Body)
	assert.Contains(t, got.Header.Get("Cache-Control"), "no-store")
	_, params, err := mime.ParseMediaType(got.Header.Get("Content-Disposition"))
	require.NoError(t, err)
	assert.Equal(t, "Offer letter.pdf", params["filename"])
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, s.wordPath, s.owner, nil).Status, "another person's email")
	row := s.previews(t)[0]
	assert.Nil(t, row["source_key"], "the attachment's copy is deleted once its PDF is made")

	t.Run("a PDF attachment needs no PDF made", func(t *testing.T) {
		res := a.request(http.MethodPost, s.pdfFileURL, s.recruiter, nil)
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	})

	t.Run("a file larger than the AI worker takes is refused before it is fetched", func(t *testing.T) {
		res := a.request(http.MethodPost, s.bigPath, s.recruiter, nil)
		require.Equal(t, http.StatusRequestEntityTooLarge, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeOUTLOOKATTACHMENTTOOLARGE, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, "over 256 KB, too large to preview")
		assert.EqualValues(t, 1, s.mailbox.fetched.Load(), "only the Word file asked for before was fetched")
	})

	t.Run("turning Outlook sync off forgets the PDFs and their files", func(t *testing.T) {
		key, _ := row["pdf_key"].(string)
		require.NotEmpty(t, key)
		require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/outlook/mail", s.recruiter, nil).Status)
		assert.Empty(t, s.previews(t))
		_, err := a.deps.Files.Open(key)
		assert.Error(t, err, "the PDF's file is deleted too")
	})
}

// One still not made long after it was asked for is waited for while its job
// waits (a busy worker), and made again once its job is lost; one whose AI
// job ended without a result is failed, saying so, not waited for; a day on,
// the job queued with it forgets it and its file, whoever asked for it.
func TestAnAttachmentPdfIsMadeAgainFailedOrForgottenInTime(t *testing.T) {
	t.Parallel()
	s := newPreviewSetup(t)
	ctx := context.Background()
	admin := testutil.Current.Admin

	_, _ = s.ask(t, s.recruiter)
	_, err := admin.Exec(ctx, `UPDATE email_outlook_preview SET created_at = now() - interval '31 minutes' WHERE tenant_id = $1`, s.tenant.ID)
	require.NoError(t, err)
	status, made := s.ask(t, s.recruiter)
	require.Equal(t, http.StatusAccepted, status)
	assert.Equal(t, api.PdfStatusQueued, made.Status)
	assert.EqualValues(t, 1, s.mailbox.fetched.Load(), "its job still waits behind others: waited for, not made again")

	// Its job lost (pruned, or dropped after a restore): made again.
	_, err = admin.Exec(ctx, `DELETE FROM job WHERE tenant_id = $1 AND kind = $2`, s.tenant.ID, string(api.JobKindEmailAttachmentRenderPdf))
	require.NoError(t, err)
	status, made = s.ask(t, s.recruiter)
	require.Equal(t, http.StatusAccepted, status)
	assert.Equal(t, api.PdfStatusQueued, made.Status)
	assert.EqualValues(t, 2, s.mailbox.fetched.Load(), "fetched again: the first is taken as lost")
	require.Len(t, s.previews(t), 1)

	// The worker gave up on it (the file could not be read).
	_, err = admin.Exec(ctx, `UPDATE job SET status = 'dead', finished_at = now(), last_error = 'GiveUpError: the file could not be read'
		WHERE tenant_id = $1 AND kind = $2 AND status = 'pending'`, s.tenant.ID, string(api.JobKindEmailAttachmentRenderPdf))
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, s.a, s.tenant.ID)
	status, made = s.ask(t, s.recruiter)
	require.Equal(t, http.StatusAccepted, status)
	assert.Equal(t, api.PdfStatusFailed, made.Status)
	assert.Equal(t, "No PDF could be made of this file.", made.Error.MustGet())
	assert.EqualValues(t, 2, s.mailbox.fetched.Load(), "a file that cannot be made into a PDF is not tried on every look")
	rows := s.previews(t)
	require.Len(t, rows, 1)
	assert.Nil(t, rows[0]["source_key"], "the attachment's copy is deleted")

	// A day on, it is forgotten with its file, whoever asked (as the system, by the job queued with it).
	key := s.tenant.ID + "/omp_test_pdf"
	require.NoError(t, s.a.deps.Files.Put(key, []byte("%PDF-1.4 kept a day")))
	_, err = admin.Exec(ctx, `UPDATE email_outlook_preview SET status = 'ready', error = NULL, pdf_key = $2, created_at = now() - interval '25 hours'
		WHERE tenant_id = $1`, s.tenant.ID, key)
	require.NoError(t, err)
	tag, err := admin.Exec(ctx, `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = $2 AND status = 'pending'`,
		s.tenant.ID, string(api.JobKindEmailAttachmentPdfsExpire))
	require.NoError(t, err)
	require.Positive(t, tag.RowsAffected(), "an expiry is queued with each PDF")
	runCoreJobsUntilIdle(t, s.a, s.tenant.ID)
	assert.Empty(t, s.previews(t), "forgotten a day on")
	_, err = s.a.deps.Files.Open(key)
	assert.Error(t, err, "its file too")
}
