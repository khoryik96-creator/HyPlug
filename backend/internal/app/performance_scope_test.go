package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// agencyToday is today in the agency's time zone, as a start date.
func (a *testApp) agencyToday() string {
	return time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
}

// emailCV emails a candidate's CV from them on a job (the application's).
func (a *testApp) emailCV(token string, app api.Application, to string) {
	a.t.Helper()
	res := a.upload("/v1/candidates/"+app.CandidateId+"/documents", token, "original", "CV.pdf", minimalPDF)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var cv api.Document
	res.JSON(&cv)
	res = a.request(http.MethodPost, "/v1/emails", token, map[string]any{
		"to": []string{to}, "subject": "CV", "bodyHtml": "<p>Please see the CV.</p>", "candidateId": app.CandidateId,
		"applicationId": app.Id, "cvs": []map[string]any{{"documentId": cv.Id}},
	})
	require.Equal(a.t, http.StatusAccepted, res.Status, "%s", res.Body)
}

// A job's first CV is its first move to submitted or its first CV emailed
// from a candidate on it, whichever came first; a job whose first CV (either
// way) was before the range is not one.
func TestDaysToFirstCVCountsCVsEmailed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	company := a.createCompany(owner, map[string]any{"name": "Contoh Berhad"})
	client := "hr." + tenant.ID + "@client.test"
	onJob := func(title string) api.Application {
		job := a.createJob(owner, map[string]any{"companyId": company.Id, "title": title})
		return a.addToJob(owner, job.Id, a.createCandidate(owner, map[string]any{"firstName": title}).Id)
	}
	jobs := func() int { return a.performance(owner, "").DaysToFirstCv.Jobs }

	emailed := onJob("Emailed")
	a.emailCV(owner, emailed, client)
	assert.Equal(t, 1, jobs(), "a CV emailed from a candidate on the job is its first CV")

	// A CV moved to submitted long ago, emailed again now: not a first CV now.
	moved := onJob("Moved before")
	require.Equal(t, http.StatusOK, a.move(owner, moved, map[string]any{"stage": "submitted"}).Status)
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE application_stage_change SET changed_at = now() - interval '400 days'
		WHERE tenant_id = $1 AND application_id = $2 AND to_stage = 'submitted'`, tenant.ID, moved.Id)
	require.NoError(t, err)
	a.emailCV(owner, moved, client)
	assert.Equal(t, 1, jobs(), "its first CV was last year")

	// A CV emailed long ago, moved to submitted now: not a first CV now either.
	sentBefore := onJob("Emailed before")
	a.emailCV(owner, sentBefore, client)
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE email SET created_at = now() - interval '400 days'
		WHERE tenant_id = $1 AND application_id = $2`, tenant.ID, sentBefore.Id)
	require.NoError(t, err)
	require.Equal(t, http.StatusOK, a.move(owner, sentBefore, map[string]any{"stage": "submitted"}).Status)
	assert.Equal(t, 1, jobs(), "its first CV was emailed last year")
}

// The applications first placed in a period (the summary's time to fill):
// one placed before the period and again in it is not one.
func TestTimeToFillCountsApplicationsFirstPlacedInThePeriod(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	company := a.createCompany(owner, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(owner, map[string]any{"companyId": company.Id, "title": "Accountant"})
	app := a.addToJob(owner, job.Id, a.createCandidate(owner, map[string]any{"firstName": "Siti"}).Id)
	a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", owner, map[string]any{"startDate": a.agencyToday()}, http.StatusCreated)
	require.Len(t, a.report(owner, "").TimeToFill.Jobs, 1)
	_, err := testutil.Current.Admin.Exec(t.Context(), `INSERT INTO application_stage_change (tenant_id, application_id, from_stage, to_stage, changed_at)
		VALUES ($1, $2, 'offer', 'placed', now() - interval '400 days')`, tenant.ID, app.Id)
	require.NoError(t, err)
	assert.Empty(t, a.report(owner, "").TimeToFill.Jobs, "first placed last year")
}

// The database reads only the chosen people's moves and emails.
func TestReportSourcesReadOnlyTheChosenPeople(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	company := a.createCompany(owner.Token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(owner.Token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	client := "hr." + tenant.ID + "@client.test"
	for _, u := range []testutil.User{owner, recruiter} {
		app := a.addToJob(u.Token, job.Id, a.createCandidate(u.Token, map[string]any{"firstName": u.ID}).Id)
		require.Equal(t, http.StatusOK, a.move(u.Token, app, map[string]any{"stage": "submitted"}).Status)
		a.emailCV(u.Token, app, client)
	}
	from, to := time.Now().Add(-time.Hour), time.Now().Add(time.Hour)
	require.NoError(t, database.InTx(context.Background(), a.deps.Pool, authz.System(tenant.ID), func(tx pgx.Tx) error {
		all, err := a.modules.Pipeline.MovesTo(t.Context(), tx, pipeline.Submitted, from, to, nil)
		require.NoError(t, err)
		assert.Len(t, all, 2, "everyone's")
		theirs, err := a.modules.Pipeline.MovesTo(t.Context(), tx, pipeline.Submitted, from, to, []string{recruiter.ID})
		require.NoError(t, err)
		require.Len(t, theirs, 1)
		assert.Equal(t, recruiter.ID, theirs[0].By)
		cats, err := a.modules.Pipeline.MovesToCategory(t.Context(), tx, from, to, []string{recruiter.ID})
		require.NoError(t, err)
		assert.True(t, len(cats) > 0 && !slices.ContainsFunc(cats, func(m pipeline.CategoryMove) bool { return m.By != recruiter.ID }))
		emailed, err := a.modules.Emails.CVsEmailed(t.Context(), tx, from, to, []string{recruiter.ID})
		require.NoError(t, err)
		require.Len(t, emailed, 1)
		assert.Equal(t, recruiter.ID, emailed[0].SenderID)
		return nil
	}))
}

// A role without placements.fees:read sees no fees in the performance report.
func TestThePerformanceReportHidesFeesFromRolesWithoutThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(owner, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Accountant"})
	app := a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Siti"}).Id)
	a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", recruiter, map[string]any{
		"startDate": a.agencyToday(), "money": map[string]any{"feeAmount": "15000", "feeCurrency": "MYR"}}, http.StatusCreated)
	require.NotEmpty(t, a.performance(recruiter, "").Total.Fees, "with fees, before")

	perms := slices.DeleteFunc(authz.PermissionsForRole(api.RoleRecruiter), func(p api.Permission) bool {
		return p == api.PermissionPlacementsFeesRead || p == api.PermissionPlacementsFeesUpdate
	})
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	p := a.performance(recruiter, "")
	assert.True(t, p.FeesHidden)
	assert.Equal(t, 1, p.Total.Placements, "the placement still counts")
	assert.Empty(t, p.Total.Fees)
	for _, r := range p.Rows {
		assert.Empty(t, r.Fees)
	}
}

// Someone who may not see the team's numbers sees only the fees of their own
// placements in the summary report, as in the other reports.
func TestTheSummaryShowsRecruitersOnlyTheirOwnFees(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter]
	company := a.createCompany(owner.Token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(owner.Token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	for _, u := range []testutil.User{admin, recruiter} {
		app := a.addToJob(u.Token, job.Id, a.createCandidate(u.Token, map[string]any{"firstName": u.ID}).Id)
		a.placement(http.MethodPost, "/v1/applications/"+app.Id+"/placement", u.Token, map[string]any{
			"startDate": a.agencyToday(), "money": map[string]any{"feeAmount": "10000", "feeCurrency": "MYR"}}, http.StatusCreated)
	}
	fees := func(token string) map[string][]api.MoneyTotal {
		out := map[string][]api.MoneyTotal{}
		for _, r := range a.report(token, "").Recruiters {
			id, _ := r.RecruiterId.Get()
			out[id] = r.Fees
		}
		return out
	}
	mine := fees(recruiter.Token)
	assert.Equal(t, []api.MoneyTotal{{Currency: "MYR", Amount: "10000.00"}}, mine[recruiter.ID])
	assert.Empty(t, mine[admin.ID], "a colleague's fee is not shown")
	team := fees(owner.Token)
	assert.NotEmpty(t, team[admin.ID], "an owner sees the team's")
	assert.NotEmpty(t, team[recruiter.ID])
}

// The dashboard counts every job the chosen people own, however many.
func TestOwnedJobsAreAllCounted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	company := a.createCompany(owner.Token, map[string]any{"name": "Contoh Berhad"})
	const many = 20001
	_, err := testutil.Current.Admin.Exec(t.Context(), `INSERT INTO job_order (tenant_id, company_id, title, owner_id, created_by)
		SELECT $1, $2, 'Job ' || n, $3, $3 FROM generate_series(1, $4::integer) n`, tenant.ID, company.Id, owner.ID, many)
	require.NoError(t, err)
	require.NoError(t, database.InTx(context.Background(), a.deps.Pool, authz.System(tenant.ID), func(tx pgx.Tx) error {
		ids, err := a.modules.Jobs.IDsOwnedBy(t.Context(), tx, []string{owner.ID})
		require.NoError(t, err)
		assert.Len(t, ids, many, "none left out")
		return nil
	}))
}
