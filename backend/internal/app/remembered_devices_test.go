package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// twoStepOn sets up an authenticator app for a signed-in person (spending
// the code of the step now) and returns its secret and recovery codes.
func twoStepOn(t *testing.T, a *testApp, token string) (string, []string) {
	t.Helper()
	var setup api.TwoStepSetup
	res := a.request(http.MethodPost, "/v1/me/two-step/setup", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&setup)
	res = a.request(http.MethodPost, "/v1/me/two-step/confirm", token, map[string]any{"code": nextCode(t, setup.Secret, 0)})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var codes api.TwoStepRecoveryCodes
	res.JSON(&codes)
	return setup.Secret, codes.RecoveryCodes
}

func rememberMaxDaysOf(t *testing.T, res *response) any {
	t.Helper()
	return (*res.Error().Error.Details)["rememberMaxDays"]
}

func myTwoStep(t *testing.T, a *testApp, token string) api.TwoStepStatus {
	t.Helper()
	var s api.TwoStepStatus
	res := a.request(http.MethodGet, "/v1/me/two-step", token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&s)
	return s
}

func TestRememberThisDevice(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	setPassword(t, owner.ID, testPassword)
	setPassword(t, recruiter.ID, testPassword)
	ownerEmail, recruiterEmail := emailOf(api.RoleOwner, tenant.ID), emailOf(api.RoleRecruiter, tenant.ID)
	secret, _ := twoStepOn(t, a, owner.Token)
	recruiterSecret, _ := twoStepOn(t, a, recruiter.Token)
	signIn := func(email, password string, devices ...string) *response {
		body := map[string]any{"email": email, "password": password}
		if devices != nil {
			body["rememberedDevices"] = devices
		}
		return a.request(http.MethodPost, "/v1/auth/sign-in", "", body)
	}

	// The code step says how long the browser may be remembered (90 days unless the owner chose otherwise).
	res := signIn(ownerEmail, testPassword)
	challenge := challengeOf(t, res, api.ErrorCodeTWOSTEPREQUIRED)
	assert.EqualValues(t, 90, rememberMaxDaysOf(t, res))

	// The code with "remember for 30 days" gives this browser a token.
	before := time.Now()
	res = a.request(http.MethodPost, "/v1/auth/two-step", "", map[string]any{"challenge": challenge, "code": nextCode(t, secret, 1), "rememberDays": 30, "deviceLabel": "Chrome on Windows"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var session api.Session
	res.JSON(&session)
	require.NotNil(t, session.RememberedDevice)
	device := *session.RememberedDevice
	assert.WithinDuration(t, before.Add(30*24*time.Hour), device.ExpiresAt, time.Minute)
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", session.Token, nil).Status)

	// Its next sign-in takes only the password; the wrong password still fails.
	res = signIn(ownerEmail, testPassword, "not-a-token", device.Token)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	session = api.Session{}
	res.JSON(&session)
	assert.Nil(t, session.RememberedDevice, "no new token: the browser keeps the one it has")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", session.Token, nil).Status)
	assert.Equal(t, api.ErrorCodeSIGNINFAILED, signIn(ownerEmail, "a-wrong-password-1", device.Token).Error().Error.Code)
	status := myTwoStep(t, a, session.Token)
	require.Len(t, status.Devices, 1)
	assert.Equal(t, device.Id, status.Devices[0].Id)
	assert.Equal(t, "Chrome on Windows", status.Devices[0].Label)
	assert.True(t, status.Devices[0].LastUsedAt.IsSpecified() && !status.Devices[0].LastUsedAt.IsNull(), "used once")
	assert.Equal(t, 90, status.RememberMaxDays)

	// It is the owner's browser, not the recruiter's.
	challengeOf(t, signIn(recruiterEmail, testPassword, device.Token), api.ErrorCodeTWOSTEPREQUIRED)
	actions := auditActions(a.auditLog(session.Token, "?entityId="+owner.ID+"&limit=200"))
	assert.Contains(t, actions, "user.device_remembered", "remembering is audited")
	assert.Contains(t, actions, "user.signed_in")

	// A limit chosen by the owner: a longer choice is refused before the code is spent; a lower limit shortens what was remembered.
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/agency/two-step/remember", recruiter.Token, map[string]any{"maxDays": 30}).Status)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/agency/two-step/remember", session.Token, map[string]any{"maxDays": 45}).Status)
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/agency/two-step/remember", session.Token, map[string]any{"maxDays": 30}).Status)
	res = signIn(recruiterEmail, testPassword)
	recruiterChallenge := challengeOf(t, res, api.ErrorCodeTWOSTEPREQUIRED)
	assert.EqualValues(t, 30, rememberMaxDaysOf(t, res))
	code := nextCode(t, recruiterSecret, 1)
	res = a.request(http.MethodPost, "/v1/auth/two-step", "", map[string]any{"challenge": recruiterChallenge, "code": code, "rememberDays": 60})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPost, "/v1/auth/two-step", "", map[string]any{"challenge": recruiterChallenge, "code": code, "rememberDays": 30})
	require.Equal(t, http.StatusOK, res.Status, "the code was not spent: %s", res.Body)
	var recruiterSession api.Session
	res.JSON(&recruiterSession)
	require.NotNil(t, recruiterSession.RememberedDevice)
	assert.Equal(t, "A browser", myTwoStep(t, a, recruiterSession.Token).Devices[0].Label, "a browser that does not name itself")

	// A browser remembered for 90 days before the limit was lowered counts for 30 from when it was remembered.
	_, err := testutil.Current.Admin.Exec(context.Background(),
		`UPDATE remembered_device SET created_at = now() - interval '31 days', expires_at = now() + interval '59 days' WHERE id = $1`, device.Id)
	require.NoError(t, err)
	assert.Empty(t, myTwoStep(t, a, session.Token).Devices, "past the company's limit")
	challengeOf(t, signIn(ownerEmail, testPassword, device.Token), api.ErrorCodeTWOSTEPREQUIRED)
	_, err = testutil.Current.Admin.Exec(context.Background(),
		`UPDATE remembered_device SET created_at = now() - interval '1 day', expires_at = now() - interval '1 second' WHERE id = $1`, device.Id)
	require.NoError(t, err)
	challengeOf(t, signIn(ownerEmail, testPassword, device.Token), api.ErrorCodeTWOSTEPREQUIRED)

	// Forgetting: one, then all; an unknown one is not found.
	recruiterDevice := recruiterSession.RememberedDevice
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/me/two-step/devices/"+recruiterDevice.Id, session.Token, nil).Status, "only your own")
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/me/two-step/devices/"+recruiterDevice.Id, recruiterSession.Token, nil).Status)
	assert.Empty(t, myTwoStep(t, a, recruiterSession.Token).Devices)
	challengeOf(t, signIn(recruiterEmail, testPassword, recruiterDevice.Token), api.ErrorCodeTWOSTEPREQUIRED)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/me/two-step/devices", recruiterSession.Token, nil).Status)

	// "Never" forgets every browser at the company and refuses remembering.
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/agency/two-step/remember", session.Token, map[string]any{"maxDays": 0}).Status)
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM remembered_device WHERE tenant_id = $1`, tenant.ID).Scan(&n))
	assert.Zero(t, n)
	res = signIn(ownerEmail, testPassword)
	challenge = challengeOf(t, res, api.ErrorCodeTWOSTEPREQUIRED)
	assert.EqualValues(t, 0, rememberMaxDaysOf(t, res))
	res = a.request(http.MethodPost, "/v1/auth/two-step", "", map[string]any{"challenge": challenge, "code": nextCode(t, secret, 1), "rememberDays": 30})
	assert.Equal(t, http.StatusBadRequest, res.Status, "refused before the code is checked: %s", res.Body)
}

// A browser stops counting once the person's sessions are ended (a password
// change), and when two-step sign-in is turned off and on again.
func TestRememberedDeviceEndsWithSessions(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	setPassword(t, owner.ID, testPassword)
	email := emailOf(api.RoleOwner, tenant.ID)
	secret, recovery := twoStepOn(t, a, owner.Token)
	remember := func(password, code string) (api.Session, string) {
		t.Helper()
		challenge := challengeOf(t, a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": email, "password": password}), api.ErrorCodeTWOSTEPREQUIRED)
		res := a.request(http.MethodPost, "/v1/auth/two-step", "", map[string]any{"challenge": challenge, "code": code, "rememberDays": 90})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var s api.Session
		res.JSON(&s)
		require.NotNil(t, s.RememberedDevice)
		return s, s.RememberedDevice.Token
	}

	session, token := remember(testPassword, nextCode(t, secret, 1))
	newPassword := "a-new-password-123"
	res := a.request(http.MethodPut, "/v1/me/password", session.Token, map[string]any{"currentPassword": testPassword, "newPassword": newPassword})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&session)
	time.Sleep(1100 * time.Millisecond) // sessions end at the next whole second
	challengeOf(t, a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": email, "password": newPassword, "rememberedDevices": []string{token}}), api.ErrorCodeTWOSTEPREQUIRED)
	assert.Empty(t, myTwoStep(t, a, session.Token).Devices, "not listed once it stopped counting")

	// Remembered again after the change, it counts; turning two-step sign-in off forgets it.
	session, token = remember(newPassword, recovery[0]) // the app's next code was used above
	res = a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": email, "password": newPassword, "rememberedDevices": []string{token}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Equal(t, http.StatusOK, a.request(http.MethodPost, "/v1/me/two-step/disable", session.Token, map[string]any{"password": newPassword}).Status)
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM remembered_device WHERE user_id = $1`, owner.ID).Scan(&n))
	assert.Zero(t, n)
	twoStepOn(t, a, session.Token)
	challengeOf(t, a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": email, "password": newPassword, "rememberedDevices": []string{token}}), api.ErrorCodeTWOSTEPREQUIRED)
}
