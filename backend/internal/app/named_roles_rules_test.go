package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// namedRole adds a named role on base with permissions (nil: the base
// role's), as the owner.
func (a *testApp) namedRole(owner, name, base string, permissions []api.Permission) api.NamedRole {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/access/named-roles", owner, map[string]any{"name": name, "baseRole": base})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var r api.NamedRole
	res.JSON(&r)
	if permissions == nil {
		return r
	}
	res = a.request(http.MethodPut, "/v1/access/named-roles/"+r.Id, owner, map[string]any{"name": name, "version": r.Version,
		"permissions": permissions, "candidateScope": "all", "jobCandidates": true})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&r)
	return r
}

func withoutPerms(perms []api.Permission, drop ...api.Permission) []api.Permission {
	return slices.DeleteFunc(slices.Clone(perms), func(p api.Permission) bool { return slices.Contains(drop, p) })
}

// A named role given or taken away is a change of role: nobody clears their
// own (an admin limited by one would be a full admin again), nobody changes
// or clears the named role of someone above them, and anyone but an owner
// gives only a named role that may do no more than they may.
func TestANamedRoleIsARoleToTheTeamRules(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	patch := func(token, userID string, body map[string]any) *response {
		t.Helper()
		return a.request(http.MethodPatch, "/v1/team/"+userID, token, body)
	}
	refused := func(res *response, says string) {
		t.Helper()
		require.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
		assert.Equal(t, api.ErrorCodeTEAMCHANGENOTALLOWED, res.Error().Error.Code)
		assert.Contains(t, res.Error().Error.Message, says)
	}
	given := func(res *response) {
		t.Helper()
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	namedRoleOf := func(userID string) string {
		t.Helper()
		var id *string
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT named_role_id FROM app_user WHERE id = $1`, userID).Scan(&id))
		if id == nil {
			return ""
		}
		return *id
	}

	// An admin without salaries does not give them back to themselves.
	limited := a.namedRole(owner.Token, "Admin without salaries", "admin",
		withoutPerms(authz.PermissionsForRole(api.RoleAdmin), api.PermissionCandidatesCompensationRead, api.PermissionPlacementsFeesRead))
	given(patch(owner.Token, admin.ID, map[string]any{"namedRoleId": limited.Id}))
	refused(patch(admin.Token, admin.ID, map[string]any{"namedRoleId": nil}), "your own role")
	refused(patch(admin.Token, admin.ID, map[string]any{"role": "admin"}), "your own role")
	assert.Equal(t, limited.Id, namedRoleOf(admin.ID))
	assert.NotContains(t, a.me(admin.Token).Permissions, api.PermissionCandidatesCompensationRead)

	// A team lead (a recruiter let to manage the team) leaves an admin's named role alone.
	lead := a.namedRole(owner.Token, "Team lead", "recruiter", append(
		withoutPerms(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionPlacementsFeesRead), api.PermissionIdentityTeamManage))
	given(patch(owner.Token, recruiter.ID, map[string]any{"namedRoleId": lead.Id}))
	other := a.namedRole(owner.Token, "Another admin", "admin", nil)
	refused(patch(recruiter.Token, admin.ID, map[string]any{"namedRoleId": nil}), "Only an admin or owner")
	refused(patch(recruiter.Token, admin.ID, map[string]any{"namedRoleId": other.Id}), "Only an admin or owner")
	refused(patch(recruiter.Token, admin.ID, map[string]any{"role": "admin"}), "Only an admin or owner")
	assert.Equal(t, limited.Id, namedRoleOf(admin.ID), "the admin keeps it")

	// Nor gives a teammate more than the lead may do.
	senior := a.namedRole(owner.Token, "Senior sourcer", "sourcer", []api.Permission{api.PermissionCandidatesRead, api.PermissionCandidatesCompensationRead})
	refused(patch(recruiter.Token, sourcer.ID, map[string]any{"namedRoleId": senior.Id}), string(api.PermissionCandidatesCompensationRead))
	assert.Empty(t, namedRoleOf(sourcer.ID))
	junior := a.namedRole(owner.Token, "Junior sourcer", "sourcer", []api.Permission{api.PermissionCandidatesRead})
	given(patch(recruiter.Token, sourcer.ID, map[string]any{"namedRoleId": junior.Id}))
	assert.Equal(t, junior.Id, namedRoleOf(sourcer.ID), "within the lead's own access: yes")
	given(patch(owner.Token, sourcer.ID, map[string]any{"namedRoleId": senior.Id}))
	given(patch(recruiter.Token, sourcer.ID, map[string]any{"teamId": nil}))
	assert.Equal(t, senior.Id, namedRoleOf(sourcer.ID), "one an owner gave is kept while other things change")
}

// A role and a named role sent together must agree: the named role's base
// role is the person's role.
func TestARoleSentWithANamedRoleMustBeItsBaseRole(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].ID
	junior := a.namedRole(owner, "Junior recruiter", "recruiter", nil)

	res := a.request(http.MethodPatch, "/v1/team/"+recruiter, owner, map[string]any{"role": "viewer", "namedRoleId": junior.Id})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "base role")
	res = a.request(http.MethodPatch, "/v1/team/"+recruiter, owner, map[string]any{"role": "recruiter", "namedRoleId": junior.Id})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var m api.TeamMember
	res.JSON(&m)
	assert.Equal(t, junior.Id, m.NamedRoleId.MustGet())
}

// A named role counts everyone given it, deactivated people too: the same
// count in the list and after a change, and the one that keeps it from
// being removed (they are named, marked deactivated).
func TestANamedRoleCountsEveryoneGivenIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].ID, tenant.Users[api.RoleSourcer].ID
	junior := a.namedRole(owner, "Junior", "recruiter", nil)
	for _, id := range []string{recruiter, sourcer} {
		res := a.request(http.MethodPatch, "/v1/team/"+id, owner, map[string]any{"namedRoleId": junior.Id})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	res := a.request(http.MethodPatch, "/v1/team/"+sourcer, owner, map[string]any{"active": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	var list api.NamedRoleList
	a.request(http.MethodGet, "/v1/access/named-roles", owner, nil).JSON(&list)
	require.Len(t, list.Items, 1)
	assert.Equal(t, 2, list.Items[0].Members, "the deactivated person too")
	res = a.request(http.MethodPut, "/v1/access/named-roles/"+junior.Id, owner, map[string]any{"name": "Junior", "version": list.Items[0].Version,
		"permissions": list.Items[0].Permissions, "candidateScope": "all", "jobCandidates": true})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var changed api.NamedRole
	res.JSON(&changed)
	assert.Equal(t, 2, changed.Members, "the same count after a change")

	res = a.request(http.MethodPatch, "/v1/team/"+recruiter, owner, map[string]any{"role": "recruiter"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.request(http.MethodDelete, "/v1/access/named-roles/"+junior.Id, owner, nil)
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "(deactivated)", "says why someone the list shows is still given it")
}

// Only those who may choose what roles can do write role settings and
// named roles, in the database too, whatever the query.
func TestOnlyRoleManagersWriteRolesInTheDatabase(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	admin := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleAdmin].ID, "", "", api.RoleAdmin)
	owner := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleOwner].ID, "", "", api.RoleOwner)
	require.False(t, admin.Can(api.PermissionIdentityRolesManage))
	exec := func(p authz.Principal, sql string) (int64, error) {
		var n int64
		err := database.InTx(ctx, testutil.Current.App, p, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, sql)
			n = tag.RowsAffected()
			return err
		})
		return n, err
	}
	insertSetting := `INSERT INTO role_setting (tenant_id, role, permissions, known_permissions, updated_by)
		VALUES (app_current_tenant(), 'viewer', ARRAY['candidates.compensation:read'], ARRAY[]::text[], app_current_user())`
	insertNamed := `INSERT INTO named_role (tenant_id, name, base_role, permissions, known_permissions, updated_by)
		VALUES (app_current_tenant(), 'Sneaky', 'viewer', ARRAY['candidates.compensation:read'], ARRAY[]::text[], app_current_user())`

	_, err := exec(admin, insertSetting)
	require.Error(t, err, "an admin's insert is refused")
	assert.Contains(t, err.Error(), "row-level security")
	_, err = exec(admin, insertNamed)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "row-level security")

	n, err := exec(owner, insertSetting)
	require.NoError(t, err, "an owner's is not")
	assert.EqualValues(t, 1, n)
	n, err = exec(owner, insertNamed)
	require.NoError(t, err)
	assert.EqualValues(t, 1, n)
	for _, sql := range []string{
		`UPDATE role_setting SET permissions = ARRAY['identity.team:manage']`, `DELETE FROM role_setting`,
		`UPDATE named_role SET permissions = ARRAY['identity.team:manage']`, `DELETE FROM named_role`,
	} {
		n, err := exec(admin, sql)
		require.NoError(t, err, sql)
		assert.Zero(t, n, "an admin changes nothing: %s", sql)
	}
	n, err = exec(owner, `DELETE FROM named_role`)
	require.NoError(t, err)
	assert.EqualValues(t, 1, n)
}
