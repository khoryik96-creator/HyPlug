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

func (a *testApp) leadFollows(token string) []api.LeadFollow {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/lead-follows", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.LeadFollowList
	res.JSON(&out)
	return out.Items
}

// The owner's ask (1.168.0, as CV Studio's Signed clients): each person
// follows their clients to pull their LinkedIn job ads; LinkedIn's number for
// a company is kept once read, and when its ads were last pulled. Following
// is each person's own, and only companies they may see.
func TestFollowingClientsToPullTheirLinkedInAds(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleRecruiter, api.RoleViewer)
	me, colleague, viewer := tenant.Users[api.RoleSourcer], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleViewer]
	maju := a.createCompany(me.Token, map[string]any{"name": "Maju Foods Bhd", "linkedinUrl": "https://www.linkedin.com/company/maju-foods/"})
	sinar := a.createCompany(me.Token, map[string]any{"name": "Sinar Kapital"})

	res := a.request(http.MethodPut, "/v1/lead-follows/"+maju.Id, me.Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var f api.LeadFollow
	res.JSON(&f)
	assert.Equal(t, maju.Id, f.CompanyId)
	assert.False(t, f.LinkedinCompanyId.IsSpecified() && !f.LinkedinCompanyId.IsNull(), "no number before a pull")
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/lead-follows/"+maju.Id, me.Token, nil).Status, "following again changes nothing")
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/lead-follows/"+sinar.Id, me.Token, nil).Status)
	assert.Len(t, a.leadFollows(me.Token), 2)
	assert.Empty(t, a.leadFollows(colleague.Token), "each person follows their own")

	res = a.request(http.MethodPost, "/v1/lead-follows/"+maju.Id+"/pulled", me.Token, map[string]any{"linkedinCompanyId": "1234567"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&f)
	assert.Equal(t, "1234567", f.LinkedinCompanyId.MustGet())
	assert.True(t, f.LastPulledAt.IsSpecified() && !f.LastPulledAt.IsNull())
	res = a.request(http.MethodPost, "/v1/lead-follows/"+maju.Id+"/pulled", me.Token, map[string]any{})
	res.JSON(&f)
	assert.Equal(t, "1234567", f.LinkedinCompanyId.MustGet(), "kept when a pull reads no number")
	res = a.request(http.MethodPost, "/v1/lead-follows/"+maju.Id+"/pulled", me.Token, map[string]any{"linkedinCompanyId": "maju"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "LinkedIn's numbers only: %s", res.Body)
	res = a.request(http.MethodPost, "/v1/lead-follows/"+maju.Id+"/pulled", colleague.Token, map[string]any{})
	assert.Equal(t, http.StatusNotFound, res.Status, "a company they do not follow")

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/lead-follows/"+maju.Id, viewer.Token, nil).Status, "following needs leads:manage")
	elsewhere := testutil.Current.NewTenant(t, api.RoleSourcer)
	theirs := a.createCompany(elsewhere.Users[api.RoleSourcer].Token, map[string]any{"name": "Other Agency Client"})
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPut, "/v1/lead-follows/"+theirs.Id, me.Token, nil).Status, "another agency's company")

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/lead-follows/"+sinar.Id, me.Token, nil).Status)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/lead-follows/"+sinar.Id, me.Token, nil).Status, "twice: nothing to do")
	got := a.leadFollows(me.Token)
	require.Len(t, got, 1)
	assert.Equal(t, maju.Id, got[0].CompanyId)

	// No limit (the owner): many companies followed, one more is fine.
	ctx := context.Background()
	for i := range 250 {
		_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO lead_follow (tenant_id, user_id, company_id) VALUES ($1, $2, $3)`,
			tenant.ID, me.ID, fmt.Sprintf("comp_%026d", i))
		require.NoError(t, err)
	}
	assert.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/lead-follows/"+sinar.Id, me.Token, nil).Status)
	assert.Len(t, a.leadFollows(me.Token), 252, "every one listed")
}

// Review of 1.170.1: merging two duplicate companies moves everyone's
// follows of the one merged away to the one kept, once per person.
func TestAMergeOfCompaniesKeepsTheirFollows(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	keep := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Foods Bhd"})
	dup := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Foods Sdn Bhd"})
	for _, follow := range []struct{ token, company string }{{sourcer.Token, dup.Id}, {recruiter.Token, dup.Id}, {recruiter.Token, keep.Id}} {
		require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/lead-follows/"+follow.company, follow.token, nil).Status)
	}
	res := a.request(http.MethodPost, "/v1/companies/"+keep.Id+"/merge", recruiter.Token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for _, who := range []string{sourcer.Token, recruiter.Token} {
		got := a.leadFollows(who)
		require.Len(t, got, 1, "one follow each, of the company kept")
		assert.Equal(t, keep.Id, got[0].CompanyId)
	}
}
