package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// aiScored saves an AI scope check's answer for a job: each candidate's score and why ("": no reason given).
func aiScored(t *testing.T, tenantID, jobID string, ids []string, said func(id string) (fit int, why string)) {
	t.Helper()
	type result struct {
		CandidateID string   `json:"candidateId"`
		Fit         int      `json:"fit"`
		Verdict     string   `json:"verdict"`
		Reasons     []string `json:"reasons"`
		Gaps        []string `json:"gaps"`
	}
	results := make([]result, len(ids))
	for i, id := range ids {
		fit, why := said(id)
		results[i] = result{CandidateID: id, Fit: fit, Verdict: "possible", Reasons: []string{}, Gaps: []string{}}
		if why != "" {
			results[i].Reasons = []string{why}
		}
	}
	body, err := json.Marshal(results)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(context.Background(), `INSERT INTO talent_search (tenant_id, created_by, status, sent, results, job_id, finished_at)
		VALUES ($1, 'system', 'done', $2, $3, $4, now())`, tenantID, ids, body, jobID)
	require.NoError(t, err)
}

// learnNow runs the company's learning from the AI's scores, due or not.
func learnNow(t *testing.T, a *testApp, tenantID string) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE match_learning SET due_at = now() - interval '1 minute' WHERE tenant_id = $1`, tenantID)
	require.NoError(t, err)
	queued, err := a.modules.Matching.ScheduleLearning(context.Background(), tenantID)
	require.NoError(t, err)
	require.True(t, queued)
	again, err := a.modules.Matching.ScheduleLearning(context.Background(), tenantID)
	require.NoError(t, err)
	assert.False(t, again, "one at a time")
	runCoreJobsUntilIdle(t, a, tenantID)
}

func savedLesson(t *testing.T, tenantID string) string {
	t.Helper()
	var learned string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT coalesce(learned::text, '') FROM match_learning WHERE tenant_id = $1`,
		tenantID).Scan(&learned))
	return learned
}

// What the AI scored people for a company's jobs orders the possible
// candidates of its next job, whom the AI has not read: here the AI likes
// those a level below the job, whom the fixed rules put second. What the
// team decides changes nothing, and another company learns nothing from it.
func TestPossibleCandidatesLearnFromTheAIsScores(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	company := a.createCompany(rec, map[string]any{"name": "Contoh Talent Sdn Bhd"})
	scoreOf := map[string]int{"Lead Recruiter": 90, "Recruitment Manager": 60, "Senior Recruiter": 40, "Recruitment Executive": 15}
	titleOf := map[string]string{}
	var ids []string
	for title := range scoreOf {
		for range 5 {
			c := a.createCandidate(rec, map[string]any{"firstName": "Example", "currentTitle": title})
			titleOf[c.Id] = title
			ids = append(ids, c.Id)
		}
	}
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	require.Equal(t, 20, readByMeaning(t, a, aiConn, tenant.ID))
	job := func(where string) api.JobOrder {
		return a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Recruitment Manager", "description": "Lead the hiring of " + where + "."})
	}
	understood := api.MeaningUnderstood{Role: str("recruitment manager"), Family: str("recruitment")}
	learning := func(token string) api.MatchLearning { return *autoCheck(t, a, token).Learning }

	jobs := make([]api.JobOrder, 8)
	for i, where := range []string{"a warehouse in Johor", "nurses for the Ipoh hospital", "our Kuching branch", "a hotel's kitchen", "drivers and riders",
		"teachers in Melaka", "a new call centre", "the airport shops"} {
		jobs[i] = job(where)
		aiScored(t, tenant.ID, jobs[i].Id, ids, func(id string) (int, string) { return scoreOf[titleOf[id]], "Hires for shops" })
	}
	assert.False(t, learning(owner).InUse)

	learnNow(t, a, tenant.ID) // the jobs are read by meaning first
	assert.False(t, learning(owner).InUse)
	assert.True(t, learning(owner).LearnedAt.IsNull())
	readAll := func() {
		n := 0
		for ; ; n++ {
			if _, ok := readSearch(t, a, aiConn, tenant.ID, understood); !ok {
				break
			}
		}
		require.Positive(t, n)
	}
	readAll()

	next := job("the Penang office")
	suggestionsFor(t, a, rec, next.Id)
	readAll()
	before := suggestionsFor(t, a, rec, next.Id)
	require.Len(t, before.Items, 20)
	assert.Equal(t, "Recruitment Manager", before.Items[0].CurrentTitle.MustGet(), "by the fixed rules")
	assert.True(t, before.Items[0].Expected.IsNull())
	assert.False(t, before.Learning.InUse)

	learnNow(t, a, tenant.ID)
	got := learning(owner)
	assert.True(t, got.InUse)
	assert.Equal(t, 160, got.Scores)
	assert.Equal(t, 8, got.Jobs)
	assert.Greater(t, got.Agreement, got.Before)
	assert.False(t, got.LearnedAt.IsNull())

	after := suggestionsFor(t, a, rec, next.Id)
	require.Len(t, after.Items, 20)
	assert.True(t, after.Learning.InUse)
	for i, s := range after.Items {
		want := []string{"Lead Recruiter", "Recruitment Manager", "Senior Recruiter", "Recruitment Executive"}[i/5]
		assert.Equal(t, want, s.CurrentTitle.MustGet(), "place %d", i+1)
		assert.InDelta(t, scoreOf[want], s.Expected.MustGet(), 25, want)
		if want == "Senior Recruiter" {
			require.NotNil(t, s.ExpectedGaps, "why so low")
			assert.Equal(t, []string{"CV covers less of what the job asks for", "AI scored them below expectation on similar jobs"}, *s.ExpectedGaps,
				"their level is in the note already")
			assert.Contains(t, s.Mismatch.MustGet(), "More junior")
		}
	}
	// Those the AI reads next are those it would likely score best.
	res := a.request(http.MethodPost, "/v1/matches/scope-checks", rec, map[string]any{"jobId": next.Id, "count": 30})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var sent []string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT sent FROM talent_search WHERE job_id = $1`, next.Id).Scan(&sent))
	require.Len(t, sent, 20)
	assert.Equal(t, "Lead Recruiter", titleOf[sent[0]])

	// The team decides otherwise about everyone the AI liked: nothing is learned from that.
	lesson := savedLesson(t, tenant.ID)
	require.NotEmpty(t, lesson)
	for i, id := range ids {
		if titleOf[id] != "Lead Recruiter" {
			continue
		}
		require.Equal(t, http.StatusNoContent, a.request(http.MethodPut, "/v1/matches/dismissals", rec,
			map[string]any{"jobId": jobs[i%5].Id, "candidateId": id, "reason": "Not for us"}).Status)
		added := a.request(http.MethodPost, "/v1/jobs/"+jobs[(i+1)%5].Id+"/applications", rec, map[string]any{"candidateId": id})
		require.Equal(t, http.StatusCreated, added.Status, "%s", added.Body)
	}
	learnNow(t, a, tenant.ID)
	assert.JSONEq(t, lesson, savedLesson(t, tenant.ID))

	var audited string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'matching.learned'
		ORDER BY id DESC LIMIT 1`, tenant.ID).Scan(&audited))
	assert.JSONEq(t, `{"inUse": true, "scores": 160, "jobs": 8}`, audited)

	// The meaning model away for days: what was learned stays in use.
	for range 8 {
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE meaning_sweep SET unavailable_until = now() + interval '1 day' WHERE tenant_id = $1`, tenant.ID)
		require.NoError(t, err)
		learnNow(t, a, tenant.ID)
	}
	assert.True(t, learning(owner).InUse)
	assert.JSONEq(t, lesson, savedLesson(t, tenant.ID))
	var due time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT due_at FROM match_learning WHERE tenant_id = $1`, tenant.ID).Scan(&due))
	zone, err := time.LoadLocation("Asia/Kuala_Lumpur")
	require.NoError(t, err)
	due = due.In(zone)
	assert.Equal(t, "02:00", due.Format("15:04"), "tried every hour, then every night of the agency's")
	assert.WithinRange(t, due, time.Now(), time.Now().AddDate(0, 0, 1))

	other := testutil.Current.NewTenant(t, api.RoleOwner)
	assert.False(t, learning(other.Users[api.RoleOwner].Token).InUse)
	assert.Zero(t, learning(other.Users[api.RoleOwner].Token).Scores)
}

// The AI's reasons are learned from too: here one kind of recruiter fits
// half the jobs and another the rest, and only what the AI praised says
// which. Once it has read a few people for a job, those like the ones it
// praised come next, and their expected score says so.
func TestPossibleCandidatesLearnFromTheAIsReasons(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Contoh Talent Sdn Bhd"})
	kindOf := map[string]string{}
	ids := map[string][]string{}
	for _, kind := range []string{"Software", "Forecasts"} {
		for range 10 {
			c := a.createCandidate(rec, map[string]any{"firstName": "Example", "currentTitle": "Recruiter (" + kind + ")"})
			kindOf[c.Id], ids[kind] = kind, append(ids[kind], c.Id)
		}
	}
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	require.Equal(t, 20, readByMeaning(t, a, aiConn, tenant.ID))
	understood := api.MeaningUnderstood{Role: str("recruiter"), Family: str("recruitment")}
	readAll := func() {
		for {
			if _, ok := readSearch(t, a, aiConn, tenant.ID, understood); !ok {
				return
			}
		}
	}
	job := func(where string) api.JobOrder {
		return a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Recruiter", "description": "Look after the hiring of " + where + "."})
	}
	saidFor := func(kind string) func(string) (int, string) {
		return func(id string) (int, string) {
			if kindOf[id] != kind {
				return 25, "Recruiter"
			}
			return 85, map[string]string{"Software": "Hired software engineers: code, golang, react", "Forecasts": "Budgets, budgeting and forecasting of headcount"}[kind]
		}
	}
	everyone := append(append([]string{}, ids["Software"]...), ids["Forecasts"]...)
	for i, where := range []string{"Johor", "Ipoh", "Kuching", "Melaka", "Penang", "Klang", "Kedah", "Perak"} {
		aiScored(t, tenant.ID, job(where).Id, everyone, saidFor([]string{"Software", "Forecasts"}[i%2]))
	}
	learnNow(t, a, tenant.ID)
	readAll() // the jobs and what the AI praised, at once
	learnNow(t, a, tenant.ID)
	require.NotEmpty(t, savedLesson(t, tenant.ID))

	for _, kind := range []string{"Forecasts", "Software"} {
		next := job("the new " + kind + " office")
		read := append(append([]string{}, ids["Software"][:2]...), ids["Forecasts"][:2]...)
		aiScored(t, tenant.ID, next.Id, read, saidFor(kind))
		suggestionsFor(t, a, rec, next.Id)
		readAll()
		suggestionsFor(t, a, rec, next.Id)
		readAll()
		list := suggestionsFor(t, a, rec, next.Id)
		require.True(t, list.Learning.InUse)
		var unread []api.MatchSuggestion
		for _, s := range list.Items {
			if _, err := s.Scope.Get(); err != nil { // not read by the AI
				unread = append(unread, s)
			}
		}
		require.Len(t, unread, 16, "of %d", len(list.Items))
		for i, s := range unread {
			assert.Equal(t, i < 8, kindOf[s.CandidateId] == kind, "%s job, place %d", kind, i+1)
		}
		require.NotNil(t, unread[0].ExpectedReasons)
		assert.Contains(t, *unread[0].ExpectedReasons, "Like the people the AI scored best for this job")
		assert.Greater(t, unread[0].Expected.MustGet(), unread[15].Expected.MustGet()+10)
	}
}

// A learning whose claim was lost (its lease ran out, and another worker took
// it) stops, instead of learning twice at once.
func TestALearningThatIsNoLongerThisWorkersStops(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Contoh Talent Sdn Bhd"})
	c := a.createCandidate(rec, map[string]any{"firstName": "Example", "currentTitle": "Recruiter"})
	for range 30 {
		job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Recruiter", "description": "Hire drivers."})
		aiScored(t, tenant.ID, job.Id, []string{c.Id}, func(string) (int, string) { return 70, "Hires drivers" })
	}
	learn := a.modules.Matching.OutsideJobHandlers()[api.JobKindMatchLearn]
	err := learn(t.Context(), jobqueue.Job{ID: "job_gone", TenantID: tenant.ID, Worker: "this one", Lease: 3 * time.Millisecond})
	require.ErrorContains(t, err, "lease")
	require.NoError(t, learn(t.Context(), jobqueue.Job{TenantID: tenant.ID}))
}
