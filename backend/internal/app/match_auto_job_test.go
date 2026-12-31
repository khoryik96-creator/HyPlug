package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// answerScope plays the AI on a job's newest scope check: each candidate
// sent gets the fit given (in the order sent).
func answerScope(t *testing.T, a *testApp, tenantID, jobID string, fits map[string]int) {
	t.Helper()
	aiConn := aiConnFor(t)
	var id string
	var sent []string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT id, sent FROM talent_search
		WHERE tenant_id = $1 AND job_id = $2 AND status = 'queued' ORDER BY created_at DESC, id DESC LIMIT 1`, tenantID, jobID).Scan(&id, &sent))
	claimed := claimAIJobWhere(t, aiConn, "searchId", id)
	var results []api.TalentRanked
	for i, c := range sent {
		fit, verdict := fits[c], api.TalentVerdictWeak
		if fit >= 50 {
			verdict = api.TalentVerdictPossible
		}
		results = append(results, api.TalentRanked{Ref: "C" + string(rune('1'+i)), Fit: fit, Verdict: verdict,
			Line: nullable.NewNullableWithValue("Right level and function"), Reasons: []string{}, Gaps: []string{}})
	}
	answerAIJob(t, a, aiConn, claimed, api.JobKindTalentRanked, api.TalentRankedJob{
		SearchId: id, Summary: nullable.NewNullNullable[string](), MustHaves: []string{}, NiceToHaves: []string{},
		SuggestedBoolean: nullable.NewNullNullable[string](), Results: results,
		Error: nullable.NewNullNullable[string](), Model: nullable.NewNullableWithValue("test-model"), InputTokens: 900, OutputTokens: 90,
	})
}

// A newly opened job has its top possible candidates checked by the AI by
// itself during the hourly check (as the scope check, once per version of
// its text); a new profile the AI then rates 70 or more is a match alert
// for the job's owner; one it judges not a fit is no alert.
func TestANewJobsTopPossibleCandidatesAreCheckedByTheAIAndStrongFitsAreAlerts(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	cv := func(first, title, text string) api.Candidate {
		c := a.createCandidate(rec, map[string]any{"firstName": first, "lastName": "Example", "currentTitle": title})
		withCV(t, a, aiConn, rec, c.Id, text)
		return c
	}
	mei := cv("Mei", "SAP FICO Analyst", meiCV)
	cv("Arif", "Managing Director", arifCV)
	_, err := testutil.Current.Admin.Exec(ctx, `DELETE FROM match_auto_profile WHERE tenant_id = $1`, tenant.ID) // their own checks aside
	require.NoError(t, err)
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	readByMeaning(t, a, aiConn, tenant.ID)

	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	watch := func() {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, tenant.ID)
		require.NoError(t, err)
		_, err = a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
		require.NoError(t, err)
		runCoreJobsUntilIdle(t, a, tenant.ID)
	}
	watch() // the job is read by meaning first
	assert.Empty(t, autoSearches(t, tenant.ID)[job.Id], "not before its first full check")
	_, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("sap fico business analyst"), Family: str("finance")})
	require.True(t, ok)

	watch() // its first full check: its top possible candidates go to the AI
	sent := autoSearches(t, tenant.ID)[job.Id]
	require.Len(t, sent, 1, "one AI answer for its top possible candidates")
	assert.Equal(t, []string{mei.Id}, sent[0], "its possible candidates (the managing director's CV is not one here)")
	var lean bool
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT (payload->>'lean')::boolean FROM job
		WHERE kind = 'talent.rank' AND payload->>'searchId' = (SELECT id FROM talent_search WHERE job_id = $1)`, job.Id).Scan(&lean))
	assert.True(t, lean)
	answerScope(t, a, tenant.ID, job.Id, map[string]int{mei.Id: 84})

	list := suggestionsFor(t, a, rec, job.Id)
	require.NotEmpty(t, list.Items)
	assert.Equal(t, mei.Id, list.Items[0].CandidateId)
	assert.Equal(t, 84, list.Items[0].Scope.MustGet().Fit)
	outsider := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/matches/suggestions?jobId="+job.Id, outsider, nil).Status)

	watch()
	assert.Len(t, autoSearches(t, tenant.ID)[job.Id], 1, "the same job text: not checked again")

	// Someone new: their profile is checked against the job, and a strong fit is an alert.
	dina := cv("Dina", "SAP FI/CO Business Analyst", meiCV+" Also SAP S/4HANA Finance.")
	ben := cv("Ben", "Managing Director", arifCV+" Board member.")
	runProfileChecks(t, a, tenant.ID)
	assert.NotContains(t, autoSearches(t, tenant.ID)[job.Id][1], ben.Id, "the managing director is not sent for the analyst role")
	answerScope(t, a, tenant.ID, job.Id, map[string]int{dina.Id: 88})
	readByMeaning(t, a, aiConn, tenant.ID)
	watch()
	var alerted []string
	rows, err := testutil.Current.Admin.Query(ctx, `SELECT candidate_id FROM match_alert WHERE tenant_id = $1 AND job_id = $2 AND NOT baseline`, tenant.ID, job.Id)
	require.NoError(t, err)
	for rows.Next() {
		var id string
		require.NoError(t, rows.Scan(&id))
		alerted = append(alerted, id)
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, []string{dina.Id}, alerted, "the AI's strong fit is an alert; its not-a-fit is not")

	// The description changes: its top possible candidates are checked again.
	var j api.JobOrder
	a.request(http.MethodGet, "/v1/jobs/"+job.Id, rec, nil).JSON(&j)
	res := a.request(http.MethodPatch, "/v1/jobs/"+job.Id, rec, map[string]any{"version": j.Version, "description": "S/4HANA migration.\n" + sapJobText})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	watch()
	_, ok = readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("sap fico business analyst"), Family: str("finance")})
	require.True(t, ok, "the new text is read by meaning first")
	watch()
	assert.Len(t, autoSearches(t, tenant.ID)[job.Id], 3, "checked again for the new text")
	var asked api.TalentRankJob
	var payload []byte
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT payload FROM job WHERE kind = 'talent.rank' AND tenant_id = $1
		ORDER BY created_at DESC LIMIT 1`, tenant.ID).Scan(&payload))
	require.NoError(t, json.Unmarshal(payload, &asked))
	assert.NotContains(t, asked.Requirements, "9,000", "no salary")
	assert.Contains(t, asked.Requirements, "S/4HANA migration")
}

// A job opened while the automatic check was off is checked once it is on
// again (not only at its first hourly check); a job open before 1.252.0 is
// only noted, until its text changes.
func TestAJobOpenedWhileTheAutoCheckWasOffIsCheckedOnceItIsOn(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	off := a.request(http.MethodPut, "/v1/matches/auto-check", owner, map[string]any{"enabled": false, "dailyPairs": 200, "version": 0})
	require.Equal(t, http.StatusOK, off.Status, "%s", off.Body)
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	mei := a.createCandidate(rec, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "SAP FICO Analyst"})
	withCV(t, a, aiConn, rec, mei.Id, meiCV)
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	readByMeaning(t, a, aiConn, tenant.ID)
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	older := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Consultant", "description": sapJobText + " Consultant."})
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO match_auto_job (tenant_id, job_id, job_hash) VALUES ($1, $2, 'before-1.249.0')`, tenant.ID, older.Id)
	require.NoError(t, err)
	watch := func() {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, tenant.ID)
		require.NoError(t, err)
		_, err = a.modules.Matching.ScheduleWatch(ctx, tenant.ID)
		require.NoError(t, err)
		runCoreJobsUntilIdle(t, a, tenant.ID)
	}
	watch()
	for range 2 {
		if _, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("sap fico business analyst"), Family: str("finance")}); !ok {
			break
		}
	}
	watch() // their first full check, while it is off
	assert.Empty(t, autoSearches(t, tenant.ID), "off: nothing is sent")

	on := autoCheck(t, a, owner)
	res := a.request(http.MethodPut, "/v1/matches/auto-check", owner, map[string]any{"enabled": true, "dailyPairs": 200, "version": on.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	watch()
	searches := autoSearches(t, tenant.ID)
	assert.Equal(t, [][]string{{mei.Id}}, searches[job.Id], "checked once it is on")
	assert.NotContains(t, searches, older.Id, "open before 1.252.0: noted, not checked")
	var noted string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT job_hash FROM match_auto_job WHERE job_id = $1`, older.Id).Scan(&noted))
	assert.NotEqual(t, "before-1.249.0", noted, "its text's version is noted: checked when it changes")
}
