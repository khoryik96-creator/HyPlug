package app_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) report(token, query string) api.Report {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/reports/summary"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var r api.Report
	res.JSON(&r)
	return r
}

func TestReports(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleHiringManager)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	add := func(name, source string) api.Application {
		return a.addToJob(token, job.Id, a.createCandidate(token, map[string]any{"firstName": name, "source": source}).Id)
	}
	moveTo := func(app api.Application, body map[string]any) api.Application {
		res := a.move(token, app, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var moved api.Application
		res.JSON(&moved)
		return moved
	}

	// Siti: interviewed, then rejected. Wei: placed. Aina: applied only.
	siti := add("Siti", "jobstreet")
	siti = moveTo(siti, map[string]any{"stage": "interview"})
	moveTo(siti, map[string]any{"stage": "rejected", "reason": "failed_interview"})
	wei := add("Wei", "linkedin")
	a.placement(http.MethodPost, "/v1/applications/"+wei.Id+"/placement", token, map[string]any{
		"startDate": time.Now().UTC().Format(time.DateOnly), "money": map[string]any{"feeAmount": "15000", "feeCurrency": "MYR"},
	}, http.StatusCreated)
	add("Aina", "jobstreet")

	day := func(d int) string { return time.Now().UTC().AddDate(0, 0, d).Format(time.DateOnly) }
	r := a.report(token, "?from="+day(-30)+"&to="+day(1))
	reached := map[string]int{}
	for _, f := range r.Funnel {
		reached[f.Category] = f.Reached
	}
	assert.Equal(t, map[string]int{"applied": 3, "screening": 2, "submitted": 2, "interview": 2, "interview_2": 1, "interview_final": 1, "offer": 1, "placed": 1}, reached,
		"the furthest stage reached: Siti was interviewed (1st round) before being rejected; Wei was placed, so passed every round")
	assert.Equal(t, []api.SourceRow{
		{Source: "jobstreet", Applications: 2, Interviewed: 1, Placed: 0},
		{Source: "linkedin", Applications: 1, Interviewed: 1, Placed: 1},
	}, r.Sources)
	require.Len(t, r.Recruiters, 1)
	name, _ := r.Recruiters[0].RecruiterName.Get()
	assert.Equal(t, "Test recruiter", name)
	assert.Equal(t, 1, r.Recruiters[0].Placements)
	assert.Equal(t, []api.MoneyTotal{{Currency: "MYR", Amount: "15000.00"}}, r.Recruiters[0].Fees)
	assert.False(t, r.FeesHidden)
	require.Len(t, r.TimeToFill.Jobs, 1)
	assert.Equal(t, "Accountant", r.TimeToFill.Jobs[0].JobTitle)
	days, _ := r.TimeToFill.MedianDaysToFill.Get()
	assert.Equal(t, 0, days, "opened and filled today")

	assert.Empty(t, a.report(token, "?from=2020-01-01&to=2020-12-31").Sources, "another period")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/reports/summary", tenant.Users[api.RoleHiringManager].Token, nil).Status)
	res := a.request(http.MethodGet, "/v1/reports/summary?from="+day(1)+"&to="+day(-1), token, nil)
	assert.Equal(t, []string{"from"}, fieldNames(t, res.Error()))
	assert.Empty(t, a.report(testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token, "").Sources, "another company sees nothing")
}

// Every application of the period counts, not the first 20,000: an agency's
// years come over from JobAdder at once (1.286.0). Reports opened before that
// left PostgreSQL a plan for a nearly empty table on this one connection:
// gone on with, it would never end.
func TestReportsCountEveryApplication(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_DATABASE_URL": testutil.Current.AppURL + "&pool_max_conns=1&statement_timeout=60000"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter]
	company := a.createCompany(recruiter.Token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter.Token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	for range 8 {
		require.Zero(t, a.report(recruiter.Token, "").Funnel[0].Reached)
	}
	_, err := testutil.Current.Admin.Exec(t.Context(), `
		WITH c AS (INSERT INTO candidate (tenant_id, first_name, created_by) SELECT $1, 'Person ' || g, $2 FROM generate_series(1, 20050) g RETURNING id),
		     a AS (INSERT INTO application (tenant_id, job_order_id, candidate_id, stage, created_by) SELECT $1, $3, id, 'applied', $2 FROM c RETURNING id)
		INSERT INTO application_stage_change (tenant_id, application_id, to_stage, changed_by) SELECT $1, id, s, $2 FROM a, unnest(ARRAY['applied', 'placed']) s`, tenant.ID, recruiter.ID, job.Id)
	require.NoError(t, err)
	assert.Equal(t, 20050, a.report(recruiter.Token, "").Funnel[0].Reached)
}
