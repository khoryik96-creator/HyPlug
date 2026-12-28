package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// askedNames claims the job that reads a dictation; the names in it, nil
// when it has none.
func askedNames(t *testing.T, job claimedJob) []string {
	t.Helper()
	var asked map[string]json.RawMessage
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	raw, there := asked["names"]
	if !there {
		return nil
	}
	var names []string
	require.NoError(t, json.Unmarshal(raw, &names))
	return names
}

// The page of a call sends the names that may be said in it, so they come
// out as HyPlug spells them. They reach the reader with that one recording,
// and are kept nowhere: not with the dictation, not in the audit log, and
// not in the job once it is done.
func TestTheNamesOfACallReachItsReaderAndAreKeptNowhere(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	res := a.dictateWith(token, webmRecording, "names", "Nurul Ain binti Hassan", "keep", "true",
		"names", "  Contoh \t Logistik ", "names", "", "names", "Nurul Ain binti Hassan")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var d api.Dictation
	res.JSON(&d)
	job := claimAIJobWhere(t, aiConn, "dictationId", d.Id)
	assert.Equal(t, []string{"Nurul Ain binti Hassan", "Contoh Logistik"}, askedNames(t, job), "tidied, each once")

	// Not read in time. Read again, it needs them again.
	answerAIJob(t, a, aiConn, job, api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullNullable[string](), Error: nullable.NewNullableWithValue("Not read in time."),
		Seconds: nullable.NewNullNullable[float32](), Temporary: new(true),
	})
	retry := func(body string) *response {
		return a.request(http.MethodPost, "/v1/dictations/"+d.Id+"/retry", token, strings.NewReader(body), "Content-Type", "application/json")
	}
	assert.Equal(t, http.StatusBadRequest, retry(`{"names": ["`+strings.Repeat("a", 81)+`"]}`).Status)
	res = retry(`{"names": ["Dana Lim", " Dana  Lim", "Contoh Logistik"]}`)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	again := claimAIJobWhere(t, aiConn, "dictationId", d.Id)
	assert.Equal(t, []string{"Dana Lim", "Contoh Logistik"}, askedNames(t, again))

	ctx, admin := context.Background(), testutil.Current.Admin
	var row, audited string
	require.NoError(t, admin.QueryRow(ctx, `SELECT to_jsonb(d)::text FROM dictation d WHERE id = $1`, d.Id).Scan(&row))
	require.NoError(t, admin.QueryRow(ctx, `SELECT string_agg(changes::text, ' ') FROM audit_log WHERE entity_id = $1`, d.Id).Scan(&audited))
	answerAIJob(t, a, aiConn, again, api.JobKindDictationTranscribed, api.DictationTranscribedJob{
		DictationId: d.Id, Text: nullable.NewNullableWithValue("Notice one month."), Error: nullable.NewNullNullable[string](),
		Seconds: nullable.NewNullableWithValue[float32](6),
	})
	var jobs string
	require.NoError(t, admin.QueryRow(ctx, `SELECT string_agg(payload::text, ' ') FROM job WHERE id = ANY($1)`,
		[]string{job.ID, again.ID}).Scan(&jobs))
	for where, kept := range map[string]string{"the dictation": row, "the audit log": audited, "its jobs": jobs} {
		require.NotEmpty(t, kept, where)
		for _, name := range []string{"Nurul", "Contoh", "Dana", "names"} {
			assert.NotContains(t, kept, name, where)
		}
	}

	// A recording without names is read as before.
	res = a.dictate(token, webmRecording, "")
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	res.JSON(&d)
	assert.Nil(t, askedNames(t, claimAIJobWhere(t, aiConn, "dictationId", d.Id)))
}

// More names than the reader has time for, or one no name is as long as,
// are refused by the server and never fail the job.
func TestTooManyNamesOrOneTooLongAreRefused(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	named := func(names ...string) *response {
		var fields []string
		for _, name := range names {
			fields = append(fields, "names", name)
		}
		return a.dictateWith(token, webmRecording, fields...)
	}
	many := make([]string, 61)
	for i := range many {
		many[i] = "Dana " + strings.Repeat("a", i+1)
	}
	long := strings.Repeat("明", 80) // four times the bytes of its letters at most
	for what, names := range map[string][]string{"61 names": many, "81 letters": {strings.Repeat("a", 81)}, "81 characters": {long + "明"}, "a page of text": {strings.Repeat("a b ", 5000)}} {
		res := named(names...)
		require.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", what, res.Body)
		assert.Contains(t, string(res.Body), `"names"`, what)
	}
	res := named(append(many[:59:59], long)...)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var d api.Dictation
	res.JSON(&d)
	assert.Len(t, askedNames(t, claimAIJobWhere(t, aiConn, "dictationId", d.Id)), 60)
}
