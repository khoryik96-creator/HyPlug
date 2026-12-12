package app_test

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) leadInbox(token string) api.LeadInbox {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/job-leads/inbox", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.LeadInbox
	res.JSON(&out)
	return out
}

func inboxItem(in api.LeadInbox, company string) *api.LeadInboxItem {
	for i := range in.Items {
		if in.Items[i].Lead.CompanyName == company {
			return &in.Items[i]
		}
	}
	return nil
}

// Leads › Today (1.179.0): the fresh open leads not looked at yet, one per
// job, best first (a client's, a company hiring several roles, posted
// lately), each saying why; only 10, the rest counted; leads looked at, old
// or closed are left out.
func TestLeadInboxShowsTheBestFreshLeadsFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleViewer)
	token, viewer := tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleViewer].Token

	plain := a.saveLead(token, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant", "url": "https://my.jobstreet.com/job/81400001"})
	clientLead := a.saveLead(token, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager", "url": "https://my.jobstreet.com/job/81400002"})
	client := a.createCompany(token, map[string]any{"name": "Maju Foods Sdn Bhd", "category": "signed_client"})
	res := a.request(http.MethodPatch, "/v1/job-leads/"+clientLead.Id, token, map[string]any{"version": clientLead.Version, "companyId": client.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for i, title := range []string{"Data Engineer", "Data Analyst", "Data Scientist"} {
		a.saveLead(token, map[string]any{"companyName": "Kenanga Analytics", "title": title, "url": fmt.Sprintf("https://my.jobstreet.com/job/8141000%d", i)})
	}
	looked := a.saveLead(token, map[string]any{"companyName": "Axiata", "title": "Payroll Lead"})
	res = a.request(http.MethodPatch, "/v1/job-leads/"+looked.Id, token, map[string]any{"version": looked.Version, "status": "to_contact"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	old := a.saveLead(token, map[string]any{"companyName": "Old Co", "title": "Clerk"})
	closed := a.saveLead(token, map[string]any{"companyName": "Closed Co", "title": "Clerk"})
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET first_seen_at = now() - interval '9 days' WHERE id = $1`, old.Id)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET closed_at = now() WHERE id = $1`, closed.Id)
	require.NoError(t, err)

	res = a.request(http.MethodGet, "/v1/job-leads/inbox", viewer, nil)
	assert.Equal(t, http.StatusForbidden, res.Status, "leads:read: %s", res.Body)

	in := a.leadInbox(token)
	require.Len(t, in.Items, 5, "the fresh open leads not looked at yet")
	assert.Zero(t, in.More)
	assert.Equal(t, clientLead.Id, in.Items[0].Lead.Id, "a client's first")
	assert.Equal(t, []string{"A client", "Posted today"}, in.Items[0].Why)
	kenanga := inboxItem(in, "Kenanga Analytics")
	require.NotNil(t, kenanga)
	assert.Equal(t, []string{"Hiring 3 roles", "Posted today"}, kenanga.Why)
	assert.Equal(t, plain.Id, in.Items[len(in.Items)-1].Lead.Id, "only fresh: last")
	assert.Equal(t, []string{"Posted today"}, in.Items[len(in.Items)-1].Why)
	for _, gone := range []string{"Axiata", "Old Co", "Closed Co"} {
		assert.Nil(t, inboxItem(in, gone), "%s: looked at, first seen over a week ago, or closed", gone)
	}
	assert.Equal(t, api.LeadMorningState("off"), in.Morning.State)
	assert.Equal(t, "Malaysia", in.Morning.Region)

	for i := range 8 {
		a.saveLead(token, map[string]any{"companyName": fmt.Sprintf("Firma %d", i), "title": "Clerk"})
	}
	in = a.leadInbox(token)
	assert.Len(t, in.Items, 10)
	assert.Equal(t, 3, in.More, "13 fresh: 10 shown, 3 more")
	assert.Equal(t, clientLead.Id, in.Items[0].Lead.Id)
}

// The morning search (1.179.0): off until turned on; on, it says why it
// cannot run (internet search not set up, no open jobs); once it can, it is
// due, starts once a day for those who manage leads, searches JobStreet for
// the open jobs' titles (each search counted) and makes leads of what it
// finds, which come into the inbox.
func TestLeadMorningSearchFillsTheInbox(t *testing.T) {
	t.Parallel()
	a, fake, _ := searchApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer, api.RoleViewer)
	owner, sourcer, viewer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleViewer].Token
	start := func(token string) *response {
		return a.request(http.MethodPost, "/v1/job-leads/inbox/morning-search", token, nil)
	}

	res := start(sourcer)
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADMORNINGOFF, res.Error().Error.Code)
	res = a.request(http.MethodPut, "/v1/job-leads/inbox/setting", viewer, map[string]any{"enabled": true, "region": "Malaysia"})
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	res = a.request(http.MethodPut, "/v1/job-leads/inbox/setting", sourcer, map[string]any{"enabled": true, "region": "  "})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPut, "/v1/job-leads/inbox/setting", sourcer, map[string]any{"enabled": true, "region": " Kuala  Lumpur "})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var m api.LeadMorning
	res.JSON(&m)
	assert.True(t, m.Enabled)
	assert.Equal(t, "Kuala Lumpur", m.Region)
	assert.Equal(t, api.LeadMorningState("unavailable"), m.State)
	assert.Contains(t, m.Note.MustGet(), "Settings › Integrations")

	a.turnOnSearch(owner, 100)
	in := a.leadInbox(sourcer)
	assert.Equal(t, api.LeadMorningState("unavailable"), in.Morning.State)
	assert.Equal(t, "There are no open jobs to search JobStreet for.", in.Morning.Note.MustGet())
	res = start(sourcer)
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADMORNINGOFF, res.Error().Error.Code)

	company := a.createCompany(owner, map[string]any{"name": "Client Bhd"})
	a.createJob(owner, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	a.createJob(owner, map[string]any{"companyId": company.Id, "title": "finance  manager"})
	in = a.leadInbox(sourcer)
	assert.Equal(t, api.LeadMorningState("due"), in.Morning.State)
	assert.Equal(t, []string{"finance manager"}, in.Morning.Titles, "each title once")
	fake.answer([]map[string]string{
		{"title": "Finance Manager at Maybank", "url": "https://my.jobstreet.com/job/81450001", "content": "Maybank is hiring in Kuala Lumpur, Malaysia. Posted 2 days ago"},
		{"title": "Finance Manager | Grab", "url": "https://my.jobstreet.com/job/81450002", "content": "Grab, Kuala Lumpur, Malaysia"},
		{"title": "Finance Manager at CIMB", "url": "https://www.linkedin.com/jobs/view/4012345679/", "content": "CIMB, Kuala Lumpur, Malaysia"},
	}, nil)
	a.saveLead(sourcer, map[string]any{"companyName": "Grab", "title": "Finance Manager", "url": "https://my.jobstreet.com/job/81450002"})

	res = start(viewer)
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	res = start(sourcer)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	res.JSON(&m)
	assert.Equal(t, api.LeadMorningState("queued"), m.State)
	res = start(sourcer)
	require.Equal(t, http.StatusAccepted, res.Status, "once a day: %s", res.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	queries := fake.searches()
	require.Len(t, queries, 1, "one title, one search, however often it was started")
	assert.Contains(t, queries[0], "jobstreet")
	assert.Contains(t, queries[0], "Kuala Lumpur")
	assert.Equal(t, 1, a.searchSettings(owner).UsedThisMonth, "counted against the cap")
	in = a.leadInbox(sourcer)
	assert.Equal(t, api.LeadMorningState("done"), in.Morning.State)
	assert.Equal(t, 2, in.Morning.Found, "the JobStreet ads")
	assert.Equal(t, 1, in.Morning.Added, "Grab's was a lead already")
	maybank := inboxItem(in, "Maybank")
	require.NotNil(t, maybank, "%+v", in.Items)
	assert.Equal(t, api.LeadOrigin("web"), maybank.Lead.Origin)
	assert.NotNil(t, inboxItem(in, "Grab"))

	res = a.request(http.MethodPut, "/v1/job-leads/inbox/setting", sourcer, map[string]any{"enabled": false, "region": "Kuala Lumpur"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&m)
	assert.Equal(t, api.LeadMorningState("done"), m.State, "today's ran, even if turned off since")
	assert.False(t, m.Enabled)
}
