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

func (a *testApp) leadFollowUps(token string) api.LeadFollowUpList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/job-leads/follow-ups", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.LeadFollowUpList
	res.JSON(&out)
	return out
}

func (a *testApp) patchLead(token, id string, body map[string]any) api.JobLead {
	a.t.Helper()
	body["version"] = a.jobLead(token, id).Version
	res := a.request(http.MethodPatch, "/v1/job-leads/"+id, token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.JobLead
	res.JSON(&out)
	return out
}

func (a *testApp) nudge(token string, l api.JobLead) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/job-leads/"+l.Id+"/nudges", token, map[string]any{"version": l.Version})
}

// Follow-ups that run themselves (1.180.0): marking a lead contacted sets its
// follow-up four days on (a day chosen is kept); when the day comes it is
// listed with a drafted note naming the role, never the candidates; each sent
// sets the next four days on, none after the third; a closed ad drops off.
func TestLeadFollowUpsRunThemselves(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleViewer)
	token, viewer := tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleViewer].Token
	maju := a.saveLead(token, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager", "location": "Petaling Jaya"})
	chosen := a.saveLead(token, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant"})
	gone := a.saveLead(token, map[string]any{"companyName": "Closed Co", "title": "Clerk"})

	empty := a.leadFollowUps(token)
	assert.Empty(t, empty.Items)
	day := empty.Day.Time
	contacted := a.patchLead(token, maju.Id, map[string]any{"status": "contacted"})
	require.False(t, contacted.FollowUpOn.IsNull())
	assert.Equal(t, day.AddDate(0, 0, 4), contacted.FollowUpOn.MustGet().Time, "followed up four days on")
	picked := a.patchLead(token, chosen.Id, map[string]any{"status": "contacted", "followUpOn": day.AddDate(0, 0, 10).Format("2006-01-02")})
	assert.Equal(t, day.AddDate(0, 0, 10), picked.FollowUpOn.MustGet().Time, "a day chosen is kept")
	a.patchLead(token, gone.Id, map[string]any{"status": "contacted"})
	assert.Empty(t, a.leadFollowUps(token).Items, "not due yet")

	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET follow_up_on = follow_up_on - 4 WHERE id = ANY($1)`, []string{maju.Id, gone.Id})
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET closed_at = now() WHERE id = $1`, gone.Id)
	require.NoError(t, err)
	due := a.leadFollowUps(token)
	require.Len(t, due.Items, 1, "the closed ad drops off")
	f := due.Items[0]
	assert.Equal(t, maju.Id, f.Lead.Id)
	assert.Zero(t, f.Nudges)
	assert.False(t, f.Since.IsNull(), "when it was marked contacted")
	assert.Equal(t, "Following up: Finance Manager", f.Draft.Subject)
	assert.Contains(t, f.Draft.Body, "the Finance Manager role at Maju Foods (Petaling Jaya)")

	res := a.nudge(viewer, f.Lead)
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	res = a.nudge(token, api.JobLead{Id: f.Lead.Id, Version: f.Lead.Version - 1})
	assert.Equal(t, http.StatusConflict, res.Status, "a stale version: %s", res.Body)
	lead := f.Lead
	for n := 1; n <= 3; n++ {
		res = a.nudge(token, lead)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&lead)
		assert.Equal(t, api.LeadStatus("follow_up"), lead.Status)
		if n < 3 {
			assert.Equal(t, day.AddDate(0, 0, 4), lead.FollowUpOn.MustGet().Time, "follow-up %d sent: the next four days on", n)
			_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET follow_up_on = $2::date WHERE id = $1`, lead.Id, day)
			require.NoError(t, err)
			again := a.leadFollowUps(token)
			require.Len(t, again.Items, 1)
			assert.Equal(t, n, again.Items[0].Nudges)
			lead = again.Items[0].Lead
		}
	}
	assert.True(t, lead.FollowUpOn.IsNull(), "none after the third")
	assert.Empty(t, a.leadFollowUps(token).Items)

	recontacted := a.patchLead(token, maju.Id, map[string]any{"status": "contacted"})
	assert.Equal(t, day.AddDate(0, 0, 4), recontacted.FollowUpOn.MustGet().Time, "contacted again: followed up again")
}
