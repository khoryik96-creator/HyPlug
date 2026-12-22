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

// screeningNoteOf logs a screening call on c as token and returns its note.
func screeningNoteOf(t *testing.T, a *testApp, token string, c api.Candidate, notes string) api.Note {
	t.Helper()
	res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", token, map[string]any{"version": c.Version, "notes": notes})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for _, n := range a.notesFor(token, c.Id).Items {
		if n.Kind == api.NoteKindScreening {
			return n
		}
	}
	t.Fatal("no screening note")
	return api.Note{}
}

// Editing and deleting notes are apart (the owner: "allow them to edit but
// not delete"), each for your own notes and for anyone's: Edit notes
// (notes:update), Delete notes (notes:delete), Edit anyone's notes
// (notes.any:update) and Delete anyone's notes (notes.any:delete). A
// recruiter edits and deletes their own screening call with the defaults,
// even with no "See the company's dropdown options" (settings:read); a role
// without Edit notes is refused, naming it; with Edit notes and not Delete
// notes they edit and do not delete.
func TestEditNotesAndDeleteNotesAreApart(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	recruiterRole := func(version int, perms []api.Permission) {
		t.Helper()
		a.setRole(owner, "recruiter", map[string]any{"version": version, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	}
	defaults := authz.PermissionsForRole(api.RoleRecruiter)
	assert.Subset(t, defaults, []api.Permission{api.PermissionNotesUpdate, api.PermissionNotesDelete}, "recruiters edit and delete their own by default")
	assert.NotContains(t, defaults, api.PermissionNotesAnyUpdate, "and nobody else's")
	assert.NotContains(t, defaults, api.PermissionNotesAnyDelete)
	assert.Subset(t, authz.PermissionsForRole(api.RoleAdmin), []api.Permission{api.PermissionNotesUpdate, api.PermissionNotesDelete, api.PermissionNotesAnyUpdate, api.PermissionNotesAnyDelete})

	dana := a.createCandidate(recruiter, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	theirs := a.mustNote(admin, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "update_call", "body": "Next steps: Call back on Monday"})

	// The owner's recruiters, with no settings:read: their own screening call edits as for the owner.
	recruiterRole(0, without(defaults, api.PermissionSettingsRead))
	own := screeningNoteOf(t, a, recruiter, dana, "RFL: wants regional scope\nLF: payroll lead")
	edited := a.mustEdit(recruiter, own, map[string]any{"body": "RFL: wants regional scope\nLF: payroll lead, wants a team"})
	assert.Equal(t, "RFL: wants regional scope\nLF: payroll lead, wants a team", edited.Body)
	res := a.editNote(recruiter, theirs.Id, map[string]any{"version": theirs.Version, "body": "Mine now"})
	refusedFor(t, res, api.PermissionNotesAnyUpdate, "someone else's note without Edit anyone's notes")
	assert.Contains(t, res.Error().Error.Message, "Settings › Roles & access (Edit anyone's notes)")
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+theirs.Id, recruiter, nil), api.PermissionNotesAnyDelete, "someone else's note without Delete anyone's notes")

	// Without Edit notes: not even their own, saying which permission it needs; deleting is apart.
	recruiterRole(1, without(defaults, api.PermissionNotesUpdate))
	refusedFor(t, a.editNote(recruiter, own.Id, map[string]any{"version": edited.Version, "body": "RFL: changed"}), api.PermissionNotesUpdate, "no Edit notes")
	refusedFor(t, a.setAttendees(recruiter, own.Id, []string{}), api.PermissionNotesUpdate, "who joined is an edit too")
	gone := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "general", "body": "Prefers hybrid work"})
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+gone.Id, recruiter, nil).Status, "Delete notes: their own")

	// Edit notes without Delete notes: they edit their own, and delete none.
	recruiterRole(2, without(defaults, api.PermissionNotesDelete))
	edited = a.mustEdit(recruiter, edited, map[string]any{"body": "RFL: wants regional scope\nLF: payroll lead, wants a team of 4"})
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+own.Id, recruiter, nil), api.PermissionNotesDelete, "edit, but not delete")

	// Edit anyone's notes: someone else's too; still deleting none.
	recruiterRole(3, append(without(defaults, api.PermissionNotesDelete), api.PermissionNotesAnyUpdate))
	theirs = a.mustEdit(recruiter, theirs, map[string]any{"body": "Next steps: Call back on Tuesday"})
	assert.Equal(t, "Next steps: Call back on Tuesday", theirs.Body, "Edit anyone's notes")
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+theirs.Id, recruiter, nil), api.PermissionNotesDelete, "anyone's, but not delete")

	// Delete notes and Delete anyone's notes: they delete it.
	recruiterRole(4, append(slices.Clone(defaults), api.PermissionNotesAnyUpdate, api.PermissionNotesAnyDelete))
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+theirs.Id, recruiter, nil).Status, "Delete anyone's notes")

	// An admin kept from deleting anyone's still edits anyone's.
	again := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "general", "body": "Prefers hybrid work"})
	a.setRole(owner, "admin", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleAdmin), api.PermissionNotesAnyDelete),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	a.mustEdit(admin, again, map[string]any{"body": "Prefers hybrid work, 3 days in"})
	refusedFor(t, a.request(http.MethodDelete, "/v1/notes/"+again.Id, admin, nil), api.PermissionNotesAnyDelete, "an admin without Delete anyone's notes")

	// Roles & access lists each, its plain name first; the combined ones are gone.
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
	for perm, name := range map[api.Permission]string{
		api.PermissionNotesRead: "Read notes: ", api.PermissionNotesCreate: "Write notes: ", api.PermissionNotesUpdate: "Edit notes: ",
		api.PermissionNotesDelete: "Delete notes: ", api.PermissionNotesAnyUpdate: "Edit anyone's notes: ", api.PermissionNotesAnyDelete: "Delete anyone's notes: ",
		api.PermissionNotesSensitiveRead: "Read sensitive notes: ", api.PermissionNotesActivityRead: "See activity: ",
	} {
		assert.True(t, strings.HasPrefix(named[perm], name), "%s: %q", perm, named[perm])
	}
	assert.Len(t, named, 8)
	assert.NotContains(t, named[api.PermissionNotesCreate], "edit", "writing is not editing any more")
}

// The split on roles saved before it: nobody gains or loses access. A saved
// role or named role with Write notes (notes:create) gets Edit notes and
// Delete notes, its own notes' editing and deleting; one with "Edit or delete
// anyone's notes" (notes:manage) gets both for anyone's. One saved without
// them gets none (and knows them, so they are not given as newly added
// defaults); notes:manage goes. Down gives back what they were split from.
func TestNotesSplitKeepsEveryonesAccess(t *testing.T) {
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
		($1, 'admin', ARRAY['notes:create', 'notes:read', 'settings:read'], `+known+`, 'usr_test'),
		($1, 'viewer', ARRAY['notes:read'], `+known+`, 'usr_test'),
		($1, 'sourcer', ARRAY['notes:read'], ARRAY['notes:read'], 'usr_test')`, tenant)
	require.NoError(t, err)
	var senior, junior string
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO named_role (tenant_id, name, base_role, permissions, known_permissions, updated_by)
		VALUES ($1, 'Senior recruiter', 'recruiter', ARRAY['notes:manage', 'notes:create'], `+known+`, 'usr_test') RETURNING id`, tenant).Scan(&senior))
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO named_role (tenant_id, name, base_role, permissions, known_permissions, updated_by)
		VALUES ($1, 'Junior recruiter', 'recruiter', ARRAY['notes:read'], `+known+`, 'usr_test') RETURNING id`, tenant).Scan(&junior))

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
	role := func(r string) (perms, knew []string) {
		t.Helper()
		return read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM role_setting WHERE tenant_id = $1 AND role = $2`, tenant, r)
	}
	named := func(id string) (perms, knew []string) {
		t.Helper()
		return read(`SELECT array_to_string(permissions, ','), array_to_string(known_permissions, ',') FROM named_role WHERE id = $1`, id)
	}
	knowsNow := []string{"notes.any:delete", "notes.any:update", "notes:create", "notes:delete", "notes:read", "notes:update", "settings:read"}
	all := []string{"notes.any:delete", "notes.any:update", "notes:create", "notes:delete", "notes:read", "notes:update"}

	perms, knew := role("recruiter")
	assert.Equal(t, all, perms, "a recruiter given notes:manage keeps editing and deleting their own and anyone's")
	assert.Equal(t, knowsNow, knew)
	perms, knew = role("admin")
	assert.Equal(t, []string{"notes:create", "notes:delete", "notes:read", "notes:update", "settings:read"}, perms, "an admin the owner kept from anyone's: their own only")
	assert.Equal(t, knowsNow, knew, "so anyone's does not come back as a new default")
	perms, knew = role("viewer")
	assert.Equal(t, []string{"notes:read"}, perms, "a role that wrote no notes edits and deletes none")
	assert.Equal(t, knowsNow, knew)
	perms, knew = role("sourcer")
	assert.Equal(t, []string{"notes:read"}, perms, "saved before notes could be written: their defaults still give all of it")
	assert.Equal(t, []string{"notes:read"}, knew)
	perms, knew = named(senior)
	assert.Equal(t, []string{"notes.any:delete", "notes.any:update", "notes:create", "notes:delete", "notes:update"}, perms)
	assert.Equal(t, knowsNow, knew)
	perms, _ = named(junior)
	assert.Equal(t, []string{"notes:read"}, perms)

	// And back: Write notes edits and deletes your own again, and either of anyone's gives back notes:manage.
	_, err = migrations.DownTo(ctx, version-1)
	require.NoError(t, err)
	perms, knew = role("recruiter")
	assert.Equal(t, []string{"notes:create", "notes:manage", "notes:read"}, perms)
	assert.Equal(t, []string{"notes:create", "notes:manage", "notes:read", "settings:read"}, knew)
	perms, knew = role("admin")
	assert.Equal(t, []string{"notes:create", "notes:read", "settings:read"}, perms)
	assert.Equal(t, []string{"notes:create", "notes:manage", "notes:read", "settings:read"}, knew)
	perms, _ = named(senior)
	assert.Equal(t, []string{"notes:create", "notes:manage"}, perms)
}
