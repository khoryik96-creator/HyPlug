package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Create job from this lead (1.188.0): the job is added from the lead's
// details, linked to the lead, and the lead is marked as became a client; the
// lead then shows its job. One lead makes one job.
func TestAJobMadeFromALeadIsLinkedToIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPost, "/v1/job-leads", token, map[string]any{
		"companyName": "Maju Foods Bhd", "title": "Finance Manager", "location": "Shah Alam", "adText": "Lead the finance team of a food maker.",
	})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var lead api.JobLead
	res.JSON(&lead)
	assert.True(t, lead.Job.IsNull(), "no job yet")
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Bhd"})

	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager", "location": "Shah Alam",
		"description": "Lead the finance team of a food maker.", "jobLeadId": lead.Id})
	got := a.jobLead(token, lead.Id)
	assert.Equal(t, api.LeadStatusClient, got.Status, "the lead became a client")
	assert.Equal(t, lead.Version+1, got.Version)
	linked, err := got.Job.Get()
	require.NoError(t, err, "the lead shows its job")
	assert.Equal(t, api.JobLeadJob{Id: job.Id, Title: "Finance Manager"}, linked)
	listed := a.jobLeads(token, "")
	require.Len(t, listed, 1)
	listedJob, err := listed[0].Job.Get()
	require.NoError(t, err, "the list shows it too")
	assert.Equal(t, job.Id, listedJob.Id)

	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'job_lead.updated' AND entity_id = $2`, tenant.ID, lead.Id).Scan(&changes))
	assert.Contains(t, changes, job.Id, "the link is recorded")
	assert.Contains(t, changes, `"client"`)

	res = a.request(http.MethodPost, "/v1/jobs", token, map[string]any{"companyId": company.Id, "title": "Finance Manager (again)", "jobLeadId": lead.Id})
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeJOBLEADHASJOB, res.Error().Error.Code)
	assert.Equal(t, job.Id, (*res.Error().Error.Details)["jobId"])

	res = a.request(http.MethodPost, "/v1/jobs", token, map[string]any{"companyId": company.Id, "title": "Auditor", "jobLeadId": "lead_01jbz6w0m0k8q9x2r3s4t5v6w7"})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"jobLeadId"}, fieldNames(t, res.Error()), "no such lead")

	// Making a job from a lead changes the lead: it needs leads:manage too.
	second := a.request(http.MethodPost, "/v1/job-leads", owner, map[string]any{"companyName": "Maju Foods Bhd", "title": "Accountant"})
	require.Equal(t, http.StatusCreated, second.Status, "%s", second.Body)
	var accountant api.JobLead
	second.JSON(&accountant)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionLeadsManage),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	res = a.request(http.MethodPost, "/v1/jobs", token, map[string]any{"companyId": company.Id, "title": "Accountant", "jobLeadId": accountant.Id})
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	assert.Equal(t, api.LeadStatusNew, a.jobLead(owner, accountant.Id).Status, "the lead is as it was")

	var jobs api.JobOrderPage
	a.request(http.MethodGet, "/v1/jobs", owner, nil).JSON(&jobs)
	assert.Len(t, jobs.Items, 1, "a job refused with its lead is not added")
}
