package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// setAutoCheck saves the company's automatic check (owner or admin token).
func setAutoCheck(t *testing.T, a *testApp, token string, enabled bool, daily int) {
	t.Helper()
	res := a.request(http.MethodPut, "/v1/matches/auto-check", token,
		map[string]any{"enabled": enabled, "dailyPairs": daily, "version": autoCheck(t, a, token).Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
}

// automaticPairs is how many pairs the automatic check noted in the company.
func automaticPairs(t *testing.T, tenantID string) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM match_pair_check WHERE tenant_id = $1 AND automatic`, tenantID).Scan(&n))
	return n
}

// watchNow runs the company's hourly check now.
func watchNow(t *testing.T, a *testApp, tenantID string) {
	t.Helper()
	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, tenantID)
	require.NoError(t, err)
	_, err = a.modules.Matching.ScheduleWatch(ctx, tenantID)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenantID)
}

// openSAPJob opens the made-up SAP FICO role and runs the hourly check until
// its first full one (the job read by meaning first).
func openSAPJob(t *testing.T, a *testApp, tenantID, token, companyID string) api.JobOrder {
	t.Helper()
	aiConn := aiConnFor(t)
	job := a.createJob(token, map[string]any{"companyId": companyID, "title": "SAP FICO Business Analyst", "description": sapJobText})
	watchNow(t, a, tenantID)
	for range 3 {
		if _, ok := readSearch(t, a, aiConn, tenantID, api.MeaningUnderstood{Role: str("sap fico business analyst"), Family: str("finance")}); !ok {
			break
		}
		watchNow(t, a, tenantID)
	}
	watchNow(t, a, tenantID)
	return job
}

// Two runs at once (several workers, or the hourly check beside a profile
// run) never spend more than the day's cap: one waits for the other, then
// sees what it spent. Runs that raced leave one run queued, not a chain each.
func TestParallelAutoChecksNeverSpendMoreThanTheDailyCap(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	setAutoCheck(t, a, owner, true, 2)
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	for _, first := range []string{"Mei", "Dina"} {
		c := a.createCandidate(rec, map[string]any{"firstName": first, "lastName": "Example", "currentTitle": "SAP FICO Analyst"})
		withCV(t, a, aiConn, rec, c.Id, meiCV)
	}

	// Another run spending the day's cap at this moment: it holds the
	// company's lock, its two pairs not committed yet.
	other, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = other.Rollback(ctx) }()
	_, err = other.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('match_auto:' || $1::text, 0))`, tenant.ID)
	require.NoError(t, err)
	_, err = other.Exec(ctx, `INSERT INTO match_pair_check (tenant_id, job_id, candidate_id, job_hash, cv_hash, automatic, search_id)
		VALUES ($1, 'jo_elsewhere', 'cand_a', 'j', 'c', true, 'tsr_a'), ($1, 'jo_elsewhere', 'cand_b', 'j', 'c', true, 'tsr_b')`, tenant.ID)
	require.NoError(t, err)

	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE match_auto_profile SET queued_at = now() - interval '10 minutes' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = $2 AND status = 'pending'`,
		tenant.ID, string(api.JobKindMatchAutoProfiles))
	require.NoError(t, err)
	w, err := app.NewWorker(a.deps, a.modules)
	require.NoError(t, err)
	w.Tenant = tenant.ID
	done := make(chan error, 1)
	go func() {
		for {
			found, err := w.RunOnce(ctx)
			if err != nil || !found {
				done <- err
				return
			}
		}
	}()
	time.Sleep(700 * time.Millisecond)
	assert.Empty(t, autoSearches(t, tenant.ID), "it waits for the other run")
	require.NoError(t, other.Commit(ctx))
	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(20 * time.Second):
		t.Fatal("the profile run did not finish")
	}
	assert.Empty(t, autoSearches(t, tenant.ID), "today's cap was spent by the other run")
	assert.Equal(t, 2, automaticPairs(t, tenant.ID), "never more than the cap")

	// Runs that raced (each found no run queued): one queues the next, not each.
	setAutoCheck(t, a, owner, true, 200)
	c := a.createCandidate(rec, map[string]any{"firstName": "Siti", "lastName": "Example", "currentTitle": "SAP FICO Analyst"})
	withCV(t, a, aiConn, rec, c.Id, meiCV+" Bank reconciliation.")
	for range 3 {
		_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO job (tenant_id, queue, kind, payload) VALUES ($1, 'core', $2, '{"run":"profiles"}')`,
			tenant.ID, string(api.JobKindMatchAutoProfiles))
		require.NoError(t, err)
	}
	runCoreJobsUntilIdle(t, a, tenant.ID)
	profiles, runs := waitingProfiles(t, tenant.ID)
	assert.Equal(t, 1, profiles, "not due yet")
	assert.Equal(t, 1, runs, "one run on its way")
}

// An AI answer that failed (the provider down) leaves its pairs unchecked:
// not counted in the day's cap, and checked again.
func TestAFailedAIAnswerLeavesItsPairsToBeCheckedAgain(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	sap := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	mei := a.createCandidate(rec, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "SAP FICO Analyst"})
	withCV(t, a, aiConn, rec, mei.Id, meiCV)
	runProfileChecks(t, a, tenant.ID)
	require.Len(t, autoSearches(t, tenant.ID)[sap.Id], 1)
	assert.Equal(t, 1, autoCheck(t, a, owner).CheckedToday)

	var searchID string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT id FROM talent_search WHERE job_id = $1`, sap.Id).Scan(&searchID))
	answerAIJob(t, a, aiConn, claimAIJobWhere(t, aiConn, "searchId", searchID), api.JobKindTalentRanked, api.TalentRankedJob{
		SearchId: searchID, Summary: nullable.NewNullNullable[string](), MustHaves: []string{}, NiceToHaves: []string{},
		SuggestedBoolean: nullable.NewNullNullable[string](), Results: []api.TalentRanked{},
		Error: nullable.NewNullableWithValue("the AI provider did not answer"), Model: nullable.NewNullNullable[string](),
	})
	assert.Equal(t, 0, autoCheck(t, a, owner).CheckedToday, "not counted in the day's cap")
	assert.Equal(t, 0, automaticPairs(t, tenant.ID))

	withAnotherCV(t, a, rec, mei.Id, meiCV, "again") // the same text read again
	runProfileChecks(t, a, tenant.ID)
	assert.Len(t, autoSearches(t, tenant.ID)[sap.Id], 2, "checked again")
}

// A job whose check today's cap cut short is checked for the rest at a later
// hour; one whose client's name or place changed is not checked again.
func TestAJobCutShortByTheCapIsFinishedLaterAndADetailChangeIsNoNewCheck(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	setAutoCheck(t, a, owner, true, 1)
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	for _, c := range []struct{ first, title, cv string }{
		{"Mei", "SAP FICO Analyst", meiCV},
		{"Dina", "SAP FI/CO Business Analyst", meiCV + " Also SAP S/4HANA Finance."},
	} {
		cand := a.createCandidate(rec, map[string]any{"firstName": c.first, "lastName": "Example", "currentTitle": c.title})
		withCV(t, a, aiConn, rec, cand.Id, c.cv)
	}
	_, err := testutil.Current.Admin.Exec(ctx, `DELETE FROM match_auto_profile WHERE tenant_id = $1`, tenant.ID) // their own checks aside
	require.NoError(t, err)
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	readByMeaning(t, a, aiConn, tenant.ID)

	job := openSAPJob(t, a, tenant.ID, rec, company.Id)
	sent := autoSearches(t, tenant.ID)[job.Id]
	require.Len(t, sent, 1)
	require.Len(t, sent[0], 1, "one pair: today's cap")

	setAutoCheck(t, a, owner, true, 200)
	watchNow(t, a, tenant.ID)
	sent = autoSearches(t, tenant.ID)[job.Id]
	require.Len(t, sent, 2, "the rest, once there is room")
	assert.NotEqual(t, sent[0], sent[1], "not the one checked already")

	// The client renamed, the place and arrangement changed: the same job to check.
	var j api.JobOrder
	a.request(http.MethodGet, "/v1/jobs/"+job.Id, rec, nil).JSON(&j)
	res := a.request(http.MethodPatch, "/v1/jobs/"+job.Id, rec, map[string]any{"version": j.Version, "location": "Kuala Lumpur", "workArrangement": "hybrid"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var co api.Company
	a.request(http.MethodGet, "/v1/companies/"+company.Id, rec, nil).JSON(&co)
	res = a.request(http.MethodPatch, "/v1/companies/"+company.Id, rec, map[string]any{"version": co.Version, "name": "Northwind Holdings Berhad"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for range 2 {
		readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("sap fico business analyst"), Family: str("finance")})
		watchNow(t, a, tenant.ID)
	}
	assert.Len(t, autoSearches(t, tenant.ID)[job.Id], 2, "not checked again")
}
