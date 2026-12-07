package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/auditlog"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) securityItems(token string) []api.Notification {
	a.t.Helper()
	var out []api.Notification
	for _, it := range a.notifications(token).Items {
		if it.Kind == api.NotificationKindSecurity {
			out = append(out, it)
		}
	}
	return out
}

// failedSignIns is the company's recorded failed sign-ins: action -> where from.
func failedSignIns(t *testing.T, tenantID string) map[string][]string {
	t.Helper()
	rows, err := testutil.Current.Admin.Query(context.Background(), `SELECT action, actor_id, changes->>'from' FROM audit_log
		WHERE tenant_id = $1 AND action IN ('user.sign_in_failed', 'user.two_step_failed') ORDER BY created_at, id`, tenantID)
	require.NoError(t, err)
	defer rows.Close()
	out := map[string][]string{}
	for rows.Next() {
		var action, actor, from string
		require.NoError(t, rows.Scan(&action, &actor, &from))
		assert.Equal(t, "system", actor, "nobody was signed in")
		out[action] = append(out[action], from)
	}
	require.NoError(t, rows.Err())
	return out
}

// failedSignInsOnceRecorded is failedSignIns once n wrong passwords are
// recorded (after the answer: see TestAWrongPasswordIsAnsweredBeforeItIsRecorded),
// or as they are after a few seconds.
func failedSignInsOnceRecorded(t *testing.T, tenantID string, n int) map[string][]string {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for {
		out := failedSignIns(t, tenantID)
		if len(out["user.sign_in_failed"]) >= n || time.Now().After(deadline) {
			return out
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// Someone guessing a person's password, or their two-step code, is recorded
// in the company's audit log with the address it came from, and once it keeps
// happening the people who may read the audit log are told (the bell and the
// morning email). So are a new API key and a big export.
func TestOwnersAreToldWhenSomeoneKeepsFailingToSignIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_CLIENT_IP_HEADER": "X-Real-IP"})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter]
	setPassword(t, recruiter.ID, testPassword)
	setPassword(t, admin.ID, testPassword)
	email := emailOf(api.RoleRecruiter, tenant.ID)
	guess := func(email, password string) int {
		t.Helper()
		return a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": email, "password": password}, "X-Real-IP", "203.0.113.7").Status
	}

	for range 4 {
		require.Equal(t, http.StatusUnauthorized, guess(email, "not-the-password"))
	}
	assert.Equal(t, http.StatusUnauthorized, guess("nobody."+tenant.ID+"@test.local", "not-the-password"))
	assert.Equal(t, map[string][]string{"user.sign_in_failed": {"203.0.113.7", "203.0.113.7", "203.0.113.7", "203.0.113.7"}},
		failedSignInsOnceRecorded(t, tenant.ID, 4), "an email nobody has is not recorded")
	assert.Empty(t, a.securityItems(owner.Token), "a few are people mistyping")

	// The admin has two-step sign-in: the right password and a wrong code counts too.
	twoStepOn(t, a, admin.Token)
	challenge := challengeOf(t, a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": emailOf(api.RoleAdmin, tenant.ID), "password": testPassword},
		"X-Real-IP", "198.51.100.4"), api.ErrorCodeTWOSTEPREQUIRED)
	res := a.request(http.MethodPost, "/v1/auth/two-step", "", map[string]any{"challenge": challenge, "code": "000000"}, "X-Real-IP", "198.51.100.4")
	require.Equal(t, http.StatusUnauthorized, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"198.51.100.4"}, failedSignIns(t, tenant.ID)["user.two_step_failed"])

	require.Equal(t, http.StatusUnauthorized, guess(email, "still-not-it"))
	require.Len(t, failedSignInsOnceRecorded(t, tenant.ID, 5)["user.sign_in_failed"], 5)
	items := a.securityItems(owner.Token)
	require.Len(t, items, 1)
	assert.True(t, strings.HasPrefix(items[0].Title, "5 failed sign-ins as "), items[0].Title)
	assert.Equal(t, "A wrong password or two-step code, the last from 203.0.113.7", items[0].Detail)
	assert.Contains(t, items[0].Href, "#/settings/audit-log?what=sign-ins")
	assert.Len(t, a.securityItems(admin.Token), 1, "admins may read the audit log too")
	assert.Empty(t, a.securityItems(recruiter.Token), "a recruiter may not")

	res, _ = a.signIn(map[string]any{"email": email, "password": testPassword})
	assert.Equal(t, http.StatusOK, res.Status, "the person themselves can still sign in from elsewhere: %s", res.Body)
	assert.Len(t, failedSignIns(t, tenant.ID)["user.sign_in_failed"], 5, "a right password is not a failure")

	res = a.request(http.MethodPost, "/v1/api-keys", owner.Token, map[string]any{"name": "Payroll sync", "role": "recruiter"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var titles []string
	for _, it := range a.securityItems(admin.Token) {
		titles = append(titles, it.Title)
	}
	assert.Contains(t, titles, "New API key")

	t.Run("muted", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/notifications/settings", admin.Token, map[string]any{"morningEmail": false, "mutedKinds": []string{"security"}})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.Empty(t, a.securityItems(admin.Token))
		assert.NotEmpty(t, a.securityItems(owner.Token), "only for who turned them off")
	})
}

// Anyone can fail to sign in, with no account at all: a flood of failures,
// more than are read at once, hides none of the other security notices.
func TestAFloodOfFailedSignInsHidesNoOtherSecurityNotice(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	res := a.request(http.MethodPost, "/v1/api-keys", owner.Token, map[string]any{"name": "Payroll sync", "role": "recruiter"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes)
		SELECT $1, 'system', 'user.sign_in_failed', 'user', $2, '{"from": "203.0.113.7"}'::jsonb FROM generate_series(1, $3::int)`,
		tenant.ID, recruiter.ID, auditlog.RecentLimit+100)
	require.NoError(t, err)

	var titles []string
	for _, it := range a.securityItems(owner.Token) {
		titles = append(titles, it.Title)
	}
	assert.Contains(t, titles, "New API key", "made before the flood")
	assert.Len(t, titles, 2, "the key, and the failures: %v", titles)
}

// A wrong password is answered without waiting for it to be recorded: how
// long the answer takes must not tell an email with an account (recorded)
// from one nobody has (nothing to record).
func TestAWrongPasswordIsAnsweredBeforeItIsRecorded(t *testing.T) {
	// Not parallel: it holds back every audit entry for a moment.
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	setPassword(t, tenant.Users[api.RoleRecruiter].ID, testPassword)
	ctx := context.Background()
	hold, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	_, err = hold.Exec(ctx, `LOCK TABLE audit_log IN SHARE MODE`) // no entry can be written
	require.NoError(t, err)

	answered := make(chan int, 1)
	go func() {
		answered <- a.request(http.MethodPost, "/v1/auth/sign-in", "", map[string]any{"email": emailOf(api.RoleRecruiter, tenant.ID), "password": "not-the-password"}).Status
	}()
	select {
	case status := <-answered:
		assert.Equal(t, http.StatusUnauthorized, status)
	case <-time.After(5 * time.Second):
		t.Error("the answer waited for the failed sign-in to be recorded")
	}
	require.NoError(t, hold.Rollback(ctx))
	assert.Len(t, failedSignInsOnceRecorded(t, tenant.ID, 1)["user.sign_in_failed"], 1, "recorded once it could be")
}
