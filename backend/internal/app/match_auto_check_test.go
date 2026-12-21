package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Made-up jobs and CVs (1.249.0): a SAP FICO business analyst role, a
// finance director role and a café job; a SAP FICO analyst, and a
// managing director whose CV mentions SAP, ERP and finance.
const (
	sapJobText = "Gather business requirements for SAP FICO: general ledger, accounts payable, asset accounting and controlling. " +
		"Configure SAP FI and CO, write functional specifications, support month-end close and user acceptance testing. " +
		"Salary: RM 9,000 - RM 12,000 a month"
	directorJobText = "Lead the finance function of a regional trading group: P&L ownership, board reporting, treasury, " +
		"statutory audit, group strategy and the ERP finance transformation."
	meiCV = "SAP FICO business analyst at a trading company: configured SAP FI and CO, general ledger, accounts payable, " +
		"asset accounting and controlling; wrote functional specifications; ran user acceptance testing; supported month-end close."
	arifCV = "Managing director of a regional trading group: P&L ownership, board reporting, group strategy, treasury and statutory audit. " +
		"Sponsored the SAP FICO ERP finance transformation (general ledger, accounts payable, controlling) and chaired its steering committee."
)

// autoSearches is the scope check rows of each of the tenant's jobs: who was sent, by job.
func autoSearches(t *testing.T, tenantID string) map[string][][]string {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(),
		`SELECT job_id, sent FROM talent_search WHERE tenant_id = $1 AND job_id IS NOT NULL ORDER BY created_at, id`, tenantID)
	require.NoError(t, err)
	defer rows.Close()
	out := map[string][][]string{}
	for rows.Next() {
		var job string
		var sent []string
		require.NoError(t, rows.Scan(&job, &sent))
		out[job] = append(out[job], sent)
	}
	require.NoError(t, rows.Err())
	return out
}

// runProfileChecks makes the profiles waiting due now, and runs their check.
func runProfileChecks(t *testing.T, a *testApp, tenantID string) {
	t.Helper()
	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_auto_profile SET queued_at = now() - interval '10 minutes' WHERE tenant_id = $1`, tenantID)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = $2 AND status = 'pending'`,
		tenantID, string(api.JobKindMatchAutoProfiles))
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenantID)
}

// waitingProfiles is how many profiles wait for their check, and how many check runs are queued.
func waitingProfiles(t *testing.T, tenantID string) (profiles, runs int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT
		(SELECT count(*) FROM match_auto_profile WHERE tenant_id = $1),
		(SELECT count(*) FROM job WHERE tenant_id = $1 AND kind = $2 AND status = 'pending')`,
		tenantID, string(api.JobKindMatchAutoProfiles)).Scan(&profiles, &runs))
	return profiles, runs
}

// withAnotherCV uploads another file (a copy, or a new version) as the
// candidate's CV, read as text.
func withAnotherCV(t *testing.T, a *testApp, token, candidateID, text, variant string) {
	t.Helper()
	aiConn := aiConnFor(t)
	file := append(append([]byte{}, minimalPDF...), []byte("\n%"+variant+"\n")...)
	res := a.upload("/v1/candidates/"+candidateID+"/documents", token, "original", "cv-"+variant+".pdf", file)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	answerAIJob(t, a, aiConn, claimAIJobFor(t, aiConn, doc.Id), api.JobKindDocumentTextExtracted, extractedText(doc.Id, text))
}

func autoCheck(t *testing.T, a *testApp, token string) api.MatchAutoCheck {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/matches/auto-check", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.MatchAutoCheck
	res.JSON(&out)
	return out
}

// Every new profile is checked by the AI against the closest open jobs, a
// few minutes after its CV is read: not against jobs far from its level and
// function, never twice from the same texts, without names or salary, and
// what the AI says lands on the jobs' possible candidates.
func TestANewProfileIsCheckedByTheAIAgainstTheClosestOpenJobs(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	sap := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	director := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Finance Director", "description": directorJobText})
	cafe := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Barista", "description": "Espresso drinks, latte art and café hygiene."})

	mei := a.createCandidate(rec, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "SAP FICO Analyst"})
	withCV(t, a, aiConn, rec, mei.Id, meiCV)
	arif := a.createCandidate(rec, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Managing Director"})
	withCV(t, a, aiConn, rec, arif.Id, arifCV)
	profiles, runs := waitingProfiles(t, tenant.ID)
	assert.Equal(t, 2, profiles, "both wait a few minutes, their details read first")
	assert.Equal(t, 1, runs, "one run for both")
	assert.Empty(t, autoSearches(t, tenant.ID), "not at once")

	runProfileChecks(t, a, tenant.ID)
	searches := autoSearches(t, tenant.ID)
	assert.Equal(t, [][]string{{mei.Id}}, searches[sap.Id], "the analyst for the analyst role; not the managing director")
	assert.Equal(t, [][]string{{arif.Id}}, searches[director.Id], "the managing director for the director role")
	assert.NotContains(t, searches, cafe.Id, "no job far from them")
	profiles, runs = waitingProfiles(t, tenant.ID)
	assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs})

	var searchID string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT id FROM talent_search WHERE job_id = $1`, sap.Id).Scan(&searchID))
	claimed := claimAIJobWhere(t, aiConn, "searchId", searchID)
	var asked api.TalentRankJob
	require.NoError(t, json.Unmarshal(claimed.Payload, &asked))
	require.NotNil(t, asked.Lean)
	assert.True(t, *asked.Lean, "only the ratings: no sourcing notes")
	sent := string(claimed.Payload)
	for _, secret := range []string{"Mei", "Tan", "9,000", "12,000"} {
		assert.NotContains(t, sent, secret, "no names or salary go to the AI")
	}
	assert.Contains(t, asked.Requirements, "SAP FI and CO")
	assert.Equal(t, "Current title: SAP FICO Analyst", asked.Candidates[0].Profile)
	answerAIJob(t, a, aiConn, claimed, api.JobKindTalentRanked, api.TalentRankedJob{
		SearchId: searchID, Summary: nullable.NewNullNullable[string](), MustHaves: []string{}, NiceToHaves: []string{},
		SuggestedBoolean: nullable.NewNullNullable[string](),
		Results: []api.TalentRanked{{Ref: "C1", Fit: 86, Verdict: "strong", Line: nullable.NewNullableWithValue("Right level and function: SAP FICO analyst for a SAP FICO business analyst role"),
			Reasons: []string{"Configured SAP FI and CO"}, Gaps: []string{"No S/4HANA migration"}}},
		Error: nullable.NewNullNullable[string](), Model: nullable.NewNullableWithValue("test-model"), InputTokens: 1500, OutputTokens: 120,
	})
	list := suggestionsFor(t, a, rec, sap.Id)
	require.NotEmpty(t, list.Items)
	first := list.Items[0]
	assert.Equal(t, mei.Id, first.CandidateId, "the AI-checked first")
	scope := first.Scope.MustGet()
	assert.Equal(t, 86, scope.Fit)
	assert.Equal(t, "Right level and function: SAP FICO analyst for a SAP FICO business analyst role", scope.Line.MustGet())
	for _, it := range list.Items {
		if it.CandidateId == arif.Id {
			assert.Equal(t, "Far more senior and another job function: Managing Director for a SAP FICO Business Analyst role",
				it.Mismatch.MustGet(), "pushed down, and why")
		}
	}

	// The same CV again (read again, or sent twice): the pairs stand, not paid for twice.
	withAnotherCV(t, a, rec, mei.Id, meiCV, "copy")
	runProfileChecks(t, a, tenant.ID)
	assert.Equal(t, searches, autoSearches(t, tenant.ID), "never checked twice from the same texts")

	// A new CV: checked again.
	withAnotherCV(t, a, rec, mei.Id, meiCV+" Led the S/4HANA migration of SAP FI and CO.", "new")
	runProfileChecks(t, a, tenant.ID)
	assert.Len(t, autoSearches(t, tenant.ID)[sap.Id], 2, "a new main CV is checked again")

	got := autoCheck(t, a, owner)
	assert.True(t, got.Enabled, "on unless turned off")
	assert.Equal(t, 200, got.DailyPairs)
	assert.Equal(t, 3, got.CheckedToday)
	assert.True(t, got.AiOn)

	// Counts only in the audit log: never what a CV or a job says.
	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT string_agg(changes::text, ' ') FROM audit_log
		WHERE tenant_id = $1 AND action = 'matching.auto_checked'`, tenant.ID).Scan(&changes))
	assert.Contains(t, changes, `"pairs"`)
	for _, said := range []string{"SAP", "ledger", "Mei", "trading"} {
		assert.NotContains(t, changes, said)
	}
}

// Nothing is queued with the setting off, today's cap used, the AI limit
// reached, or no AI provider; only owners and admins see and change it.
func TestTheAutoCheckQueuesNothingWhenOffCappedOrOverTheLimit(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner, api.RoleAdmin)
	rec, owner, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	newProfile := func(first string) {
		t.Helper()
		c := a.createCandidate(rec, map[string]any{"firstName": first, "currentTitle": "SAP FICO Analyst"})
		withCV(t, a, aiConn, rec, c.Id, meiCV)
	}

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/matches/auto-check", rec, nil).Status, "owners and admins only")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/matches/auto-check", rec,
		map[string]any{"enabled": false, "dailyPairs": 10, "version": 0}).Status)
	set := func(token string, enabled bool, daily, version int) api.MatchAutoCheck {
		t.Helper()
		res := a.request(http.MethodPut, "/v1/matches/auto-check", token, map[string]any{"enabled": enabled, "dailyPairs": daily, "version": version})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var out api.MatchAutoCheck
		res.JSON(&out)
		return out
	}

	got := set(owner, false, 200, 0)
	assert.False(t, got.Enabled)
	assert.Equal(t, 1, got.Version)
	newProfile("Aina")
	profiles, runs := waitingProfiles(t, tenant.ID)
	assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs}, "switched off: nothing queued")

	assert.Equal(t, http.StatusConflict, a.request(http.MethodPut, "/v1/matches/auto-check", admin,
		map[string]any{"enabled": true, "dailyPairs": 0, "version": 0}).Status, "a stale version")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/matches/auto-check", admin,
		map[string]any{"enabled": true, "dailyPairs": 9000, "version": 1}).Status)
	got = set(admin, true, 0, 1)
	assert.Equal(t, 0, got.DailyPairs)
	newProfile("Ben")
	profiles, runs = waitingProfiles(t, tenant.ID)
	assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs}, "today's cap used: nothing queued")

	set(owner, true, 200, 2)
	body := tokenLimit(nil, 0)
	body["featureTokens"] = map[string]any{"talent_search": 1000}
	res := a.request(http.MethodPut, "/v1/ai-usage/settings", owner, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	usedEarlier(t, tenant.ID, "talent_search", "tsr_earlier", 900, 100, time.Now())
	newProfile("Chris")
	profiles, runs = waitingProfiles(t, tenant.ID)
	assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs}, "the AI limit reached: nothing queued, the ranking by meaning stands")
	assert.Empty(t, autoSearches(t, tenant.ID))

	t.Run("without an AI provider", func(t *testing.T) {
		t.Parallel()
		off := newTestApp(t)
		other := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
		token := other.Users[api.RoleRecruiter].Token
		co := off.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
		off.createJob(token, map[string]any{"companyId": co.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
		c := off.createCandidate(token, map[string]any{"firstName": "Dina", "currentTitle": "SAP FICO Analyst"})
		withCV(t, off, aiConnFor(t), token, c.Id, meiCV)
		profiles, runs := waitingProfiles(t, other.ID)
		assert.Equal(t, [2]int{0, 0}, [2]int{profiles, runs})
		assert.False(t, autoCheck(t, off, other.Users[api.RoleOwner].Token).AiOn)
	})
}
