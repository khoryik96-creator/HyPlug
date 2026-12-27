package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// scorer is a company whose AI has scored people for its jobs, to learn from.
type scorer struct {
	t       *testing.T
	a       *testApp
	aiConn  *pgx.Conn
	tenant  testutil.Tenant
	rec     string
	company string
}

func newScorer(t *testing.T) scorer {
	t.Helper()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec := tenant.Users[api.RoleRecruiter].Token
	return scorer{t: t, a: a, aiConn: aiConnFor(t), tenant: tenant, rec: rec, company: a.createCompany(rec, map[string]any{"name": "Contoh Talent Sdn Bhd"}).Id}
}

// people adds n candidates with a title, read by meaning.
func (s scorer) people(n int, title string) []string {
	s.t.Helper()
	ids := make([]string, n)
	for i := range ids {
		ids[i] = s.a.createCandidate(s.rec, map[string]any{"firstName": "Example", "currentTitle": title}).Id
	}
	meaningStatus(s.t, s.a, s.rec) // starts the read-through the first time
	runSweepNow(s.t, s.a, s.tenant.ID)
	return ids
}

func (s scorer) job(title, where string) string {
	s.t.Helper()
	return s.a.createJob(s.rec, map[string]any{"companyId": s.company, "title": title, "description": "Look after the work of " + where + "."}).Id
}

// readAll reads by meaning everyone and every job that waits.
func (s scorer) readAll() {
	s.t.Helper()
	readByMeaning(s.t, s.a, s.aiConn, s.tenant.ID)
	for {
		if _, ok := readSearch(s.t, s.a, s.aiConn, s.tenant.ID, api.MeaningUnderstood{Role: str("recruiter"), Family: str("recruitment")}); !ok {
			return
		}
	}
}

// learn learns from the AI's scores, the jobs read by meaning first.
func (s scorer) learn() {
	s.t.Helper()
	s.readAll()
	learnNow(s.t, s.a, s.tenant.ID)
	s.readAll()
	learnNow(s.t, s.a, s.tenant.ID)
}

// list is a job's possible candidates once the job is read.
func (s scorer) list(jobID string) api.MatchSuggestionList {
	s.t.Helper()
	suggestionsFor(s.t, s.a, s.rec, jobID)
	s.readAll()
	suggestionsFor(s.t, s.a, s.rec, jobID) // compares with those read: their praise is read too
	s.readAll()
	return suggestionsFor(s.t, s.a, s.rec, jobID)
}

func (s scorer) remembered() map[string]int {
	s.t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT person, count(*) FROM match_memory, unnest(people) AS person
		WHERE tenant_id = $1 GROUP BY person`, s.tenant.ID)
	require.NoError(s.t, err)
	out := map[string]int{}
	for rows.Next() {
		var id string
		var n int
		require.NoError(s.t, rows.Scan(&id, &n))
		out[id] = n
	}
	require.NoError(s.t, rows.Err())
	return out
}

var places = []string{"Johor", "Ipoh", "Kuching", "Melaka", "Penang", "Klang", "Kedah", "Perak", "Sabah"}

// Fourteen people nothing tells apart but what the AI said of them on nine
// jobs: for the next one they come in that order, and their likely score
// says why. Who withdrew consent or is in the Bin is forgotten at the next
// learning, and another company remembers nothing.
func TestPossibleCandidatesRememberWhatTheAISaidOfThem(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	liked := map[string]bool{}
	ids := s.people(14, "Recruiter")
	for _, id := range ids[7:] {
		liked[id] = true
	}
	for _, where := range places {
		aiScored(t, s.tenant.ID, s.job("Recruiter", where), ids, func(id string) (int, string) {
			if liked[id] {
				return 85, ""
			}
			return 35, ""
		})
	}
	s.learn()
	next := s.job("Recruiter", "Langkawi")
	got := s.list(next)
	require.True(t, got.Learning.InUse)
	require.Len(t, got.Items, 14)
	for i, one := range got.Items {
		assert.Equal(t, i < 7, liked[one.CandidateId], "place %d", i+1)
		if i < 7 {
			require.NotNil(t, one.ExpectedReasons)
			assert.Contains(t, *one.ExpectedReasons, "AI scored them above expectation on other jobs")
		} else {
			require.NotNil(t, one.ExpectedGaps)
			assert.Contains(t, *one.ExpectedGaps, "AI scored them below expectation on other jobs")
		}
	}
	assert.Greater(t, got.Items[0].Expected.MustGet(), got.Items[13].Expected.MustGet()+25)

	// Used by someone else at this moment (the night's learning): nobody waits for them.
	busy, err := testutil.Current.Admin.Begin(t.Context())
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE meaning_query SET used_at = now() - interval '2 hours' WHERE tenant_id = $1`, s.tenant.ID)
	require.NoError(t, err)
	_, err = busy.Exec(t.Context(), `UPDATE meaning_query SET used_at = now() WHERE tenant_id = $1`, s.tenant.ID)
	require.NoError(t, err)
	free := time.AfterFunc(10*time.Second, func() { _ = busy.Rollback(context.Background()) })
	assert.Len(t, suggestionsFor(t, s.a, s.rec, next).Items, 14)
	assert.True(t, free.Stop(), "waited for it")
	require.NoError(t, busy.Rollback(t.Context()))

	before := s.remembered()
	require.Len(t, before, 14)
	assert.Equal(t, 9, before[ids[0]], "once for each job")
	owner := s.tenant.Users[api.RoleOwner].Token
	withdrawConsent(t, s.a, owner, ids[0])
	require.Equal(t, http.StatusCreated, s.a.bin(owner, map[string]any{"kind": "candidate", "id": ids[1]}).Status)
	learnNow(t, s.a, s.tenant.ID)
	after := s.remembered()
	assert.Len(t, after, 12)
	assert.NotContains(t, after, ids[0], "withdrew consent")
	assert.NotContains(t, after, ids[1], "in the Bin")

	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	theirs := s
	theirs.tenant = other
	assert.Empty(t, theirs.remembered())

	// Too little left to learn from: nothing is remembered either.
	_, err = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM talent_search WHERE tenant_id = $1 AND job_id <> $2`, s.tenant.ID, next)
	require.NoError(t, err)
	learnNow(t, s.a, s.tenant.ID)
	assert.Empty(t, s.remembered())
	assert.False(t, s.list(next).Learning.InUse)
}

// What the AI says of a few people for a job orders the rest of its list at
// once, before anything is learned again: here two lines of work it liked on
// half the jobs each, and gives no reason for.
func TestWhatTheAIReadsForAJobOrdersTheRestAtOnce(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	of := map[string][]string{}
	line, senior := map[string]string{}, map[string]bool{}
	var ids []string
	for _, kind := range []string{"Software", "Forecasts"} {
		for _, level := range []string{"Lead", "Junior"} {
			title := level + " Recruiter (" + kind + ")"
			of[title] = s.people(4, title)
			for _, id := range of[title] {
				line[id], senior[id] = kind, level == "Lead"
			}
			ids = append(ids, of[title]...)
		}
	}
	saidFor := func(kind string) func(string) (int, string) {
		return func(id string) (int, string) {
			fit := 25
			if senior[id] {
				fit = 60
			}
			if line[id] == kind {
				fit += 25
			}
			return fit, ""
		}
	}
	for i, where := range places[:8] {
		aiScored(t, s.tenant.ID, s.job("Recruiter", where), ids, saidFor([]string{"Software", "Forecasts"}[i%2]))
	}
	s.learn()
	for _, kind := range []string{"Forecasts", "Software"} {
		next := s.job("Recruiter", "the new "+kind+" office")
		var read []string
		for _, those := range of {
			read = append(read, those[:2]...)
		}
		aiScored(t, s.tenant.ID, next, read, saidFor(kind))
		got := s.list(next)
		require.True(t, got.Learning.InUse)
		var rest []api.MatchSuggestion
		for _, one := range got.Items {
			if _, err := one.Scope.Get(); err != nil { // not read by the AI
				rest = append(rest, one)
			}
		}
		require.Len(t, rest, 8)
		for i, one := range rest {
			assert.Equal(t, i < 4, senior[one.CandidateId], "%s job, place %d: their level as on every job", kind, i+1)
			assert.Equal(t, i%4 < 2, line[one.CandidateId] == kind, "%s job, place %d: the line of work it liked for this one", kind, i+1)
		}
		assert.Greater(t, rest[0].Expected.MustGet(), rest[2].Expected.MustGet()+5)
		require.NotNil(t, rest[2].ExpectedGaps)
		assert.Contains(t, *rest[2].ExpectedGaps, "AI scored people like them below expectation")
		require.NotNil(t, rest[4].ExpectedReasons)
		assert.Contains(t, *rest[4].ExpectedReasons, "AI scored people like them above expectation")
	}
}

// People the usual search leaves out (another line of work by their title)
// are listed when the AI would likely score them a fit, as it has on other
// jobs, and stay out when not. Someone listed for the job's words in their
// CV alone still is, for those words: meaning did not find them.
func TestPeopleTheUsualSearchLeavesOutAreListedOnceTheAIWouldLikelyScoreThem(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	scoreOf := map[string]int{"Accountant": 88, "Recruiter": 45, "Sales Consultant": 12}
	titleOf := map[string]string{}
	var ids []string
	for title := range scoreOf {
		for _, id := range s.people(5, title) {
			titleOf[id], ids = title, append(ids, id)
		}
	}
	byWords := s.a.createCandidate(s.rec, map[string]any{"firstName": "Example"}).Id
	withCV(t, s.a, s.aiConn, s.rec, byWords, "Recruiter, looked after the work. "+strings.Repeat("Sold insurance, met quotas, visited clients. ", 20))
	s.readAll()
	titles := func(l api.MatchSuggestionList) map[string]int {
		n := map[string]int{}
		for _, one := range l.Items {
			title, _ := one.CurrentTitle.Get()
			n[title]++
			if one.CandidateId == byWords {
				assert.True(t, one.Why.IsNull())
				assert.NotEmpty(t, one.Snippet)
			}
		}
		return n
	}
	first := s.job("Recruiter", "Langkawi")
	assert.Equal(t, map[string]int{"Recruiter": 5, "": 1}, titles(s.list(first)), "by the fixed rules")
	for _, where := range places {
		aiScored(t, s.tenant.ID, s.job("Recruiter", where), ids, func(id string) (int, string) { return scoreOf[titleOf[id]], "" })
	}
	s.learn()
	got := s.list(first)
	require.True(t, got.Learning.InUse)
	assert.Equal(t, map[string]int{"Accountant": 5, "Recruiter": 5, "": 1}, titles(got))
	for i, one := range got.Items {
		assert.Equal(t, i < 5, titleOf[one.CandidateId] == "Accountant", "place %d", i+1)
	}
	assert.False(t, got.Items[0].Why.IsNull(), "and what they were compared by is said")
}
