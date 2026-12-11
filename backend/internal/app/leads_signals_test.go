package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func leadNamed(leads []api.JobLead, title, company string) *api.JobLead {
	for i := range leads {
		if leads[i].Title == title && leads[i].CompanyName == company {
			return &leads[i]
		}
	}
	return nil
}

// The owner's "hot signals beyond the ad" (1.170.0): one lead per job however
// many sites post it (its copies "Also on" it), how long its ad has been open,
// posted again after its earlier ad closed, how many roles its company has
// open, and whether the company is the agency's client.
func TestJobLeadsSayWhyALeadIsHotAndListOneLeadPerJob(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	onLinkedIn := a.saveLead(token, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager", "url": "https://www.linkedin.com/jobs/view/4300000001/"})
	onJobStreet := a.saveLead(token, map[string]any{"companyName": "Maju Foods Sdn. Bhd.", "title": "Finance  manager", "url": "https://my.jobstreet.com/job/81300001"})
	a.saveLead(token, map[string]any{"companyName": "Maju Foods Bhd", "title": "HR Executive", "url": "https://my.jobstreet.com/job/81300002"})
	earlier := a.saveLead(token, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant", "url": "https://my.jobstreet.com/job/81300003"})
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET closed_at = now() - interval '3 days', first_seen_at = now() - interval '60 days' WHERE id = $1`, earlier.Id)
	require.NoError(t, err)
	again := a.saveLead(token, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant", "url": "https://my.jobstreet.com/job/81300004"})
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET posted_at = now() - interval '40 days' WHERE id = $1`, onLinkedIn.Id)
	require.NoError(t, err)
	client := a.createCompany(token, map[string]any{"name": "Maju Foods Sdn Bhd", "category": "signed_client"})
	res := a.request(http.MethodPatch, "/v1/job-leads/"+onLinkedIn.Id, token, map[string]any{"version": a.jobLead(token, onLinkedIn.Id).Version, "companyId": client.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	all := a.jobLeads(token, "?open=true")
	assert.Nil(t, leadNamed(all, "Finance manager", "Maju Foods Sdn. Bhd."), "a copy is listed with the job's first ad, not on its own")
	maju := leadNamed(all, "Finance Manager", "Maju Foods")
	require.NotNil(t, maju)
	require.NotNil(t, maju.AlsoAt)
	assert.Equal(t, []api.LeadCopy{{LeadId: onJobStreet.Id, Url: "https://my.jobstreet.com/job/81300001"}}, *maju.AlsoAt)
	require.NotNil(t, maju.Signals)
	assert.GreaterOrEqual(t, maju.Signals.OpenDays.MustGet(), 40, "open 40 days")
	assert.Equal(t, 2, maju.Signals.Roles, "two jobs at Maju, one per job however many sites")
	assert.True(t, maju.Signals.Client, "linked to a signed client")
	assert.False(t, maju.Signals.Reposted)

	sinar := leadNamed(all, "Accountant", "Sinar Kapital")
	require.NotNil(t, sinar)
	assert.Equal(t, again.Id, sinar.Id)
	assert.True(t, sinar.Signals.Reposted, "posted again after its earlier ad closed")
	assert.False(t, sinar.Signals.Client)

	jobstreet := a.jobLeads(token, "?open=true&site=jobstreet")
	assert.NotNil(t, leadNamed(jobstreet, "Finance manager", "Maju Foods Sdn. Bhd."), "one site's list shows its own copy")
	closed := a.jobLeads(token, "")
	gone := leadNamed(closed, "Accountant", "Sinar Kapital")
	require.NotNil(t, gone)
	for _, l := range closed {
		if l.Id == earlier.Id {
			assert.True(t, l.Signals.OpenDays.IsNull(), "a closed ad is not open")
		}
	}
}

// Review of 1.170.1: a list filtered by status, favourites or words shows a
// lead whose job has another copy (that copy may not match the filter).
func TestAFilteredListShowsACopyThatMatches(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	a.saveLead(token, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager", "url": "https://www.linkedin.com/jobs/view/4300000011/"})
	copied := a.saveLead(token, map[string]any{"companyName": "Maju Foods Sdn Bhd", "title": "Finance Manager", "url": "https://my.jobstreet.com/job/81300011"})
	res := a.request(http.MethodPatch, "/v1/job-leads/"+copied.Id, token, map[string]any{"version": copied.Version, "status": "contacted"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	got := a.jobLeads(token, "?status=contacted")
	require.Len(t, got, 1, "the contacted copy is found")
	assert.Equal(t, copied.Id, got[0].Id)
	assert.Len(t, a.jobLeads(token, "?open=true"), 1, "unfiltered: one lead for the job")
}
