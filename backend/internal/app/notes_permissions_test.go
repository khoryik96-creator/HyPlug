package app_test

import (
	"context"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// refusedFor asserts res is a 403 that names the permission to ask for.
func refusedFor(t *testing.T, res *response, perm api.Permission, msg string) {
	t.Helper()
	require.Equal(t, http.StatusForbidden, res.Status, "%s: %s", msg, res.Body)
	e := res.Error()
	require.NotNil(t, e.Error.Details, msg)
	assert.Equal(t, string(perm), (*e.Error.Details)["permission"], msg)
}

// Editing and deleting anyone's notes are two permissions (the owner: "allow
// them to edit but not delete"): Edit notes (notes.any:update) and Delete
// notes (notes.any:delete). A recruiter edits their own screening call with
// the defaults; someone else's only with Edit notes, and deletes it only with
// Delete notes. Roles & access lists both, by name.
func TestEditNotesAndDeleteNotesAreApart(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(recruiter, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	own := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "screening", "body": "RFL: wants regional scope\nLF: payroll lead"})
	theirs := a.mustNote(admin, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call", "body": "Next steps: Call back on Monday"})

	// The defaults: their own, as before; not someone else's, saying which permission it needs.
	edited := a.mustEdit(recruiter, own, map[string]any{"body": "RFL: wants regional scope\nLF: payroll lead, wants a team"})
	assert.Equal(t, "RFL: wants regional scope\nLF: payroll lead, wants a team", edited.Body)
	res := a.editNote(recruiter, theirs.Id, map[string]any{"version": theirs.Version, "body": "Mine now"})
	refusedFor(t, res, api.PermissionNotesAnyUpdate, "someone else's note without Edit notes")
	assert.Contains(t, res.Error().Error.Message, "Settings › Roles & access (Edit notes)")
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+theirs.Id, recruiter, nil), api.PermissionNotesAnyDelete, "someone else's note without Delete notes")

	// Edit notes without Delete notes: they edit anyone's, and delete none of them.
	recPerms := append(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesAnyUpdate)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": recPerms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	theirs = a.mustEdit(recruiter, theirs, map[string]any{"body": "Next steps: Call back on Tuesday"})
	assert.Equal(t, "Next steps: Call back on Tuesday", theirs.Body, "Edit notes: anyone's")
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+theirs.Id, recruiter, nil), api.PermissionNotesAnyDelete, "edit, but not delete")

	// Delete notes too: they delete it.
	a.setRole(owner, "recruiter", map[string]any{"version": 1, "permissions": append(recPerms, api.PermissionNotesAnyDelete), "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+theirs.Id, recruiter, nil).Status, "Delete notes: anyone's")

	// An admin kept from deleting still edits anyone's.
	again := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "general", "body": "Prefers hybrid work"})
	a.setRole(owner, "admin", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleAdmin), api.PermissionNotesAnyDelete),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	a.mustEdit(admin, again, map[string]any{"body": "Prefers hybrid work, 3 days in"})
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+again.Id, admin, nil), api.PermissionNotesAnyDelete, "an admin without Delete notes")

	// Roles & access lists both, each with its plain name first; the combined one is gone.
	var settings api.AccessSettings
	res = a.request(http.MethodGet, "/v1/access", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&settings)
	named := map[api.Permission]string{}
	for _, p := range settings.Permissions {
		if p.Module == "notes" {
			named[p.Permission] = p.Description
		}
	}
	assert.True(t, strings.HasPrefix(named[api.PermissionNotesAnyUpdate], "Edit notes: anyone's"), named[api.PermissionNotesAnyUpdate])
	assert.True(t, strings.HasPrefix(named[api.PermissionNotesAnyDelete], "Delete notes: anyone's"), named[api.PermissionNotesAnyDelete])
	assert.NotContains(t, named, api.Permission("notes:manage"))
	assert.NotContains(t, authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesAnyUpdate, "recruiters edit only their own by default")
	assert.Subset(t, authz.PermissionsForRole(api.RoleAdmin), []api.Permission{api.PermissionNotesAnyUpdate, api.PermissionNotesAnyDelete})
}

// The split on roles saved before it: nobody loses access. A saved role or
// named role that had "Edit or delete anyone's notes" (notes:manage) gets
// Edit notes and Delete notes; one saved without it gets neither (and knows
// both, so they are not given as a newly added default); notes:manage goes.
func TestNotesManageSplitKeepsEveryonesAccess(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_notes_split"
	_, err := testutil.Current.Admin.Exec(ctx, "CREATE DATABASE "+name)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+name+" WITH (FORCE)")
	})
	u, err := url.Parse(testutil.Current.AdminURL)
	require.NoError(t, err)
	u.Path = "/" + name
	cfg, err := pgx.ParseConfig(u.String())
	require.NoError(t, err)
	sqlDB := stdlib.OpenDB(*cfg)
	defer func() { _ = sqlDB.Close() }()
	migrations, err := goose.NewProvider(goose.DialectPostgres, sqlDB, db.Migrations())
	require.NoError(t, err)
	version := migrationVersion(t, "notes_edit_and_delete_apart")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	var tenant string
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Northwind Trading Sdn Bhd') RETURNING id`).Scan(&tenant))
	known := `ARRAY['notes:create', 'notes:manage', 'notes:read', 'settings:read']`
	_, err = sqlDB.ExecContext(ctx, `INSERT INTO role_setting (tenant_id, role, permissions, known_permissions, updated_by) VALUES
		($1, 'recruiter', ARRAY['notes:create', 'notes:manage', 'notes:read'], `+known+`, 'usr_test'),
		($1, 'admin', ARRAY['notes:create', 'notes:read', 'settings:read'], `+known+`, 'usr_test')`, tenant)
	require.NoError(t, err)
	var senior, junior string
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO named_role (tenant_id, name, base_role, permissions, known_permissions, updated_by)
		VALUES ($1, 'Senior recruiter', 'recruiter', ARRAY['notes:manage', 'notes:create'], `+known+`, 'usr_test') RETURNING id`, tenant).Scan(&senior))
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO named_role (tenant_id, name, base_role, permissions, known_permissions, updated_by)
		VALUES ($1, 'Junior recruiter', 'recruiter', ARRAY['notes:create'], `+known+`, 'usr_test') RETURNING id`, tenant).Scan(&junior))

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	read := func(query string, args ...any) (perms, knew []string) {
		t.Helper()
		var p, k string
		require.NoError(t, sqlDB.QueryRowContext(ctx, query, args...).Scan(&p, &k))
		perms, knew = strings.Split(p, ","), strings.Split(k, ",")
		slices.Sort(perms)
		slices.Sort(knew)
		return perms, knew
	}
	both := []string{"notes.any:delete", "notes.any:update"}
	knowsNow := []string{"notes.any:delete", "notes.any:update", "notes:create", "notes:read", "settings:read"}

	perms, knew := read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM role_setting WHERE tenant_id = $1 AND role = 'recruiter'`, tenant)
	assert.Equal(t, []string{"notes.any:delete", "notes.any:update", "notes:create", "notes:read"}, perms, "a recruiter given notes:manage keeps editing and deleting anyone's")
	assert.Equal(t, knowsNow, knew)
	perms, knew = read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM role_setting WHERE tenant_id = $1 AND role = 'admin'`, tenant)
	assert.Equal(t, []string{"notes:create", "notes:read", "settings:read"}, perms, "an admin the owner kept from it is not given either")
	assert.Equal(t, knowsNow, knew, "so neither comes back as a new default")
	perms, knew = read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM named_role WHERE id = $1`, senior)
	assert.Equal(t, append(slices.Clone(both), "notes:create"), perms)
	assert.Equal(t, knowsNow, knew)
	perms, _ = read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM named_role WHERE id = $1`, junior)
	assert.Equal(t, []string{"notes:create"}, perms)

	// And back: either gives back the permission they were split from.
	_, err = migrations.DownTo(ctx, version-1)
	require.NoError(t, err)
	perms, knew = read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM role_setting WHERE tenant_id = $1 AND role = 'recruiter'`, tenant)
	assert.Equal(t, []string{"notes:create", "notes:manage", "notes:read"}, perms)
	assert.Equal(t, []string{"notes:create", "notes:manage", "notes:read", "settings:read"}, knew)
	perms, _ = read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM role_setting WHERE tenant_id = $1 AND role = 'admin'`, tenant)
	assert.Equal(t, []string{"notes:create", "notes:read", "settings:read"}, perms)
}
