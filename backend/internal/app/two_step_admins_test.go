package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func twoStepStatusOf(t *testing.T, a *testApp, token string) api.TwoStepStatus {
	t.Helper()
	var s api.TwoStepStatus
	res := a.request(http.MethodGet, "/v1/me/two-step", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&s)
	return s
}

// A company can require two-step sign-in of its owners and admins only (the
// people who decide who sees what); a company made with hp tenant starts so.
// They set it up at their next sign-in and cannot turn it off; everyone else
// signs in with their password as before.
func TestTwoStepCanBeRequiredOfOwnersAndAdminsOnly(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter]
	for _, u := range []testutil.User{owner, admin, recruiter} {
		setPassword(t, u.ID, testPassword)
	}
	adminEmail, recruiterEmail := emailOf(api.RoleAdmin, tenant.ID), emailOf(api.RoleRecruiter, tenant.ID)
	_, adminToken := a.signIn(map[string]any{"email": adminEmail, "password": testPassword})
	require.NotEmpty(t, adminToken, "not required yet")

	// The owner needs it first, then requires it of owners and admins.
	res := a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": false, "requiredForAdmins": true})
	assert.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	twoStepOn(t, a, owner.Token)
	_, recruiterToken := a.signIn(map[string]any{"email": recruiterEmail, "password": testPassword})
	require.NotEmpty(t, recruiterToken)
	res = a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": false, "requiredForAdmins": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	time.Sleep(1100 * time.Millisecond) // sessions end at the next whole second
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/me", adminToken, nil).Status, "the admin without it is signed out")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", recruiterToken, nil).Status, "the recruiter is not")

	setupChallenge := challengeOf(t, a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": adminEmail, "password": testPassword}),
		api.ErrorCodeTWOSTEPSETUPREQUIRED)
	res, token := a.signIn(map[string]any{"email": recruiterEmail, "password": testPassword})
	assert.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	s := twoStepStatusOf(t, a, token)
	assert.False(t, s.Required)
	assert.True(t, s.RequiredForAdmins)
	assert.False(t, s.RequiredOfYou, "not of a recruiter")
	assert.True(t, twoStepStatusOf(t, a, owner.Token).RequiredOfYou)

	// The admin sets it up while signing in, and may not turn it off; the "required" alone keeps it for admins.
	var setup api.TwoStepSetup
	res = a.request(http.MethodPost, "/v1/auth/two-step/setup", "", map[string]any{"challenge": setupChallenge})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&setup)
	var enabled api.TwoStepEnabled
	res = a.request(http.MethodPost, "/v1/auth/two-step/setup/confirm", "", map[string]any{"challenge": setupChallenge, "code": nextCode(t, setup.Secret, 0)})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&enabled)
	adminToken = enabled.Session.Token
	res = a.request(http.MethodPost, "/v1/me/two-step/disable", adminToken, map[string]any{"password": testPassword})
	assert.Equal(t, api.ErrorCodeTEAMCHANGENOTALLOWED, res.Error().Error.Code, "%s", res.Body)
	res = a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, twoStepStatusOf(t, a, owner.Token).RequiredForAdmins, "left out: unchanged")
	events := audited(t, tenant.ID, "agency.two_step_required")
	require.Len(t, events, 1, "saved as it was: nothing")

	// Stopping it lets the owners and admins choose again.
	res = a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": false, "requiredForAdmins": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.False(t, twoStepStatusOf(t, a, adminToken).RequiredOfYou)
	assert.Len(t, audited(t, tenant.ID, "agency.two_step_required"), 2)
}

// hp tenant makes a company that requires two-step sign-in of its owners and admins.
func TestANewCompanyRequiresTwoStepOfItsAdmins(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	require.NoError(t, app.RequireTwoStepOfAdmins(context.Background(), testutil.Current.Admin, tenant.ID))
	setPassword(t, tenant.Users[api.RoleOwner].ID, testPassword)
	challengeOf(t, a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": emailOf(api.RoleOwner, tenant.ID), "password": testPassword}),
		api.ErrorCodeTWOSTEPSETUPREQUIRED)
}

// Requiring it of owners and admins too, once everyone has to use it, signs
// out only the owners and admins without it: a recruiter signed in since (with
// Microsoft: no code asked) stays signed in, as on any save that does not
// newly require it of them. The answer says what was saved.
func TestRequiringTwoStepOfAdminsTooSignsOutOnlyThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner := tenant.Users[api.RoleOwner]
	twoStepOn(t, a, owner.Token)
	res := a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": true, "requiredForAdmins": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	time.Sleep(1100 * time.Millisecond) // sessions end at the next whole second

	// Signed in since, with Microsoft.
	signedInSince := func(role api.Role) string {
		token, err := testutil.Verifier().Mint(tenant.ID, tenant.Users[role].ID, time.Hour)
		require.NoError(t, err)
		require.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", token, nil).Status)
		return token
	}
	admin, recruiter := signedInSince(api.RoleAdmin), signedInSince(api.RoleRecruiter)

	res = a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": true, "requiredForAdmins": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	time.Sleep(1100 * time.Millisecond)
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/me", admin, nil).Status, "newly required of the admin")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", recruiter, nil).Status, "not newly required of a recruiter")

	var saved api.TwoStepPolicy
	res = a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&saved)
	assert.False(t, saved.Required)
	require.NotNil(t, saved.RequiredForAdmins, "left out: the answer still says what was kept")
	assert.True(t, *saved.RequiredForAdmins)
}

// Made an admin while it is required of owners and admins, someone without it
// is signed out, to set it up at their next sign-in, as an admin without it
// was when it was required.
func TestAMemberMadeAdminSetsUpTwoStepWhenAdminsNeedIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	twoStepOn(t, a, owner.Token)
	res := a.request(http.MethodPut, "/v1/agency/two-step", owner.Token, map[string]any{"required": false, "requiredForAdmins": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	res = a.request(http.MethodPatch, "/v1/team/"+recruiter.ID, owner.Token, map[string]any{"role": api.RoleAdmin})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodPatch, "/v1/team/"+sourcer.ID, owner.Token, map[string]any{"role": api.RoleRecruiter})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	time.Sleep(1100 * time.Millisecond) // sessions end at the next whole second
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/me", recruiter.Token, nil).Status, "now an admin, without it")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", sourcer.Token, nil).Status, "not required of a recruiter")
}
