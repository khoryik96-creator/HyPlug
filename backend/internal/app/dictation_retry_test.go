package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/blob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func dictationKey(t *testing.T, id string) *string {
	t.Helper()
	var key *string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT storage_key FROM dictation WHERE id = $1`, id).Scan(&key))
	return key
}

func recordingKept(t *testing.T, key string) bool {
	t.Helper()
	files, err := blob.New(filesDir, nil, "")
	require.NoError(t, err)
	f, err := files.Open(key)
	if err != nil {
		require.ErrorIs(t, err, os.ErrNotExist)
		return false
	}
	_ = f.Close()
	return true
}

// A piece of a call not read in time because the speech reader was busy or
// restarting (an update during the call) keeps its recording, and is read
// again when asked: it is not lost for a passing reason.
func TestADictationNotReadInTimeIsKeptAndReadAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.dictateWith(token, webmRecording, "waitSeconds", "900", "keep", "true") // a part of a recorded call
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var d api.Dictation
	res.JSON(&d)
	assert.False(t, d.Retryable)
	key := dictationKey(t, d.Id)
	require.NotNil(t, key)

	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token, nil).Status,
		"still being read: nothing to read again")

	tooLate := "Not read in time: the speech reader was busy. Speak it again, or type it."
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", d.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullNullable[string](), Error: nullable.NewNullableWithValue(tooLate),
		Seconds: nullable.NewNullNullable[float32](), Temporary: new(true),
	})
	got := a.dictation(token, d.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.True(t, got.Retryable, "failed for a passing reason")
	assert.False(t, got.Silent)
	require.NotNil(t, dictationKey(t, d.Id), "the recording is kept")
	assert.True(t, recordingKept(t, *key))

	sourcer := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", sourcer, nil).Status,
		"only the person who spoke reads it again")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token,
		strings.NewReader(`{"waitSeconds": 5}`), "Content-Type", "application/json").Status)

	sent := time.Now()
	res = a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token, strings.NewReader(`{"waitSeconds": 600}`),
		"Content-Type", "application/json")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var again api.Dictation
	res.JSON(&again)
	assert.Equal(t, api.DictationStatusReading, again.Status)
	assert.False(t, again.Retryable)
	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token, nil).Status,
		"asked twice: read once")

	job := claimAIJobWhere(t, aiConn, "dictationId", d.Id)
	var asked api.DictationTranscribeJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Equal(t, "audio/webm", asked.ContentType)
	require.NotNil(t, asked.ReadBy)
	assert.InDelta(t, (10 * time.Minute).Seconds(), asked.ReadBy.Sub(sent).Seconds(), 5, "waited for afresh")
	link := asked.DownloadUrl[strings.Index(asked.DownloadUrl, "/internal/"):]
	fetched := a.request(http.MethodGet, link, "", nil)
	require.Equal(t, http.StatusOK, fetched.Status, "the speech model fetches the kept recording by a new link")
	assert.Equal(t, webmRecording, fetched.Body)

	answerAIJob(t, a, aiConn, job, api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullableWithValue("Notice period one month."), Error: nullable.NewNullNullable[string](),
		Seconds: nullable.NewNullableWithValue[float32](6),
	})
	got = a.dictation(token, d.Id)
	assert.Equal(t, api.DictationStatusDone, got.Status)
	assert.Equal(t, "Notice period one month.", got.Text.MustGet())
	assert.Nil(t, dictationKey(t, d.Id))
	assert.False(t, recordingKept(t, *key), "deleted once read")
}

// A reading that failed for good (the recording itself) deletes it at once,
// as does a job given up because the recording is gone or too large; one
// given up after every attempt failed (the reader down) keeps it to retry.
// Only a part of a recorded call is kept: a dictation or a question to Bola
// is never read again. A kept recording nobody read again is deleted by the
// worker's hourly upkeep, also where nobody dictates since. (Not parallel:
// the upkeep is every company's.)
func TestADictationFailedForGoodDeletesItsRecording(t *testing.T) {
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	start := func(keep ...string) (api.Dictation, string) {
		res := a.dictateWith(token, webmRecording, keep...)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var d api.Dictation
		res.JSON(&d)
		key := dictationKey(t, d.Id)
		require.NotNil(t, key)
		return d, *key
	}

	callPart := []string{"keep", "true"}
	unreadable, key := start(callPart...)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", unreadable.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: unreadable.Id, Text: nullable.NewNullNullable[string](),
		Error:   nullable.NewNullableWithValue("The recording could not be played: record it again."),
		Seconds: nullable.NewNullNullable[float32](), Temporary: new(false),
	})
	got := a.dictation(token, unreadable.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.False(t, got.Retryable)
	assert.False(t, recordingKept(t, key), "failed for good: deleted")
	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, "/v1/dictations/"+unreadable.Id+"/retry", token, nil).Status)

	gone, key := start(callPart...)
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "dictationId", gone.Id), true, "FileMissingError: not on this server")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	got = a.dictation(token, gone.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.False(t, got.Retryable)
	assert.False(t, recordingKept(t, key))

	down, key := start(callPart...)
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "dictationId", down.Id), false, "OperationalError: the speech reader stopped")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	got = a.dictation(token, down.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.True(t, got.Retryable, "every attempt failed for a passing reason: read again when asked")
	assert.True(t, recordingKept(t, key))

	// Not a call's part: nothing will ever ask to read it again, so nothing is kept.
	dictated, dictatedKey := start()
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", dictated.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: dictated.Id, Text: nullable.NewNullNullable[string](),
		Error:   nullable.NewNullableWithValue("Not read in time: the speech reader was busy. Speak it again, or type it."),
		Seconds: nullable.NewNullNullable[float32](), Temporary: new(true),
	})
	assert.False(t, a.dictation(token, dictated.Id).Retryable)
	assert.False(t, recordingKept(t, dictatedKey), "a dictation not read in time is deleted")
	assert.Equal(t, http.StatusConflict, a.request(http.MethodPost, "/v1/dictations/"+dictated.Id+"/retry", token, nil).Status)
	asked, askedKey := start()
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "dictationId", asked.Id), false, "OperationalError: the speech reader stopped")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.False(t, a.dictation(token, asked.Id).Retryable)
	assert.False(t, recordingKept(t, askedKey), "nor one given up")

	// The worker's hourly upkeep deletes a kept recording nobody read again,
	// with no new dictation at that company.
	ctx := context.Background()
	app.UpkeepOnce(ctx, a.deps, a.modules)
	assert.True(t, recordingKept(t, key), "within the hour it stays, to be read again")
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE dictation SET created_at = now() - interval '61 minutes' WHERE id = $1`, down.Id)
	require.NoError(t, err)
	app.UpkeepOnce(ctx, a.deps, a.modules)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/dictations/"+down.Id, token, nil).Status)
	assert.False(t, recordingKept(t, key), "kept recordings are deleted after the hour, whether or not anyone dictates")
}
