package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authn"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// sessionToken is a sign-in token with the times given: signed in at
// signedIn (zero: a token from before auth_time), issued at issued, ending
// at expires.
func sessionToken(t *testing.T, u testutil.User, tenantID, method, id string, signedIn, issued, expires time.Time) string {
	t.Helper()
	token, err := testutil.Verifier().RenewSession(tenantID, u.ID, method, id, signedIn, issued, expires.Sub(issued))
	require.NoError(t, err)
	return token
}

func claimsOf(t *testing.T, token string) authn.Claims {
	t.Helper()
	c, err := testutil.Verifier().Verify(token)
	require.NoError(t, err)
	return c
}

func renewRefused(t *testing.T, res *response, reason string) {
	t.Helper()
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	e := res.Error().Error
	assert.Equal(t, api.ErrorCodeSESSIONNOTRENEWABLE, e.Code)
	require.NotNil(t, e.Details)
	assert.Equal(t, reason, (*e.Details)["reason"])
}

func TestASignInIsRenewedWhileWorking(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	owner := tenant.Users[api.RoleOwner]
	setPassword(t, owner.ID, testPassword)
	res, fresh := a.signIn(map[string]any{"email": emailOf(api.RoleOwner, tenant.ID), "password": testPassword})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	c := claimsOf(t, fresh)
	require.NotNil(t, c.AuthTime, "a sign-in says when it was signed in")
	assert.Equal(t, c.IssuedAt.Unix(), c.AuthTime.Unix())

	// A token with most of its life left is not renewed (a stolen one is not kept alive by asking).
	renewRefused(t, a.request(http.MethodPost, "/v1/auth/renew", fresh, nil), "too_early")

	// In its last hour it is: the same session, the same sign-in time and way, 12 hours from now.
	now := time.Now().Truncate(time.Second)
	signedIn := now.Add(-11*time.Hour - 30*time.Minute)
	first := sessionToken(t, owner, tenant.ID, authn.MethodPassword, "sess-renewed-while-working", signedIn, signedIn, now.Add(30*time.Minute))
	res = a.request(http.MethodPost, "/v1/auth/renew", first, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var renewed api.Session
	res.JSON(&renewed)
	assert.WithinDuration(t, now.Add(12*time.Hour), renewed.ExpiresAt, 5*time.Second)
	rc := claimsOf(t, renewed.Token)
	assert.Equal(t, "sess-renewed-while-working", rc.ID)
	assert.Equal(t, authn.MethodPassword, rc.Method(), "amr kept")
	require.NotNil(t, rc.AuthTime)
	assert.Equal(t, signedIn.Unix(), rc.AuthTime.Unix(), "the sign-in time is carried unchanged")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", renewed.Token, nil).Status)
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", first, nil).Status, "the same session: other tabs keep working")
	var renewals int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'user.session_renewed' AND entity_id = $2 AND changes::text NOT LIKE '%ey%'`,
		tenant.ID, owner.ID).Scan(&renewals))
	assert.Equal(t, 1, renewals, "audited, without token data")

	// Signing out with the renewed token ends the session: every token of it.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/auth/sign-out", renewed.Token, nil).Status)
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/me", first, nil).Status, "the first token ends with it")
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodPost, "/v1/auth/renew", first, nil).Status, "never renewed after signing out")

	// An API key has no sign-in to renew.
	res = a.request(http.MethodPost, "/v1/api-keys", tenant.Users[api.RoleAdmin].Token, map[string]any{"name": "Sync", "role": "recruiter"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var key api.ApiKeyCreated
	res.JSON(&key)
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/auth/renew", key.Key, nil).Status)
}

// A session lasts at most a day from its sign-in, however often it is
// renewed: renewals stop there, and the person signs in again.
func TestARenewedSessionEndsADayAfterItsSignIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	now := time.Now().Truncate(time.Second)
	renew := func(token string) *response { return a.request(http.MethodPost, "/v1/auth/renew", token, nil) }

	// Signed in 23 hours ago: renewed only up to the day's end.
	signedIn := now.Add(-23 * time.Hour)
	res := renew(sessionToken(t, owner, tenant.ID, authn.MethodPassword, "sess-day-capped", signedIn, now.Add(-11*time.Hour-30*time.Minute), now.Add(30*time.Minute)))
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var renewed api.Session
	res.JSON(&renewed)
	assert.Equal(t, signedIn.Add(24*time.Hour).Unix(), renewed.ExpiresAt.Unix(), "never past a day from the sign-in")
	assert.Equal(t, signedIn.Add(24*time.Hour).Unix(), claimsOf(t, renewed.Token).ExpiresAt.Unix())

	// At the day's end it is not renewed again.
	renewRefused(t, renew(renewed.Token), "sign_in_again")
	signedIn = now.Add(-24*time.Hour - 10*time.Minute)
	renewRefused(t, renew(sessionToken(t, owner, tenant.ID, authn.MethodPassword, "sess-day-over", signedIn, now.Add(-11*time.Hour-30*time.Minute), now.Add(30*time.Minute))), "sign_in_again")

	// A token from before auth_time: its issue time stands in for the sign-in,
	// and the renewed token says so.
	issued := now.Add(-11*time.Hour - 40*time.Minute)
	res = renew(sessionToken(t, owner, tenant.ID, authn.MethodPassword, "sess-older", time.Time{}, issued, now.Add(20*time.Minute)))
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&renewed)
	c := claimsOf(t, renewed.Token)
	require.NotNil(t, c.AuthTime)
	assert.Equal(t, issued.Unix(), c.AuthTime.Unix())

	// Renewals are counted per session.
	token := sessionToken(t, owner, tenant.ID, authn.MethodPassword, "sess-many", now.Add(-11*time.Hour), now.Add(-11*time.Hour), now.Add(50*time.Minute))
	statuses := map[int]int{}
	for range 25 {
		statuses[renew(token).Status]++
	}
	assert.Equal(t, map[int]int{http.StatusOK: 20, http.StatusTooManyRequests: 5}, statuses)
}

// A renewal checks again, with the person's row held, what signing in
// checked: a password change under way ends the session instead, and a
// renewed token is never issued before their sessions were last ended.
func TestARenewalRespectsTheEndOfSessions(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleAdmin)
	recruiter, admin := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	now := time.Now().Truncate(time.Second)
	near := func(u testutil.User, id string, issued time.Time) string {
		return sessionToken(t, u, tenant.ID, authn.MethodPassword, id, issued, issued, now.Add(40*time.Minute))
	}
	renew := func(token string) func() *response {
		return func() *response { return a.request(http.MethodPost, "/v1/auth/renew", token, nil) }
	}

	// A password change (held open) as the renewal is made: not renewed.
	res := meanwhile(t, `UPDATE app_user SET tokens_valid_after = greatest(date_trunc('second', clock_timestamp()), tokens_valid_after) + interval '1 second'
		WHERE tenant_id = $1 AND id = $2`, []any{tenant.ID, recruiter.ID}, renew(near(recruiter, "sess-password-changed", now.Add(-11*time.Hour))), nil)
	assert.Equal(t, http.StatusUnauthorized, res.Status, "%s", res.Body)

	// Sessions ended a moment from now (a password change's next second), and
	// this token issued at that end: the renewed one is not issued before it.
	_, err := testutil.Current.Admin.Exec(context.Background(),
		`UPDATE app_user SET tokens_valid_after = date_trunc('second', clock_timestamp()) + interval '3 seconds' WHERE tenant_id = $1 AND id = $2`, tenant.ID, admin.ID)
	require.NoError(t, err)
	var ended time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT tokens_valid_after FROM app_user WHERE id = $1`, admin.ID).Scan(&ended))
	res = renew(sessionToken(t, admin, tenant.ID, authn.MethodPassword, "sess-at-the-end", now.Add(-time.Hour), ended, now.Add(40*time.Minute)))()
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var renewed api.Session
	res.JSON(&renewed)
	assert.False(t, claimsOf(t, renewed.Token).IssuedAt.Before(ended), "issued at the end of their sessions, not before")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/me", renewed.Token, nil).Status)

	// The company now requires Microsoft: a password session is not renewed.
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE tenant SET microsoft_sign_in = true, microsoft_tenant_id = $2, microsoft_required = true WHERE id = $1`, tenant.ID, newGUID())
	require.NoError(t, err)
	assert.Equal(t, http.StatusUnauthorized, renew(near(recruiter, "sess-microsoft-required", now))().Status)
}

// Signing out keeps the session's record until no token of it can still be
// valid: a renewal racing the sign-out issues one at most a day from the
// sign-in.
func TestSigningOutOutlivesEveryRenewal(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	setPassword(t, owner.ID, testPassword)
	res, token := a.signIn(map[string]any{"email": emailOf(api.RoleOwner, tenant.ID), "password": testPassword})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	c := claimsOf(t, token)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/auth/sign-out", token, nil).Status)
	var kept time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT expires_at FROM revoked_session WHERE id = $1`, c.ID).Scan(&kept))
	assert.False(t, kept.Before(c.AuthTime.Add(24*time.Hour)), "kept until a day after the sign-in")
}
