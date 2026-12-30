package app_test

// An archive résumé an owner chose the paid AI for, whose person is brought
// in before the AI has answered (1.254.15): what is paid for reaches the CV
// it became, and nothing is paid that no CV would get.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// chosenForTheAI is an archive with Tan (32) given to the AI and waiting for
// it, his résumé's text ready, and the counting stand-in.
func chosenForTheAI(t *testing.T) (a *testApp, tenant testutil.Tenant, ai *countingAI, tan string) {
	t.Helper()
	a = newTestApp(t, bigAllowance)
	tenant = testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, archiveWithResumes(), false)
	require.NoError(t, err)
	ai = newCountingAI(t, a, tenant.ID)
	ai.answers = []api.AiAnswer{{Key: "c3" + "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcd", Text: `{"jobs": []}`}}
	require.Equal(t, 1, a.readArchiveCVs(owner, map[string]any{"aiCvs": 1}).WithAi)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	return a, tenant, ai, archivePerson(t, tenant.ID, "32")
}

func (w *countingAI) doFor(kind api.JobKind, key, id string) {
	w.t.Helper()
	job := claimAIJobWhere(w.t, w.conn, key, id)
	require.Equal(w.t, string(kind), job.Kind)
	w.done[kind]++
	w.do(job)
}

func TestTheAIsAnswerReachesTheCVOfSomeoneBroughtInMeanwhile(t *testing.T) {
	t.Parallel()
	for name, order := range map[string]func(w *countingAI, person, doc string){
		"their CV read first": func(w *countingAI, person, doc string) {
			w.doFor(api.JobKindDocumentParseCv, "documentId", doc)
			w.doFor(api.JobKindJobadderCvRead, "personId", person)
		},
		"the archive read first": func(w *countingAI, person, _ string) {
			w.doFor(api.JobKindJobadderCvRead, "personId", person)
		},
		"both at once": func(w *countingAI, person, doc string) {
			details := claimAIJobWhere(w.t, w.conn, "documentId", doc) // being read, without the answer
			w.doFor(api.JobKindJobadderCvRead, "personId", person)
			w.do(details)
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a, tenant, ai, tan := chosenForTheAI(t)
			owner := tenant.Users[api.RoleOwner].Token
			brought := a.bringIn(owner, tan)
			runCoreJobsUntilIdle(t, a, tenant.ID)
			doc := adminText(t, `SELECT id FROM document WHERE tenant_id = $1 AND candidate_id = $2`, tenant.ID, brought.CandidateId)
			order(ai, tan, doc)
			ai.work()

			once := map[api.JobKind]int{api.JobKindJobadderCvRead: 1}
			assert.Equal(t, once, ai.paid, "paid for once")
			last := ai.readCVs[len(ai.readCVs)-1]
			assert.False(t, *last.UseAi)
			require.NotNil(t, last.AiAnswers, "read with what was paid for")
			assert.Equal(t, ai.answers, *last.AiAnswers)
			assert.LessOrEqual(t, len(ai.readCVs), 2)
			read := len(ai.readCVs)

			require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse", owner, nil).Status)
			ai.work()
			assert.Len(t, ai.readCVs, read+1)
			assert.Equal(t, once, ai.paid, "Read it again pays nothing either")
		})
	}
}

// The paid AI is not asked about a résumé no CV would get the answer of: its
// person was brought in without it, or its CV is in the Bin, or the AI has
// answered about that CV already.
func TestTheAIIsNotPaidForAnArchiveAnswerNoCVWouldGet(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a, tenant, ai, tan := chosenForTheAI(t)
	owner := tenant.Users[api.RoleOwner].Token
	brought := a.bringIn(owner, tan)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	doc := adminText(t, `SELECT id FROM document WHERE tenant_id = $1 AND candidate_id = $2`, tenant.ID, brought.CandidateId)
	run := adminText(t, `SELECT run_key FROM jobadder_cv_reading WHERE person_id = $1`, tan)
	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	take := func() bool {
		t.Helper()
		var ok bool
		require.NoError(t, ai.conn.QueryRow(ctx, `SELECT jobadder_cv_ai_take($1, $2, $3, 100)`, tenant.ID, tan, run).Scan(&ok))
		return ok
	}
	assert.True(t, take(), "his CV here gets it")

	exec(`UPDATE document SET binned_at = now(), is_main = false WHERE id = $1`, doc)
	assert.False(t, take(), "his CV is in the Bin")
	exec(`UPDATE document SET binned_at = NULL WHERE id = $1`, doc)
	exec(`UPDATE jobadder_cv_reading SET document_id = NULL WHERE person_id = $1`, tan)
	assert.False(t, take(), "brought in without this résumé")
	exec(`UPDATE jobadder_cv_reading SET document_id = $2 WHERE person_id = $1`, tan, doc)

	// A person asks for his CV: the AI answers about it here first.
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse", owner, nil).Status)
	ai.doFor(api.JobKindDocumentParseCv, "documentId", doc) // the free rules', asked for meanwhile
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse", owner, nil).Status)
	ai.doFor(api.JobKindDocumentParseCv, "documentId", doc)
	assert.Equal(t, map[api.JobKind]int{api.JobKindDocumentParseCv: 1}, ai.paid)
	assert.False(t, take(), "answered about already")
}
