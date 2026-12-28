package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// handToWhisper claims a dictation's job and answers it as the AI worker does
// when its fast reader is unsure: with a job of Whisper's own holding the
// words heard, which is claimed and returned.
func handToWhisper(t *testing.T, a *testApp, conn *pgx.Conn, id string, text *string) claimedJob {
	t.Helper()
	ctx := context.Background()
	job := claimAIJobWhere(t, conn, "dictationId", id)
	var sent api.DictationWhisperJob
	require.NoError(t, json.Unmarshal(job.Payload, &sent), "the fields of dictation.transcribe are Whisper's too")
	sent.Text, sent.ReadAgainBy = text, new(time.Now().Add(time.Minute))
	sent.Seconds, sent.ReadSeconds = new(float32(14.5)), new(float32(0.75))
	body, err := json.Marshal(sent)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `SELECT job_enqueue($1, 'ai', $2, $3::jsonb, $4)`, job.TenantID, string(api.JobKindDictationWhisper), string(body), job.RequestID)
	require.NoError(t, err)
	var done bool
	require.NoError(t, conn.QueryRow(ctx, `SELECT job_complete($1, 'python-test')`, job.ID).Scan(&done))
	runCoreJobsUntilIdle(t, a, job.TenantID)
	assert.Equal(t, api.DictationStatusReading, a.dictationStatus(t, id), "still being read, by Whisper")
	return claimAIJobWhere(t, conn, "dictationId", id)
}

func (a *testApp) dictationStatus(t *testing.T, id string) api.DictationStatus {
	t.Helper()
	var status string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT status FROM dictation WHERE id = $1`, id).Scan(&status))
	return api.DictationStatus(status)
}

// English the fast reader is unsure of is read again by Whisper: a second
// reading given up on every attempt (Whisper down, the recording gone) leaves
// the words of the first, never a hole in the call; with no words it fails
// like any other reading, its recording kept to read again.
func TestASecondReadingGivenUpKeepsTheWordsOfTheFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	send := func() api.Dictation {
		res := a.dictateWith(token, webmRecording, "keep", "true")
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var d api.Dictation
		res.JSON(&d)
		return d
	}

	d := send()
	job := handToWhisper(t, a, aiConn, d.Id, new("She can start in one month."))
	failAIJob(t, aiConn, job, false, "RuntimeError: whisper.cpp stopped")
	runCoreJobsUntilIdle(t, a, job.TenantID)
	got := a.dictation(token, d.Id)
	assert.Equal(t, api.DictationStatusDone, got.Status)
	assert.Equal(t, "She can start in one month.", got.Text.MustGet())
	assert.InDelta(t, 14.5, got.Seconds.MustGet(), 0.01)
	assert.Nil(t, dictationKey(t, d.Id), "its recording deleted, as once read")
	reader, seconds := readBy(t, d.Id)
	assert.Equal(t, "parakeet", *reader)
	assert.InDelta(t, 0.75, *seconds, 0.001)

	d = send()
	job = handToWhisper(t, a, aiConn, d.Id, nil)
	failAIJob(t, aiConn, job, false, "RuntimeError: whisper.cpp stopped")
	runCoreJobsUntilIdle(t, a, job.TenantID)
	got = a.dictation(token, d.Id)
	assert.Equal(t, api.DictationStatusFailed, got.Status)
	assert.True(t, got.Retryable, "read again when the browser asks")
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token, nil).Status)
}

func readBy(t *testing.T, id string) (reader *string, seconds *float64) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT reader, read_seconds FROM dictation WHERE id = $1`, id).Scan(&reader, &seconds))
	return reader, seconds
}

// Settings › System says how fast recordings are read, to the agency that
// runs the server only: every company's counts and times of the last hour,
// never a word of them. Falling behind (a piece waiting over 90 seconds, or
// slow words) is a problem there and in the alert email, and ends when the
// reading keeps up again.
// (Not parallel: the speed is the server's.)
func TestTheServerChecksSayHowFastCallsAreRead(t *testing.T) {
	ctx := context.Background()
	op := testutil.Current.NewTenant(t, api.RoleOwner)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	db := testutil.Current.Admin
	clear := func() { _, _ = db.Exec(context.Background(), `DELETE FROM dictation`) }
	clear()
	t.Cleanup(clear)
	aiConn := aiConnFor(t)
	speech := func() (api.SpeechSpeed, []string) { // a new app: the checks are kept half a minute
		a := newTestApp(t, map[string]string{"HP_BACKUP_TENANT": op.ID})
		var st api.SystemStatus
		res := a.request(http.MethodGet, "/v1/settings/system", op.Users[api.RoleOwner].Token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.NotContains(t, string(res.Body), "one month", "never what was said")
		res.JSON(&st)
		sc := st.Server.MustGet()
		return sc.Speech.MustGet(), problemsAbout(sc.Problems, "speech")
	}
	a := newTestApp(t, map[string]string{"HP_BACKUP_TENANT": op.ID})
	var st api.SystemStatus
	a.request(http.MethodGet, "/v1/settings/system", other.Users[api.RoleOwner].Token, nil).JSON(&st)
	assert.True(t, st.Server.IsNull(), "another company sees none of it")

	got, problems := speech()
	assert.Zero(t, got.Pieces)
	assert.False(t, got.Behind, "no speech in the last hour: nothing wrong")
	assert.True(t, got.WordsAfterSeconds.IsNull())
	assert.Empty(t, problems)

	// Recordings of another company, each read by one of the readers.
	token := other.Users[api.RoleRecruiter].Token
	read := func(language string, reader api.DictationReader, seconds, took float32, wait time.Duration) string {
		res := a.dictateWith(token, webmRecording, "language", language)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var d api.Dictation
		res.JSON(&d)
		answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", d.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
			DictationId: d.Id, Text: nullable.NewNullableWithValue("Notice period one month."), Error: nullable.NewNullNullable[string](),
			Seconds: nullable.NewNullableWithValue(seconds), Reader: &reader, ReadSeconds: &took,
		})
		_, err := db.Exec(ctx, `UPDATE dictation SET asked_at = finished_at - make_interval(secs => $2) WHERE id = $1`, d.Id, wait.Seconds())
		require.NoError(t, err)
		return d.Id
	}
	id := read("en", api.DictationReaderParakeet, 15, 0.5, time.Second)
	reader, seconds := readBy(t, id)
	assert.Equal(t, "parakeet", *reader)
	assert.InDelta(t, 0.5, *seconds, 0.001)
	read("en", api.DictationReaderParakeet, 15, 1, 2*time.Second)
	read("en", api.DictationReaderBoth, 15, 8, 3*time.Second)
	read("ms", api.DictationReaderWhisper, 20, 10, 12*time.Second)
	read("en", api.DictationReaderWhisper, 20, 10, 100*time.Second)
	old := read("en", api.DictationReaderWhisper, 20, 10, time.Second)
	_, err := db.Exec(ctx, `UPDATE dictation SET asked_at = now() - interval '61 minutes' WHERE id = $1`, old)
	require.NoError(t, err)

	got, problems = speech()
	assert.Equal(t, 5, got.Pieces, "the last hour's")
	assert.Equal(t, 2, got.ParakeetPieces)
	assert.Equal(t, 1, got.ReadAgain)
	assert.Equal(t, 2, got.WhisperPieces)
	assert.Equal(t, 1, got.EnglishByWhisper)
	assert.InDelta(t, 20, got.ParakeetTimesFaster.MustGet(), 0.01)
	assert.InDelta(t, 2, got.WhisperTimesFaster.MustGet(), 0.01)
	assert.InDelta(t, 3, got.WordsAfterSeconds.MustGet(), 0.1)
	assert.Greater(t, got.SlowestSeconds.MustGet(), float32(60))
	assert.False(t, got.Behind, "too few to judge by the slowest")
	assert.Empty(t, problems)

	for _, language := range []string{"en", "en", "ms", "zh"} {
		read(language, api.DictationReaderParakeet, 20, 1, 3*time.Second)
	}
	read("en", api.DictationReaderWhisper, 20, 10, 100*time.Second)
	got, problems = speech()
	assert.Equal(t, 6, got.ParakeetPieces, "in any language")
	assert.InDelta(t, 3, got.WordsAfterSeconds.MustGet(), 0.1)
	assert.True(t, got.Behind, "ten pieces, the slowest over a minute")
	require.Len(t, problems, 1)
	assert.Contains(t, problems[0], "Recorded calls are read too slowly: the slowest words of the last hour came 100 seconds after")

	// A single short call, every piece of it read by Whisper, as on 28 December
	// 2026: words came after about a minute, and nobody was told. Five are enough to tell.
	clear()
	late := func(n int, wait time.Duration) {
		for range n {
			read("en", api.DictationReaderWhisper, 20, 10, wait)
		}
	}
	late(4, 25*time.Second)
	got, _ = speech()
	assert.False(t, got.Behind, "four: a moment's hitch")
	late(1, 25*time.Second)
	got, problems = speech()
	assert.True(t, got.Behind, "words usually come after a few seconds")
	require.Len(t, problems, 1)
	assert.Contains(t, problems[0], "words usually came 25 seconds after the speech was sent, not within a few")
	clear()
	late(9, 14*time.Second)
	got, _ = speech()
	assert.False(t, got.Behind, "a busy moment")

	// A piece waiting over 90 seconds now, and no longer once it is read.
	clear()
	res := a.dictateWith(token, webmRecording)
	var d api.Dictation
	res.JSON(&d)
	alert := func() []alerts.Problem {
		p, err := a.modules.Dictations.AlertProblems(ctx)
		require.NoError(t, err)
		return p
	}
	assert.Empty(t, alert(), "just sent")
	for since, behind := range map[string]bool{"85 seconds": false, "95 seconds": true, "16 minutes": false} {
		_, err := db.Exec(ctx, `UPDATE dictation SET asked_at = now() - $2::interval WHERE id = $1`, d.Id, since)
		require.NoError(t, err)
		if p := alert(); behind {
			require.Len(t, p, 1, since)
			assert.Equal(t, "speech-behind", p[0].Key)
			assert.Contains(t, p[0].Text, "1 recording(s) of speech have waited over 90 seconds")
			got, problems = speech()
			assert.Equal(t, 1, got.Waiting)
			assert.Equal(t, []string{p[0].Text}, problems, "the page says what the email does")
		} else {
			assert.Empty(t, p, since)
		}
	}
	_, err = db.Exec(ctx, `UPDATE dictation SET asked_at = now() - interval '95 seconds' WHERE id = $1`, d.Id)
	require.NoError(t, err)
	require.Len(t, alert(), 1)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", d.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullableWithValue("Yes."), Error: nullable.NewNullNullable[string](), Seconds: nullable.NewNullNullable[float32](),
	})
	assert.Empty(t, alert(), "read: the problem is over")

	// The worker's alert emails ask it (app.go), as Settings does (modules.go).
	assert.NotPanics(t, func() { _, _, _ = a.modules.Dictations.Speed(ctx, testutil.Current.App) })
}

// A recording sent again counts its wait afresh: the hours it waited for
// someone to ask again are not the reader's.
func TestADictationReadAgainCountsItsWaitAfresh(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	res := a.dictateWith(token, webmRecording, "keep", "true")
	var d api.Dictation
	res.JSON(&d)
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "dictationId", d.Id), api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullNullable[string](), Error: nullable.NewNullableWithValue("Not read in time."),
		Seconds: nullable.NewNullNullable[float32](), Temporary: new(true),
	})
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE dictation SET asked_at = now() - interval '10 minutes' WHERE id = $1`, d.Id)
	require.NoError(t, err)
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token, nil).Status)
	var waited float64
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT extract(epoch FROM now() - asked_at) FROM dictation WHERE id = $1`, d.Id).Scan(&waited))
	assert.Less(t, waited, 60.0)
}
