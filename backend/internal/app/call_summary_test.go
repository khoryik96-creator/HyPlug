package app_test

// A full call's summary (1.202.0): short points under fixed headings, written
// by the AI from the whole call with its salary taken out, as sensitive as
// the call.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// summaryCall is an invented call, its pay said in words and figures.
const summaryCall = "So what made you look? No growth since the merger at Kopi Jaya. And the package? " +
	"I'm on eight thousand two hundred, with 2 months bonus. Expecting around RM 9,500, or 8.5 basic at least. " +
	"My notice is 1 month. Reach me at nurul.test@example.com or 012-345 6789. I'm worried about long travel. " +
	"Okay, I'll send your CV to the client on Friday."

// fullCallOf saves a screening call with its whole call kept, and returns the full call's note.
func fullCallOf(t *testing.T, a *testApp, token, firstName string) api.Note {
	t.Helper()
	c := a.createCandidate(token, map[string]any{"firstName": firstName})
	res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", token,
		map[string]any{"version": c.Version, "notes": "RFL: No growth since the merger.", "transcript": summaryCall})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for _, n := range a.notesFor(token, c.Id).Items {
		if n.Kind == api.NoteKindTranscript {
			return n
		}
		assert.Nil(t, n.Summary, "only a full call has a summary")
	}
	t.Fatal("no full call kept")
	return api.Note{}
}

func (a *testApp) callSummary(token, noteID string, status int) api.CallSummary {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/call-summaries/"+noteID, token, nil)
	require.Equal(a.t, status, res.Status, "%s", res.Body)
	var s api.CallSummary
	if status == http.StatusOK {
		res.JSON(&s)
	}
	return s
}

func summaryWritten(noteID string, run int, sections []api.CallSummarySection, why string) api.CallSummaryWrittenJob {
	out := api.CallSummaryWrittenJob{NoteId: noteID, Run: run, Sections: sections, Model: nullable.NewNullableWithValue("some-model"),
		InputTokens: 900, OutputTokens: 120, Error: nullable.NewNullNullable[string]()}
	if why != "" {
		out.Error = nullable.NewNullableWithValue(why)
	}
	return out
}

// A full call saved while the AI is on is summarised: the AI never reads its
// salary or contact details, the summary comes back as headings and points
// in their order, only those who may read the call read it (the database
// too), and the audit log says it was written, never its words.
func TestAFullCallIsSummarisedWithoutItsSalary(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleHiringManager)
	token := tenant.Users[api.RoleRecruiter].Token
	call := fullCallOf(t, a, token, "Nurul")
	require.NotNil(t, call.Summary)
	assert.Equal(t, api.CallSummaryStatusWriting, call.Summary.Status, "asked for as the call is saved")

	job := claimAIJobWhere(t, aiConn, "noteId", call.Id)
	require.Equal(t, string(api.JobKindCallSummaryWrite), job.Kind)
	var asked api.CallSummaryWriteJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	for _, gone := range []string{"eight thousand", "9,500", "8.5", "2 months bonus", "nurul.test@example.com", "345 6789"} {
		assert.NotContains(t, asked.Text, gone, "no salary or contact details reach the AI")
	}
	for _, kept := range []string{"No growth since the merger at Kopi Jaya.", "My notice is 1 month.", "I'm worried about long travel."} {
		assert.Contains(t, asked.Text, kept)
	}
	assert.Equal(t, 1, asked.Run)
	var held int
	require.NoError(t, database.InTx(context.Background(), a.deps.Pool, authz.System(tenant.ID), func(tx pgx.Tx) error {
		return tx.QueryRow(context.Background(), `SELECT job_ai_inflight(ARRAY['call_summary.write', 'call_summary.written'])`).Scan(&held)
	}))
	assert.Equal(t, 1, held, "it holds part of the AI limits while it waits")

	answerAIJob(t, a, aiConn, job, api.JobKindCallSummaryWritten, summaryWritten(call.Id, 1, []api.CallSummarySection{
		{Heading: api.CallSummaryHeadingNextSteps, Points: []string{"- CV goes to the client on Friday."}},
		{Heading: api.CallSummaryHeadingSituation, Points: []string{"No growth since the merger at Kopi Jaya", "**Expects RM 9,500**"}},
		{Heading: api.CallSummaryHeadingAvailability, Points: []string{"One month notice", "One month notice"}},
	}, ""))
	want := []api.CallSummarySection{
		{Heading: api.CallSummaryHeadingSituation, Points: []string{"No growth since the merger at Kopi Jaya", "Expects [amount removed]"}},
		{Heading: api.CallSummaryHeadingAvailability, Points: []string{"One month notice"}},
		{Heading: api.CallSummaryHeadingNextSteps, Points: []string{"CV goes to the client on Friday."}},
	}
	got := a.callSummary(token, call.Id, http.StatusOK)
	assert.Equal(t, api.CallSummaryStatusDone, got.Status)
	assert.Equal(t, want, got.Sections, "in the headings' order, once each, no marks, never an amount")
	for _, n := range a.notesFor(token, fullCallCandidate(t, call)).Items {
		if n.Id == call.Id {
			require.NotNil(t, n.Summary)
			assert.Equal(t, want, n.Summary.Sections, "shown with the call")
		}
	}

	for _, role := range []api.Role{api.RoleSourcer, api.RoleHiringManager} {
		a.callSummary(tenant.Users[role].Token, call.Id, http.StatusNotFound)
		res := a.request(http.MethodPost, "/v1/call-summaries/"+call.Id, tenant.Users[role].Token, nil)
		assert.Equal(t, http.StatusNotFound, res.Status, "%s may not see the call, so nor its summary: %s", role, res.Body)
	}
	ctx := context.Background()
	count := func(p authz.Principal) (n int) {
		require.NoError(t, database.InTx(ctx, a.deps.Pool, p, func(tx pgx.Tx) error {
			return tx.QueryRow(ctx, `SELECT count(*) FROM call_summary WHERE note_id = $1`, call.Id).Scan(&n)
		}))
		return n
	}
	assert.Equal(t, 1, count(authz.System(tenant.ID)))
	assert.Equal(t, 0, count(authz.TenantOnly(tenant.ID)), "the database hides it from whoever may not read sensitive notes")

	var feature string
	var tokens int64
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT feature, input_tokens + output_tokens FROM ai_use WHERE source_id = $1`, call.Id).Scan(&feature, &tokens))
	assert.Equal(t, "call_notes", feature)
	assert.Equal(t, int64(1020), tokens)
	var actions, changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(action, ' ' ORDER BY created_at), string_agg(changes::text, ' ')
		FROM audit_log WHERE entity_type = 'note' AND entity_id = $1`, call.Id).Scan(&actions, &changes))
	assert.Equal(t, "note.summary_asked note.summarized", actions)
	for _, words := range []string{"Kopi", "Friday", "notice"} {
		assert.NotContains(t, changes, words, "never the summary's words")
	}
}

func fullCallCandidate(t *testing.T, n api.Note) string {
	t.Helper()
	require.Equal(t, api.NoteSubjectTypeCandidate, n.SubjectType)
	return n.SubjectId
}

// Summarize: a call with no summary (saved before summaries) is summarised on
// asking; one that failed (the AI worker gave up, or the AI could not) says
// why and can be asked again; an older run's answer is not kept; only a
// full call is summarised.
func TestSummarizeAsksAgainForAFullCallWithNoSummary(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	call := fullCallOf(t, a, token, "Aina")
	ctx := context.Background()
	// As a call saved before summaries: no summary, nothing queued.
	_, err := testutil.Current.Admin.Exec(ctx, `DELETE FROM job WHERE payload->>'noteId' = $1`, call.Id)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `DELETE FROM call_summary WHERE note_id = $1`, call.Id)
	require.NoError(t, err)
	assert.Equal(t, api.CallSummaryStatusNone, a.callSummary(token, call.Id, http.StatusOK).Status)

	summarize := func() api.CallSummary {
		res := a.request(http.MethodPost, "/v1/call-summaries/"+call.Id, token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var s api.CallSummary
		res.JSON(&s)
		return s
	}
	assert.Equal(t, api.CallSummaryStatusWriting, summarize().Status)
	failAIJob(t, aiConn, claimAIJobWhere(t, aiConn, "noteId", call.Id), true, "RuntimeError: killed")
	runCoreJobsUntilIdle(t, a, tenant.ID)
	failed := a.callSummary(token, call.Id, http.StatusOK)
	assert.Equal(t, api.CallSummaryStatusFailed, failed.Status, "not being written forever")
	assert.Equal(t, "The summary could not be written. Try again.", *failed.Error)

	assert.Equal(t, api.CallSummaryStatusWriting, summarize().Status, "Try again")
	second := claimAIJobWhere(t, aiConn, "noteId", call.Id)
	var asked api.CallSummaryWriteJob
	require.NoError(t, json.Unmarshal(second.Payload, &asked))
	assert.Equal(t, 2, asked.Run)
	assert.Equal(t, api.CallSummaryStatusWriting, summarize().Status, "one being written is not asked for twice")
	answerAIJob(t, a, aiConn, second, api.JobKindCallSummaryWritten, summaryWritten(call.Id, 2, nil, "the AI provider is not answering"))
	got := a.callSummary(token, call.Id, http.StatusOK)
	assert.Equal(t, api.CallSummaryStatusFailed, got.Status)
	assert.Equal(t, "the AI provider is not answering", *got.Error)

	summarize()
	third := claimAIJobWhere(t, aiConn, "noteId", call.Id)
	situation := []api.CallSummarySection{{Heading: api.CallSummaryHeadingSituation, Points: []string{"Payroll lead"}}}
	_, err = testutil.Current.Admin.Exec(ctx, `SELECT job_enqueue($1, 'core', 'call_summary.written', $2::jsonb, NULL)`, tenant.ID,
		mustJSON(t, summaryWritten(call.Id, 2, situation, "")))
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Equal(t, api.CallSummaryStatusWriting, a.callSummary(token, call.Id, http.StatusOK).Status, "an older run's answer is not kept")
	answerAIJob(t, a, aiConn, third, api.JobKindCallSummaryWritten, summaryWritten(call.Id, 3, situation, ""))
	got = a.callSummary(token, call.Id, http.StatusOK)
	assert.Equal(t, api.CallSummaryStatusDone, got.Status)
	assert.Equal(t, situation, got.Sections)
	assert.Equal(t, api.CallSummaryStatusDone, summarize().Status, "one written is sent back as it is")

	var other api.Note
	res := a.request(http.MethodPost, "/v1/notes", token, map[string]any{"subjectType": "candidate", "subjectId": call.SubjectId, "body": "Called back."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res.JSON(&other)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/call-summaries/"+other.Id, token, nil).Status, "only a full call")

	// A full call written as a note says, as it is saved, that it is being summarised.
	var kept api.Note
	res = a.request(http.MethodPost, "/v1/notes", token, map[string]any{"subjectType": "candidate", "subjectId": call.SubjectId,
		"kind": "transcript", "sensitive": true, "body": "We spoke about the move to Penang. My notice is 1 month."})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	res.JSON(&kept)
	require.NotNil(t, kept.Summary, "a full call has its summary, from the start")
	assert.Equal(t, api.CallSummaryStatusWriting, kept.Summary.Status)
	assert.Nil(t, other.Summary, "another note has none")
}

func mustJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	require.NoError(t, err)
	return string(b)
}

// With no AI provider set up, a full call is saved all the same, with no
// summary: it says the AI is off, and Summarize says so too.
func TestAFullCallWithNoAIProviderIsSavedWithoutASummary(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	call := fullCallOf(t, a, token, "Farah")
	require.NotNil(t, call.Summary)
	assert.Equal(t, api.CallSummaryStatusAiOff, call.Summary.Status)
	assert.Empty(t, call.Summary.Sections)
	var queued int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM job WHERE kind = 'call_summary.write' AND payload->>'noteId' = $1`, call.Id).Scan(&queued))
	assert.Zero(t, queued)
	res := a.request(http.MethodPost, "/v1/call-summaries/"+call.Id, token, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCALLSUMMARYAIOFF, res.Error().Error.Code)
}

// An answer that cannot be kept (a longer error than the table keeps, or
// one that keeps failing) never leaves the summary being written for ever:
// it is kept clipped, or the summary failed when its job is given up.
func TestACallSummaryAnswerThatCannotBeKeptStillEnds(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	ctx := context.Background()

	long := fullCallOf(t, a, token, "Mira")
	answer := summaryWritten(long.Id, 1, nil, strings.Repeat("the provider said no. ", 40))
	answer.Model = nullable.NewNullableWithValue(strings.Repeat("m", 300))
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "noteId", long.Id), api.JobKindCallSummaryWritten, answer)
	got := a.callSummary(token, long.Id, http.StatusOK)
	require.Equal(t, api.CallSummaryStatusFailed, got.Status, "kept, clipped")
	assert.LessOrEqual(t, len([]rune(*got.Error)), 500)
	assert.True(t, strings.HasPrefix(*got.Error, "the provider said no."))

	stuck := fullCallOf(t, a, token, "Hana")
	trigger := "test_no_ai_use_" + strings.ToLower(stuck.Id[len(stuck.Id)-8:])
	_, err := testutil.Current.Admin.Exec(ctx, `CREATE FUNCTION `+trigger+`() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.source_id = '`+stuck.Id+`' THEN RAISE EXCEPTION 'this use cannot be recorded'; END IF; RETURN NEW; END $$;
		CREATE TRIGGER `+trigger+` BEFORE INSERT ON ai_use FOR EACH ROW EXECUTE FUNCTION `+trigger+`()`)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DROP TRIGGER IF EXISTS `+trigger+` ON ai_use; DROP FUNCTION IF EXISTS `+trigger+`()`)
	})
	job := claimAIJobWhere(t, aiConn, "noteId", stuck.Id)
	_, err = testutil.Current.Admin.Exec(ctx, `SELECT job_enqueue($1, 'core', 'call_summary.written', $2::jsonb, NULL)`, tenant.ID,
		mustJSON(t, summaryWritten(stuck.Id, 1, []api.CallSummarySection{{Heading: api.CallSummaryHeadingSituation, Points: []string{"Payroll lead"}}}, "")))
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET max_attempts = 1 WHERE kind = 'call_summary.written' AND payload->>'noteId' = $1`, stuck.Id)
	require.NoError(t, err)
	var completed bool
	require.NoError(t, aiConn.QueryRow(ctx, `SELECT job_complete($1, 'python-test')`, job.ID).Scan(&completed))
	runCoreJobsUntilIdle(t, a, tenant.ID)
	got = a.callSummary(token, stuck.Id, http.StatusOK)
	assert.Equal(t, api.CallSummaryStatusFailed, got.Status, "not being written for ever")
	assert.Equal(t, "The summary could not be written. Try again.", *got.Error)
}
