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
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/matching"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"

	"github.com/jackc/pgx/v5"
)

// rankAsked is the scope check batches waiting for the AI on a job, oldest first.
func rankAsked(t *testing.T, tenantID, jobID string) []api.TalentRankJob {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT j.payload FROM job j JOIN talent_search s ON s.id = j.payload->>'searchId'
		WHERE j.tenant_id = $1 AND j.kind = 'talent.rank' AND s.job_id = $2 AND s.status = 'queued' ORDER BY s.created_at, s.id`, tenantID, jobID)
	require.NoError(t, err)
	defer rows.Close()
	var out []api.TalentRankJob
	for rows.Next() {
		var payload []byte
		var one api.TalentRankJob
		require.NoError(t, rows.Scan(&payload))
		require.NoError(t, json.Unmarshal(payload, &one))
		out = append(out, one)
	}
	require.NoError(t, rows.Err())
	return out
}

// answerRank plays the AI on one batch: everyone 60, and what it lists the
// job asks for (failed: it could not answer).
func (s scorer) answerRank(asked api.TalentRankJob, listed []string, failed bool) {
	s.t.Helper()
	out := api.TalentRankedJob{SearchId: asked.SearchId, MustHaves: []string{}, NiceToHaves: []string{}, Results: []api.TalentRanked{},
		Summary: nullable.NewNullNullable[string](), SuggestedBoolean: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](),
		Model: nullable.NewNullableWithValue("test-model"), InputTokens: 900, OutputTokens: 90}
	if failed {
		out.Error = nullable.NewNullableWithValue("No answer")
	} else {
		for _, c := range asked.Candidates {
			out.Results = append(out.Results, api.TalentRanked{Ref: c.Ref, Fit: 60, Verdict: api.TalentVerdictPossible, Reasons: []string{}, Gaps: []string{},
				Line: nullable.NewNullNullable[string]()})
		}
	}
	if listed != nil {
		out.KeyRequirements = &listed
	}
	answerAIJob(s.t, s.a, s.aiConn, claimAIJobWhere(s.t, s.aiConn, "searchId", asked.SearchId), api.JobKindTalentRanked, out)
}

func (s scorer) check(jobID string) {
	s.t.Helper()
	res := s.a.request(http.MethodPost, "/v1/matches/scope-checks", s.rec, map[string]any{"jobId": jobID, "count": 30})
	require.Equal(s.t, http.StatusAccepted, res.Status, "%s", res.Body)
}

func listsAsked(asked []api.TalentRankJob) []bool {
	out := make([]bool, len(asked))
	for i, one := range asked {
		out[i] = one.ListKeyRequirements != nil && *one.ListKeyRequirements
	}
	return out
}

// The AI lists what a job asks for once for each version of the job's text:
// every batch asks for it until an answer brings one (any may fail), and the
// first one brought is kept. It is read by meaning at once.
func TestTheAIListsAJobsKeyRequirementsOnceForEachVersionOfItsText(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	s.people(25, "Recruiter")
	s.readAll()
	job := s.job("Recruiter", "a hotel group")
	suggestionsFor(t, s.a, s.rec, job)
	s.readAll()

	s.check(job)
	asked := rankAsked(t, s.tenant.ID, job)
	require.Len(t, asked, 2, "25 people, 20 an answer")
	assert.Equal(t, []bool{true, true}, listsAsked(asked), "the first may fail")
	s.answerRank(asked[0], nil, true)
	kept := func(of api.TalentRankJob) (list []string) {
		t.Helper()
		require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT key_requirements FROM talent_search WHERE id = $1`, of.SearchId).Scan(&list))
		return list
	}
	s.people(1, "Recruiter")
	s.readAll()
	s.check(job)
	again := rankAsked(t, s.tenant.ID, job)
	require.Len(t, again, 3, "the failed one's people are sent again, with who is new")
	assert.Equal(t, []bool{true, true, true}, listsAsked(again), "none has brought it yet")
	s.answerRank(again[1], []string{"Hotel recruitment", "hotel recruitment", "Female candidates", "chefs"}, false)
	assert.Equal(t, []string{"Hotel recruitment", "chefs"}, kept(again[1]), "each once, and nothing about who a person is")
	s.answerRank(asked[1], []string{"Nurses"}, false)
	assert.Empty(t, kept(asked[1]), "sent before, answered after: the first list stays")
	s.answerRank(again[2], nil, false)
	read, ok := readSearch(t, s.a, s.aiConn, s.tenant.ID, api.MeaningUnderstood{})
	require.True(t, ok, "read by meaning at once")
	assert.Equal(t, "Hotel recruitment\nchefs", read.Body)
	require.NotNil(t, read.EachLine)
	assert.True(t, *read.EachLine)
	_, ok = readSearch(t, s.a, s.aiConn, s.tenant.ID, api.MeaningUnderstood{})
	assert.False(t, ok, "and no other")

	more := func() []bool {
		t.Helper()
		s.people(1, "Recruiter")
		s.readAll()
		suggestionsFor(t, s.a, s.rec, job)
		s.readAll()
		s.check(job)
		asked := rankAsked(t, s.tenant.ID, job)
		for _, one := range asked {
			s.answerRank(one, nil, false)
		}
		return listsAsked(asked)
	}
	change := func(what map[string]any) {
		t.Helper()
		var j api.JobOrder
		s.a.request(http.MethodGet, "/v1/jobs/"+job, s.rec, nil).JSON(&j)
		what["version"] = j.Version
		res := s.a.request(http.MethodPatch, "/v1/jobs/"+job, s.rec, what)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	assert.Equal(t, []bool{false}, more(), "listed already")
	change(map[string]any{"location": "Penang"})
	assert.Equal(t, []bool{false}, more(), "another place is not another job")
	change(map[string]any{"description": "Look after the hiring of a hospital group."})
	assert.Equal(t, []bool{true}, more(), "another description is")
	assert.Equal(t, []bool{true}, more(), "until an answer brings it")
}

// An automatic check sends the first 8,000 characters of a long job
// description; asked for the list too, all of it, its last lines as well.
func TestTheListIsMadeFromTheWholeOfALongJobDescription(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	text := sapJobText + strings.Repeat("\nSend the weekly status sheet of every branch.", 200) + "\nMust have: a CIMA qualification"
	job := s.a.createJob(s.rec, map[string]any{"companyId": s.company, "title": "SAP FICO Business Analyst", "description": text}).Id
	checked := func(name string) api.TalentRankJob {
		t.Helper()
		id := s.a.createCandidate(s.rec, map[string]any{"firstName": name, "currentTitle": "SAP FICO Analyst"}).Id
		withCV(t, s.a, s.aiConn, s.rec, id, meiCV+" "+name)
		runProfileChecks(t, s.a, s.tenant.ID)
		asked := rankAsked(t, s.tenant.ID, job)
		require.Len(t, asked, 1)
		require.NotNil(t, asked[0].Lean)
		assert.True(t, *asked[0].Lean, "an automatic check")
		return asked[0]
	}
	first := checked("Mei")
	assert.Equal(t, []bool{true}, listsAsked([]api.TalentRankJob{first}))
	assert.Contains(t, first.Requirements, "Must have: a CIMA qualification")
	s.answerRank(first, []string{"SAP FICO", "CIMA"}, false)
	next := checked("Dina")
	assert.Equal(t, []bool{false}, listsAsked([]api.TalentRankJob{next}))
	assert.NotContains(t, next.Requirements, "CIMA", "listed already: the usual start of it is enough")
	assert.Less(t, len(next.Requirements), 8100)
}

// listed saves what the AI listed a job asks for, for its text as it is now.
func (s scorer) listed(jobID, title, description string, list ...string) {
	s.t.Helper()
	version := matching.JobVersion(matching.Job{Title: title, Description: &description})
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO talent_search (tenant_id, created_by, status, job_id, job_hash, key_requirements, finished_at)
		VALUES ($1, 'system', 'done', $2, $3, $4, now())`, s.tenant.ID, jobID, version, list)
	require.NoError(s.t, err)
}

// Every CV is compared with what the AI listed a job asks for. Here nothing
// else tells the job's people apart (every job has the same words), and the
// list of the next job orders them, says why, and is shown with them.
func TestPossibleCandidatesAreComparedWithTheJobsKeyRequirements(t *testing.T) {
	t.Parallel()
	s := newScorer(t)
	list := map[string][]string{
		"kitchens": {"hotel kitchens", "sommeliers or chefs", "pastry-bakers", "food safety"},
		"plants":   {"semiconductor plants", "welders", "cleanroom technicians", "machine safety"},
	}
	const title, text = "Recruiter", "Look after the hiring of the branch."
	kindOf := map[string]string{}
	ids := s.people(20, title)
	for i, id := range ids {
		kindOf[id] = []string{"kitchens", "plants"}[i%2]
		withCV(t, s.a, s.aiConn, s.rec, id, "Recruiter. Weekly headcount sheets. "+map[string]string{
			"kitchens": "Hired chefs and pastry bakers for hotel kitchens.",
			"plants":   "Hired welders and cleanroom technicians for semiconductor plants.",
		}[kindOf[id]])
	}
	job := func(kind string) string {
		id := s.a.createJob(s.rec, map[string]any{"companyId": s.company, "title": title, "description": text}).Id
		if kind != "" {
			s.listed(id, title, text, list[kind]...)
		}
		return id
	}
	for i := range places {
		kind := []string{"kitchens", "plants"}[i%2]
		aiScored(t, s.tenant.ID, job(kind), ids, func(id string) (int, string) {
			if kindOf[id] == kind {
				return 80, ""
			}
			return 30, ""
		})
	}
	before := s.list(job("kitchens"))
	assert.False(t, before.Learning.InUse)
	assert.Nil(t, before.KeyRequirements, "nobody is compared with it yet")

	s.learn()
	for kind, asks := range list {
		got := s.list(job(kind))
		require.True(t, got.Learning.InUse)
		require.NotNil(t, got.KeyRequirements)
		assert.Equal(t, asks, *got.KeyRequirements)
		require.Len(t, got.Items, 20)
		for i, one := range got.Items {
			require.Equal(t, i < 10, kindOf[one.CandidateId] == kind, "%s, place %d", kind, i+1)
		}
		first, last := got.Items[0], got.Items[19]
		require.NotNil(t, first.ExpectedReasons)
		assert.Contains(t, *first.ExpectedReasons, map[string]string{
			"kitchens": "CV names “hotel kitchens” and “sommeliers or chefs” (3 of 4 key requirements)",
			"plants":   "CV names “semiconductor plants” and “welders” (3 of 4 key requirements)",
		}[kind])
		require.NotNil(t, last.ExpectedGaps)
		assert.Contains(t, *last.ExpectedGaps, "CV names none of the 4 key requirements")
		assert.Greater(t, first.Expected.MustGet(), last.Expected.MustGet()+25)
	}
	without := s.list(job(""))
	assert.Nil(t, without.KeyRequirements, "the AI has not read this job")
	assert.InDelta(t, without.Items[0].Expected.MustGet(), without.Items[19].Expected.MustGet(), 12, "nothing tells them apart")

	other := testutil.Current.NewTenant(t, api.RoleOwner)
	require.NoError(t, database.InTx(t.Context(), s.a.deps.Pool, authz.System(other.ID), func(tx pgx.Tx) error {
		_, reading, err := s.a.modules.Meaning.Each(t.Context(), tx, authz.System(other.ID), list["kitchens"], ids)
		require.NoError(t, err)
		assert.True(t, reading, "another company has its own read")
		return nil
	}))
	for {
		if _, ok := readSearch(t, s.a, s.aiConn, other.ID, api.MeaningUnderstood{}); !ok {
			break
		}
	}
	require.NoError(t, database.InTx(t.Context(), s.a.deps.Pool, authz.System(other.ID), func(tx pgx.Tx) error {
		near, _, err := s.a.modules.Meaning.Each(t.Context(), tx, authz.System(other.ID), list["kitchens"], ids)
		assert.Empty(t, near, "and compares none of these people")
		return err
	}))
}
