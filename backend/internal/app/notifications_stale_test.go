package app_test

import (
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The morning email's monthly line about stale records: only on the first
// morning of a month, counting only what the user may read (contacts with
// contacts:read, companies with companies:read), and a kind they can turn off.
func TestTheMonthlyStaleLineCountsOnlyWhatTheUserMayRead(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer, api.RoleSourcer)
	recruiter := tenant.Users[api.RoleRecruiter]
	mail := func(role api.Role) []string {
		var out []string
		for _, m := range mailServer.To(string(role) + "." + tenant.ID + "@test.local") {
			out = append(out, m.Data)
		}
		return out
	}
	// Viewers here may read companies but not contacts; sourcers neither.
	access := func(role api.Role, drop ...api.Permission) {
		t.Helper()
		defaults := authz.PermissionsForRole(role)
		require.True(t, slices.Contains(defaults, api.PermissionNotificationsRead), "%s gets notifications", role)
		_, err := testutil.Current.Admin.Exec(t.Context(), `INSERT INTO role_setting (tenant_id, role, permissions, known_permissions, candidate_scope, job_candidates, updated_by)
			VALUES ($1, $2, $3, $4, 'all', true, 'synthetic-owner')`, tenant.ID, string(role), without(defaults, drop...), defaults)
		require.NoError(t, err)
	}
	access(api.RoleViewer, api.PermissionContactsRead)
	access(api.RoleSourcer, api.PermissionContactsRead, api.PermissionCompaniesRead)

	maju := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Teknologi"})
	aisyah := a.createContact(recruiter.Token, map[string]any{"companyId": maju.Id, "firstName": "Aisyah"})
	age(t, "contact", aisyah.Id)
	age(t, "company", maju.Id)

	kl := kualaLumpur(t)
	clock := func(day time.Time) { a.modules.Notifications.UseClock(func() time.Time { return day }) }
	// Mornings ahead of the real clock: each email books the next for the
	// morning after the fake one, and the worker runs every job already due by
	// the real clock, so a fake morning in the past never lets the queue rest.
	ahead := time.Now().In(kl).AddDate(1, 0, 0)
	firstOf := func(months int) time.Time {
		return time.Date(ahead.Year(), ahead.Month()+time.Month(months), 1, 8, 0, 0, 0, kl)
	}
	settings := func(user testutil.User, muted ...string) {
		t.Helper()
		res := a.request(http.MethodPut, "/v1/notifications/settings", user.Token, map[string]any{"morningEmail": true, "mutedKinds": append([]string{}, muted...)})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}

	// Not the first of the month: no line, so nothing to say to anyone.
	clock(firstOf(1).AddDate(0, 0, 1))
	for _, role := range []api.Role{api.RoleRecruiter, api.RoleViewer, api.RoleSourcer} {
		settings(tenant.Users[role])
	}
	digestDueNow(t, a, tenant.ID)
	assert.Empty(t, mail(api.RoleRecruiter), "only on the first morning of a month")

	clock(firstOf(2))
	digestDueNow(t, a, tenant.ID)
	got := mail(api.RoleRecruiter)
	require.Len(t, got, 1)
	assert.Contains(t, got[0], "2 records not touched for a year")
	assert.Contains(t, got[0], "- 1 contact\r\n")
	assert.Contains(t, got[0], "- 1 company\r\n")
	got = mail(api.RoleViewer)
	require.Len(t, got, 1, "the companies they may read")
	assert.Contains(t, got[0], "1 record not touched for a year")
	assert.Contains(t, got[0], "- 1 company\r\n")
	assert.NotContains(t, got[0], "contact", "not the contacts they may not read")
	assert.Empty(t, mail(api.RoleSourcer), "may read neither: nothing to say")

	// Turned off (with clients' answers, which the database once refused).
	settings(recruiter, "client_answer", "stale_records")
	clock(firstOf(3))
	digestDueNow(t, a, tenant.ID)
	assert.Len(t, mail(api.RoleRecruiter), 1, "no line, so no second email")
	assert.Len(t, mail(api.RoleViewer), 2, "still on for the viewer")
}
