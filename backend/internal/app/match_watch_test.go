package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola's alerts (1.218.0): every hour the open and on-hold jobs are checked
// for new possible candidates, as each job's owner. The first full check
// notes who is there already (no alert); someone found later as a strong or
// good match shows on the owner's Today list (not a teammate's), named,
// until they are put on the job; Bola reads the row as "Candidate n".
func TestBolaTellsTheOwnerWhenSomeoneNewCouldFitTheirJob(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	aiConn := aiConnFor(t)

	company := a.createCompany(rec, map[string]any{"name": "Bluewater Logistics"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Talent Acquisition Lead",
		"description": "Own hiring for our engineering teams: sourcing, interviews and offers."})
	a.createCandidate(rec, map[string]any{"firstName": "Aina", "lastName": "Yusof", "currentTitle": "Senior Recruiter"})
	// Cara was there all along, marked not for the job until later.
	cara := a.createCandidate(rec, map[string]any{"firstName": "Cara", "lastName": "Tan", "currentTitle": "Headhunter"})
	res := a.request(http.MethodPut, "/v1/matches/dismissals", rec, map[string]any{"jobId": job.Id, "candidateId": cara.Id})
	require.Less(t, res.Status, 300, "%s", res.Body)
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil) // meaning starts reading the company's candidates
	readByMeaning(t, a, aiConn, tenant.ID)

	watch := func() {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, tenant.ID)
		require.NoError(t, err)
		queued, err := a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
		require.NoError(t, err)
		require.True(t, queued)
		again, err := a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
		require.NoError(t, err)
		assert.False(t, again, "one check waits per company")
		runCoreJobsUntilIdle(t, a, tenant.ID)
	}
	alerts := func() (n, baseline int) {
		t.Helper()
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FILTER (WHERE NOT baseline), count(*) FILTER (WHERE baseline)
			FROM match_alert WHERE tenant_id = $1 AND job_id = $2`, tenant.ID, job.Id).Scan(&n, &baseline))
		return n, baseline
	}
	matchRows := func(token string) []api.TodayItem {
		t.Helper()
		var out []api.TodayItem
		for _, it := range a.today(token, "").Items {
			if it.Kind == api.TodayKindPossibleMatch {
				out = append(out, it)
			}
		}
		return out
	}

	watch() // the job is read by meaning first: no check yet
	n, baseline := alerts()
	assert.Zero(t, n+baseline, "nobody noted while the job is being read")
	_, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("talent acquisition lead"), Family: str("recruitment")})
	require.True(t, ok, "the check asked for the job to be read")

	watch() // the first full check: Aina was there already
	n, baseline = alerts()
	assert.Equal(t, 0, n)
	assert.Equal(t, 1, baseline, "who was there already is noted, with no alert")
	assert.Empty(t, matchRows(rec))

	// New CVs are read by meaning once their reading is done.
	newCV := func(first, last, title, text string) api.Candidate {
		c := a.createCandidate(rec, map[string]any{"firstName": first, "lastName": last, "currentTitle": title})
		doc := withCV(t, a, aiConn, rec, c.Id, text)
		answerAIJob(t, a, aiConn, claimAIJobFor(t, aiConn, doc), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
			DocumentId: doc, Profile: nullable.NewNullNullable[api.ParsedProfile](), ErrorMessage: nullable.NewNullableWithValue("nothing found"),
		})
		return c
	}
	bea := newCV("Bea", "Lim", "Talent Acquisition Specialist", "Recruitment and talent acquisition: sourcing, headhunting and hiring.")
	newCV("Ben", "Ng", "Accountant", "Bookkeeping, ledger reconciliations and audit support.") // not a fit
	readByMeaning(t, a, aiConn, tenant.ID)
	watch()
	n, baseline = alerts()
	assert.Equal(t, 1, n, "only Bea is new, and only once")
	assert.Equal(t, 1, baseline)
	watch()
	n, _ = alerts()
	assert.Equal(t, 1, n, "a later check does not note her again")

	// Cara shows up once undone, but she was in HyPlug before the job's first check: no alert.
	res = a.request(http.MethodDelete, "/v1/matches/dismissals?jobId="+job.Id+"&candidateId="+cara.Id, rec, nil)
	require.Less(t, res.Status, 300, "%s", res.Body)
	watch()
	n, baseline = alerts()
	assert.Equal(t, 1, n, "someone there all along is not new, however the ranking shifts")
	assert.Equal(t, 2, baseline, "she is noted, with no alert")

	rows := matchRows(rec)
	require.Len(t, rows, 1)
	row := rows[0]
	var title strings.Builder
	for _, part := range row.Title {
		title.WriteString(part.Text)
	}
	assert.Equal(t, "1 possible candidate for Talent Acquisition Lead · Bluewater Logistics", title.String())
	assert.Equal(t, "Bea Lim", row.Why)
	assert.Equal(t, "Possible match", row.Label)
	assert.Equal(t, "#/jobs/"+job.Id, row.Action.Href)
	assert.Empty(t, matchRows(owner), "only the job's owner is told")

	// Bola reads the row, the name as a label.
	res = a.ask(rec, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What should I do today?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var answer api.AssistantAnswer
	res.JSON(&answer)
	asked := aiAnswers(t, a, aiConn, answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	var seen strings.Builder
	for _, s := range asked.Sections {
		seen.WriteString(s.Title + "\n" + s.Text + "\n")
	}
	assert.Contains(t, seen.String(), "1 possible candidate for Talent Acquisition Lead")
	assert.NotContains(t, seen.String(), "Bea", "no names reach the AI")
	assert.Regexp(t, `Candidate \d+`, seen.String())

	a.addToJob(rec, job.Id, bea.Id)
	assert.Empty(t, matchRows(rec), "once on the job, no longer an alert")
}

// Done on a Possible match row holds until someone new is found: putting
// the newest of those found on the job does not bring the row back with the
// rest (its key is the newest noted, shown or not).
func TestAPossibleMatchDoneStaysDoneWhenTheNewestIsPutOnTheJob(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Bluewater Logistics"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Talent Acquisition Lead"})
	older := a.createCandidate(rec, map[string]any{"firstName": "Aina", "lastName": "Yusof"})
	newer := a.createCandidate(rec, map[string]any{"firstName": "Bea", "lastName": "Lim"})
	note := func(candidateID, ago string) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO match_alert (tenant_id, job_id, candidate_id, found_at)
			VALUES ($1, $2, $3, now() - $4::interval)`, tenant.ID, job.Id, candidateID, ago)
		require.NoError(t, err)
	}
	rows := func() []api.TodayItem {
		t.Helper()
		var out []api.TodayItem
		for _, it := range a.today(rec, "").Items {
			if it.Kind == api.TodayKindPossibleMatch {
				out = append(out, it)
			}
		}
		return out
	}
	note(older.Id, "2 hours")
	note(newer.Id, "1 hour")
	got := rows()
	require.Len(t, got, 1)
	assert.Equal(t, "Bea Lim, Aina Yusof", got[0].Why)
	res := a.markToday(rec, got[0].Key, "done")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Empty(t, rows())

	a.addToJob(rec, job.Id, newer.Id)
	assert.Empty(t, rows(), "nobody new was found: Done holds")

	someone := a.createCandidate(rec, map[string]any{"firstName": "Farah", "lastName": "Aziz"})
	note(someone.Id, "0 minutes")
	got = rows()
	require.Len(t, got, 1, "someone new makes the row anew")
	assert.Equal(t, "Farah Aziz, Aina Yusof", got[0].Why)
}

// A job whose owner may not find candidates (no documents:read) is passed
// over: nothing is noted, and its first check is still to come.
func TestBolaWatchPassesOverAJobItsOwnerMayNotSearch(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Accountant", "description": "Bookkeeping and ledger reconciliations."})
	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionDocumentsRead)
	a.setRole(tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)

	queued, err := a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
	require.NoError(t, err)
	require.True(t, queued)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var baselined bool
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT baselined_at IS NOT NULL FROM match_watch WHERE tenant_id = $1 AND job_id = $2`,
		tenant.ID, job.Id).Scan(&baselined))
	assert.False(t, baselined, "waits an hour, its first check still to come")
}

// Without the meaning model in the AI worker, a job still has its first
// full check (only the AI check's strong fits can be noted then), instead
// of waiting for a model that may never come.
func TestBolaWatchChecksJobsWithoutTheMeaningModel(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnFor(t)
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Accountant", "description": "Bookkeeping and ledger reconciliations."})

	watch := func() {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, tenant.ID)
		require.NoError(t, err)
		_, err = a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
		require.NoError(t, err)
		runCoreJobsUntilIdle(t, a, tenant.ID)
	}
	baselined := func() bool {
		t.Helper()
		var done bool
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT baselined_at IS NOT NULL FROM match_watch WHERE tenant_id = $1 AND job_id = $2`,
			tenant.ID, job.Id).Scan(&done))
		return done
	}
	watch() // asks for the job to be read by meaning
	assert.False(t, baselined(), "waits while the job is being read")
	asked, ok := claimAIJobOfKind(t, aiConn, tenant.ID, api.JobKindMeaningReadQuery)
	require.True(t, ok)
	var q api.MeaningReadQueryJob
	require.NoError(t, json.Unmarshal(asked.Payload, &q))
	yes := true
	answerAIJob(t, a, aiConn, asked, api.JobKindMeaningQueryRead, api.MeaningQueryReadJob{
		QueryId: q.QueryId, Model: "none", Unavailable: &yes, Needs: []api.MeaningNeedRead{},
	})
	watch()
	assert.True(t, baselined(), "no model: checked on what there is")
}

// Once the possible candidates come in the order learned from the AI's
// scores, the owner is still told of the best by meaning, also when more
// than a list's worth of others come before them there.
func TestBolaTellsOfAStrongMatchTheLearnedOrderPutsLast(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnFor(t)
	company := a.createCompany(rec, map[string]any{"name": "Bluewater Logistics"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Recruitment Manager", "description": "Lead the hiring of our depots."})
	for range 24 {
		a.createCandidate(rec, map[string]any{"firstName": "Example", "currentTitle": "Recruitment Executive"})
	}
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	readByMeaning(t, a, aiConn, tenant.ID)
	suggestionsFor(t, a, rec, job.Id)
	_, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("recruitment manager"), Family: str("recruitment")})
	require.True(t, ok)
	weight := make([]float64, 15)
	weight[9] = 10 // for each level below the job's: what the AI liked here
	lesson, err := json.Marshal(map[string]any{"version": 1, "usual": make([]float64, 15), "spread": slices.Repeat([]float64{1}, 15), "weight": weight, "base": 40, "lineAt0": 0, "lineBy": 100})
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `INSERT INTO match_learning (tenant_id, active, readings, jobs, agreement, before, space, learned, learned_at, due_at)
		VALUES ($1, true, 200, 10, 0.9, 0.8, 'stand-in', $2, now(), now() + interval '7 days')`, tenant.ID, lesson)
	require.NoError(t, err)
	watch := func() {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, tenant.ID)
		require.NoError(t, err)
		queued, err := a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
		require.NoError(t, err)
		require.True(t, queued)
		runCoreJobsUntilIdle(t, a, tenant.ID)
	}
	watch() // the first full check

	bea := a.createCandidate(rec, map[string]any{"firstName": "Bea", "lastName": "Lim", "currentTitle": "Recruitment Manager"})
	doc := withCV(t, a, aiConn, rec, bea.Id, "Recruitment and talent acquisition: sourcing, headhunting and hiring.")
	answerAIJob(t, a, aiConn, claimAIJobFor(t, aiConn, doc), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
		DocumentId: doc, Profile: nullable.NewNullNullable[api.ParsedProfile](), ErrorMessage: nullable.NewNullableWithValue("nothing found"),
	})
	require.Equal(t, 1, readByMeaning(t, a, aiConn, tenant.ID))
	listed := suggestionsFor(t, a, rec, job.Id).Items
	require.Len(t, listed, 20)
	for _, s := range listed {
		require.False(t, s.Expected.IsNull(), "in the learned order")
		require.NotEqual(t, bea.Id, s.CandidateId, "after the twenty the list shows")
	}
	watch()
	var told []string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT coalesce(array_agg(candidate_id), '{}') FROM match_alert WHERE tenant_id = $1 AND job_id = $2 AND NOT baseline`,
		tenant.ID, job.Id).Scan(&told))
	assert.Equal(t, []string{bea.Id}, told)
}
