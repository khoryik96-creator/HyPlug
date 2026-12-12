package app_test

import (
	"context"
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Review of 1.179.0 (1.180.1): those who may not read candidates see no
// candidates counted on Today or in a follow-up's note, and the order is by
// the rest; for those who may, every fresh lead's candidates are found in
// the background, not only the ten shown's.
func TestLeadInboxCountsCandidatesOnlyForThoseWhoMayReadThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	lead := a.saveLead(owner, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager"})
	fresh := a.saveLead(owner, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant"})
	cand := a.createCandidate(owner, map[string]any{"firstName": "Aina", "lastName": "Rahman", "email": "aina.inbox@example.com"})
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO lead_person (tenant_id, lead_id, candidate_id, position) VALUES ($1, $2, $3, 0)`,
		tenant.ID, lead.Id, cand.Id)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET people_at = now() WHERE id = $1`, lead.Id)
	require.NoError(t, err)

	in := a.leadInbox(owner)
	item := inboxItem(in, "Maju Foods")
	require.NotNil(t, item)
	assert.Equal(t, 1, item.People)
	assert.Contains(t, item.Why, "1 of your candidates fits")
	var asked bool
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT people_asked_at IS NOT NULL FROM job_lead WHERE id = $1`, fresh.Id).Scan(&asked))
	assert.True(t, asked, "a fresh lead's candidates are being found, shown or not")

	a.setRole(owner, "sourcer", map[string]any{"version": 0, "permissions": []string{"leads:read", "leads:manage"}, "candidateScope": "all", "jobCandidates": false}, http.StatusOK)
	in = a.leadInbox(sourcer)
	item = inboxItem(in, "Maju Foods")
	require.NotNil(t, item)
	assert.Zero(t, item.People, "not counted without candidates:read")
	assert.NotContains(t, item.Why, "1 of your candidates fits")

	a.patchLead(owner, lead.Id, map[string]any{"status": "contacted"})
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET follow_up_on = current_date - 1 WHERE id = $1`, lead.Id)
	require.NoError(t, err)
	due := a.leadFollowUps(sourcer)
	require.Len(t, due.Items, 1)
	assert.Zero(t, due.Items[0].People)
	assert.NotContains(t, due.Items[0].Draft.Body, "candidate", "the note claims no candidates they may not see")
	assert.Contains(t, a.leadFollowUps(owner).Items[0].Draft.Body, "I have a candidate who fits it")
}

// Review of 1.179.0 (1.180.1): with the month's searches used up the morning
// search says so (it is not due, so Today does not try it each time); with
// more fresh leads than are weighed the count says "at least"; and how long
// an ad has been open is counted in the server's time zone.
func TestLeadInboxSaysWhenTheCapIsUsedUpAndCountsInTheServersDays(t *testing.T) {
	t.Parallel()
	a, _, _ := searchApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	a.turnOnSearch(owner, 5)
	company := a.createCompany(owner, map[string]any{"name": "Client Bhd"})
	a.createJob(owner, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	res := a.request(http.MethodPut, "/v1/job-leads/inbox/setting", sourcer, map[string]any{"enabled": true, "region": "Malaysia"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, api.LeadMorningState("due"), a.leadInbox(sourcer).Morning.State)
	_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO lead_search_usage (tenant_id, month, used)
		VALUES ($1, date_trunc('month', now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date, 5)`, tenant.ID)
	require.NoError(t, err)
	in := a.leadInbox(sourcer)
	assert.Equal(t, api.LeadMorningState("unavailable"), in.Morning.State)
	assert.Contains(t, in.Morning.Note.MustGet(), "used up")

	// Posted at midnight today in Kuala Lumpur (16:00 yesterday in UTC): posted today, not yesterday.
	today := a.saveLead(owner, map[string]any{"companyName": "Midnight Co", "title": "Clerk"})
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET posted_at =
		date_trunc('day', now() AT TIME ZONE 'Asia/Kuala_Lumpur') AT TIME ZONE 'Asia/Kuala_Lumpur' WHERE id = $1`, today.Id)
	require.NoError(t, err)
	midnight := inboxItem(a.leadInbox(sourcer), "Midnight Co")
	require.NotNil(t, midnight)
	assert.Equal(t, []string{"Posted today"}, midnight.Why)

	_, err = testutil.Current.Admin.Exec(ctx, `INSERT INTO job_lead (tenant_id, company_name, title, created_by)
		SELECT $1, 'Firma ' || g, 'Clerk', 'system' FROM generate_series(1, 301) g`, tenant.ID)
	require.NoError(t, err)
	in = a.leadInbox(sourcer)
	assert.True(t, in.AtLeast, "more fresh leads than are weighed")
	assert.Equal(t, 290, in.More)
}

// Review of 1.178.1 (1.180.1): a company's LinkedIn page with a character
// LinkedIn writes encoded (Applecrumby®) is found by its name in the address,
// as Leads' Add company looks for it before adding one.
func TestCompaniesFoundByAnEncodedLinkedinName(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	saved := a.createCompany(owner, map[string]any{"name": "Applecrumby", "linkedinUrl": "my.linkedin.com/company/applecrumby®/about/"})
	res := a.request(http.MethodGet, "/v1/companies?limit=1&linkedinCompany="+url.QueryEscape("applecrumby%C2%AE"), owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.CompanyPage
	res.JSON(&list)
	require.Len(t, list.Items, 1)
	assert.Equal(t, saved.Id, list.Items[0].Id)
}

// Review of 1.180.0 (1.180.1): a follow-up is recorded only for a lead being
// followed up; marking a lead contacted does not keep a follow-up day gone by.
func TestLeadFollowUpsOnlyForLeadsBeingFollowedUp(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	token := tenant.Users[api.RoleSourcer].Token
	lead := a.saveLead(token, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager"})
	res := a.nudge(token, lead)
	assert.Equal(t, http.StatusBadRequest, res.Status, "a new lead is not being followed up: %s", res.Body)

	day := a.leadFollowUps(token).Day.Time
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET follow_up_on = $2::date - 9, version = version + 1 WHERE id = $1`, lead.Id, day)
	require.NoError(t, err)
	contacted := a.patchLead(token, lead.Id, map[string]any{"status": "contacted"})
	assert.Equal(t, day.AddDate(0, 0, 4), contacted.FollowUpOn.MustGet().Time, "a day gone by is not kept")
	assert.Empty(t, a.leadFollowUps(token).Items, "not due at once")
}
