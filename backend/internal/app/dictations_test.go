package app_test

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/url"
	"os"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A recording as a browser makes it (WebM): only its first bytes matter here.
var webmRecording = append([]byte{0x1A, 0x45, 0xDF, 0xA3}, []byte("…opus audio…")...)

func (a *testApp) dictate(token string, recording []byte, language string) *response {
	a.t.Helper()
	if language == "" {
		return a.dictateWith(token, recording)
	}
	return a.dictateWith(token, recording, "language", language)
}

// dictateWith sends a recording with these form fields (name, value, ...).
func (a *testApp) dictateWith(token string, recording []byte, fields ...string) *response {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	for i := 0; i+1 < len(fields); i += 2 {
		require.NoError(a.t, w.WriteField(fields[i], fields[i+1]))
	}
	part, err := w.CreateFormFile("file", "speech.webm")
	require.NoError(a.t, err)
	_, err = part.Write(recording)
	require.NoError(a.t, err)
	require.NoError(a.t, w.Close())
	return a.request(http.MethodPost, "/v1/dictations", token, &buf, "Content-Type", w.FormDataContentType())
}

func (a *testApp) dictation(token, id string) api.Dictation {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/dictations/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var d api.Dictation
	res.JSON(&d)
	return d
}

// Someone speaks instead of typing: the recording goes to the speech model
// on the server through a signed link (with the language and the words to
// expect), the text comes back to them alone, and the recording is deleted.
func TestADictationIsReadIntoTextAndItsRecordingDeleted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token

	assert.Equal(t, http.StatusForbidden, a.dictate(tenant.Users[api.RoleViewer].Token, webmRecording, "").Status, "viewers do not dictate")
	assert.Equal(t, http.StatusUnsupportedMediaType, a.dictate(token, []byte("not a recording at all"), "").Status)
	assert.Equal(t, http.StatusBadRequest, a.dictate(token, webmRecording, "fr").Status, "English, Malay or Chinese")

	res := a.dictate(token, webmRecording, "ms")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var d api.Dictation
	res.JSON(&d)
	assert.Equal(t, api.DictationStatusReading, d.Status)
	assert.Equal(t, api.DictationLanguageMs, d.Language)

	job := claimAIJobWhere(t, aiConn, "dictationId", d.Id)
	require.Equal(t, string(api.JobKindDictationTranscribe), job.Kind)
	var asked api.DictationTranscribeJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Equal(t, "audio/webm", asked.ContentType)
	assert.Equal(t, api.DictationLanguageMs, asked.Language)
	assert.Contains(t, asked.Hints, "notice period")
	assert.Equal(t, 600, asked.MaxSeconds)
	link, err := url.Parse(asked.DownloadUrl)
	require.NoError(t, err)
	got := a.request(http.MethodGet, link.RequestURI(), "", nil)
	require.Equal(t, http.StatusOK, got.Status, "the speech model fetches the recording by its signed link")
	assert.Equal(t, webmRecording, got.Body)

	var key string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT storage_key FROM dictation WHERE id = $1`, d.Id).Scan(&key))
	files, err := blob.New(filesDir, nil, "")
	require.NoError(t, err)

	said := "  Candidate expects RM 9,000, notice period one month.  "
	answerAIJob(t, a, aiConn, job, api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullableWithValue(said), Error: nullable.NewNullNullable[string](),
		Seconds: nullable.NewNullableWithValue[float32](4.5),
	})
	done := a.dictation(token, d.Id)
	assert.Equal(t, api.DictationStatusDone, done.Status)
	assert.Equal(t, "Candidate expects RM 9,000, notice period one month.", done.Text.MustGet())
	assert.InDelta(t, 4.5, done.Seconds.MustGet(), 0.01)
	_, err = files.Open(key)
	assert.ErrorIs(t, err, os.ErrNotExist, "the recording is deleted once read")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, link.RequestURI(), "", nil).Status, "and its link is spent")

	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/dictations/"+d.Id, tenant.Users[api.RoleSourcer].Token, nil).Status,
		"only the person who spoke gets the text")
	outsider := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/dictations/"+d.Id, outsider, nil).Status)

	var changes []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes::text FROM audit_log WHERE entity_id = $1 AND action = 'dictation.created'`, d.Id).Scan(&changes))
	assert.NotContains(t, string(changes), "9,000", "what was said is never audited")
}

// A recording carries when its sender stops waiting for the words (the mic
// three minutes, a recorded call longer), so the speech model passes over a
// backlog nobody waits for instead of reading it while new words wait.
func TestARecordingSaysWhenItsSenderStopsWaiting(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token

	for _, bad := range []string{"10", "7200", "soon"} {
		res := a.dictateWith(token, webmRecording, "waitSeconds", bad)
		assert.Equal(t, http.StatusBadRequest, res.Status, "waitSeconds %q: %s", bad, res.Body)
	}

	readBy := func(fields ...string) time.Duration {
		t.Helper()
		sent := time.Now()
		res := a.dictateWith(token, webmRecording, fields...)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var d api.Dictation
		res.JSON(&d)
		var asked api.DictationTranscribeJob
		require.NoError(t, json.Unmarshal(claimAIJobWhere(t, aiConn, "dictationId", d.Id).Payload, &asked))
		require.NotNil(t, asked.ReadBy, "the speech model is told when nobody waits any more")
		return asked.ReadBy.Sub(sent)
	}
	assert.InDelta(t, (3 * time.Minute).Seconds(), readBy().Seconds(), 5, "the mic waits three minutes")
	assert.InDelta(t, (15 * time.Minute).Seconds(), readBy("waitSeconds", "900", "language", "en").Seconds(), 5, "a recorded call longer")
}

// A recording the speech model could not read says why, the person is told
// when nothing was heard, and one it gave up on is not "being read" forever.
func TestADictationThatCannotBeReadSaysWhy(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	start := func() api.Dictation {
		res := a.dictate(token, webmRecording, "")
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var d api.Dictation
		res.JSON(&d)
		assert.Equal(t, api.DictationLanguageEn, d.Language, "English unless chosen")
		return d
	}

	tooLong := start()
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", tooLong.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: tooLong.Id, Text: nullable.NewNullNullable[string](),
		Error:   nullable.NewNullableWithValue("The recording is longer than 10 minutes: stop and start again for the next part."),
		Seconds: nullable.NewNullNullable[float32](),
	})
	got := a.dictation(token, tooLong.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.Contains(t, got.Error.MustGet(), "longer than 10 minutes")
	assert.False(t, got.Silent, "a recording that could not be read is not merely silent")

	silent := start()
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", silent.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: silent.Id, Text: nullable.NewNullableWithValue("   "), Error: nullable.NewNullNullable[string](),
		Seconds: nullable.NewNullableWithValue[float32](3),
	})
	got = a.dictation(token, silent.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.Contains(t, got.Error.MustGet(), "Nothing was heard")
	assert.True(t, got.Silent, "nothing said: one piece of a call is empty, not lost")

	given := start()
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "dictationId", given.Id), true, "DownloadGoneError: link expired")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	got = a.dictation(token, given.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.Contains(t, got.Error.MustGet(), "could not be read")
	assert.False(t, got.Silent)
}

// Dictations are kept an hour at most: the next one made deletes them.
func TestOldDictationsAreForgotten(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.dictate(token, webmRecording, "")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var old api.Dictation
	res.JSON(&old)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE dictation SET created_at = now() - interval '61 minutes' WHERE id = $1`, old.Id)
	require.NoError(t, err)

	require.Equal(t, http.StatusAccepted, a.dictate(token, webmRecording, "").Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/dictations/"+old.Id, token, nil).Status)
}
