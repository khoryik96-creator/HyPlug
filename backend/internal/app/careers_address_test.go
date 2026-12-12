package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) careersPage(slug string) (int, api.CareersPage) {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/public/careers/"+slug, "", nil)
	var out api.CareersPage
	if res.Status == http.StatusOK {
		res.JSON(&out)
	}
	return res.Status, out
}

// The careers page address (1.181.0): made from the company name at sign-up,
// changed by an owner or admin (tidied as typed); the address it had keeps
// working and says the one it has now; no other company may take an address
// another has or had; an address the page had can be taken again.
func TestCareersAddressChangesAndTheOldOneKeepsWorking(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	owner, recruiter, otherOwner := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token, other.Users[api.RoleOwner].Token
	before := a.me(owner).Tenant.CareersSlug
	set := func(token, slug string) *response {
		return a.request(http.MethodPut, "/v1/agency/careers-address", token, map[string]any{"slug": slug})
	}

	assert.Equal(t, http.StatusForbidden, set(recruiter, "anything-new").Status, "settings:manage")
	res := set(owner, "!!")
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	fresh := "Hyppies Recruitment " + tenant.ID[len(tenant.ID)-6:]
	res = set(owner, fresh)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var saved api.Tenant
	res.JSON(&saved)
	want := "hyppies-recruitment-" + tenant.ID[len(tenant.ID)-6:]
	assert.Equal(t, want, saved.CareersSlug, "tidied as typed")
	assert.Equal(t, want, a.me(owner).Tenant.CareersSlug)

	status, page := a.careersPage(want)
	require.Equal(t, http.StatusOK, status)
	assert.Equal(t, want, page.Slug)
	status, page = a.careersPage(before)
	require.Equal(t, http.StatusOK, status, "the address it had keeps working")
	assert.Equal(t, want, page.Slug, "and says the one it has now")

	for _, taken := range []string{want, before} {
		res = set(otherOwner, taken)
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", taken, res.Body)
		assert.Equal(t, api.ErrorCodeCAREERSADDRESSTAKEN, res.Error().Error.Code)
	}
	res = set(owner, before)
	require.Equal(t, http.StatusOK, res.Status, "the address it had can be taken again: %s", res.Body)
	status, page = a.careersPage(want)
	require.Equal(t, http.StatusOK, status, "and the one in between still works")
	assert.Equal(t, before, page.Slug)
}
