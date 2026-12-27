package app_test

import (
	"context"
	"net/http"
	"net/url"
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

func (a *testApp) saveTemplate(token string, body map[string]any) api.EmailTemplate {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/email-templates", token, body)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var tpl api.EmailTemplate
	res.JSON(&tpl)
	return tpl
}

func (a *testApp) templatesInOrder(token string) []api.EmailTemplate {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/email-templates", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.EmailTemplateList
	res.JSON(&list)
	return list.Items
}

// templateNames lists the templates token sees, the company's marked.
func (a *testApp) templateNames(token string) []string {
	a.t.Helper()
	var out []string
	for _, t := range a.templatesInOrder(token) {
		name := t.Name
		if t.Shared {
			name += " (company)"
		}
		out = append(out, name)
	}
	return out
}

// A person sees the company's templates and their own, never a colleague's,
// owners and admins included (1.269.0).
func TestEmailTemplatesAreOnesOwnOrTheCompanys(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	starters := a.templateNames(recruiter)
	require.Len(t, starters, 4)
	for _, n := range starters {
		assert.Contains(t, n, "(company)", "the starters are everyone's")
	}

	text := map[string]any{"name": "Check in", "subject": "Hello", "body": "Hi {{candidate.firstName}}"}
	own := a.saveTemplate(recruiter, text)
	assert.False(t, own.Shared, "saved while writing an email: one's own")
	assert.Contains(t, a.templateNames(recruiter), "Check in")
	for who, token := range map[string]string{"owner": owner, "admin": admin, "sourcer": sourcer} {
		assert.Equal(t, starters, a.templateNames(token), who)
		path := "/v1/email-templates/" + own.Id
		change := map[string]any{"version": own.Version, "name": "Taken", "subject": "x", "body": "x", "shared": true}
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodPut, path, token, change).Status, who)
		assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, path, token, nil).Status, who)
	}
	arif := a.createCandidate(recruiter, map[string]any{"firstName": "Arif", "lastName": "Rahman", "email": "arif@example.test"})
	draft := map[string]any{"templateId": own.Id, "candidateId": arif.Id, "timeZone": "Asia/Kuala_Lumpur"}
	assert.Equal(t, http.StatusOK, a.request(http.MethodPost, "/v1/email-drafts", recruiter, draft).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPost, "/v1/email-drafts", owner, draft).Status, "nor filled by its id")

	// Two people, one name; the same person, not twice; nothing said about a colleague's.
	a.saveTemplate(sourcer, text)
	assert.Equal(t, []string{"name"}, fieldNames(t, a.request(http.MethodPost, "/v1/email-templates", recruiter, text).Error()))

	// The company's are added, changed and deleted by those who may, and seen by all.
	forAll := map[string]any{"name": "Check in", "subject": "From us all", "body": "Hi", "shared": true}
	refusedFor(t, a.request(http.MethodPost, "/v1/email-templates", recruiter, forAll), api.PermissionEmailsTemplatesManage, "add")
	company := a.saveTemplate(admin, forAll)
	assert.True(t, company.Shared)
	var both []string
	for _, tpl := range a.templatesInOrder(recruiter) {
		if tpl.Name == "Check in" {
			both = append(both, tpl.Subject)
		}
	}
	assert.Equal(t, []string{"Hello", "From us all"}, both, "one's own first, then the company's")
	path := "/v1/email-templates/" + company.Id
	refusedFor(t, a.request(http.MethodPut, path, recruiter, map[string]any{"version": 1, "name": "x", "subject": "x", "body": "x", "shared": false}), api.PermissionEmailsTemplatesManage, "change, and not take")
	refusedFor(t, a.request(http.MethodDelete, path, recruiter, nil), api.PermissionEmailsTemplatesManage, "delete")

	t.Run("one's own is changed, and stays one's own", func(t *testing.T) {
		change := map[string]any{"version": own.Version, "name": "Check in again", "subject": "Hello again", "body": "Hi"}
		res := a.request(http.MethodPut, "/v1/email-templates/"+own.Id, recruiter, change)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var changed api.EmailTemplate
		res.JSON(&changed)
		assert.False(t, changed.Shared)
		change["version"], change["shared"] = changed.Version, true
		refusedFor(t, a.request(http.MethodPut, "/v1/email-templates/"+own.Id, recruiter, change), api.PermissionEmailsTemplatesManage, "make it everyone's")
		assert.NotContains(t, a.templateNames(sourcer), "Check in again (company)")
	})

	t.Run("those who may, make one everyone's and back their own", func(t *testing.T) {
		tpl := a.saveTemplate(owner, map[string]any{"name": "Offer note", "subject": "x", "body": "x"})
		assert.NotContains(t, a.templateNames(admin), "Offer note", "an owner's own too is theirs alone")
		put := func(shared bool) {
			res := a.request(http.MethodPut, "/v1/email-templates/"+tpl.Id, owner, map[string]any{"version": tpl.Version, "name": "Offer note", "subject": "x", "body": "x", "shared": shared})
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
			res.JSON(&tpl)
			assert.Equal(t, shared, tpl.Shared)
		}
		put(true)
		assert.Contains(t, a.templateNames(sourcer), "Offer note (company)")
		put(false)
		assert.NotContains(t, a.templateNames(sourcer), "Offer note (company)")
		assert.Contains(t, a.templateNames(owner), "Offer note")
	})

	t.Run("a role that may not add templates changes neither kind", func(t *testing.T) {
		a.setRole(owner, "recruiter", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": true,
			"permissions": append(without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsTemplatesCreate), api.PermissionEmailsTemplatesManage)}, http.StatusOK)
		refusedFor(t, a.request(http.MethodDelete, "/v1/email-templates/"+own.Id, recruiter, nil), api.PermissionEmailsTemplatesCreate, "their own")
		res := a.request(http.MethodPut, path, recruiter, map[string]any{"version": 1, "name": "Check in", "subject": "Changed", "body": "Hi"})
		assert.Equal(t, http.StatusOK, res.Status, "the company's, with emails.templates:manage: %s", res.Body)
	})
}

// The starters are added once for a company: those an admin deleted do not
// come back when someone who sees no template (their colleagues' own are
// hidden) opens the list (1.270.1).
func TestDeletedStarterTemplatesStayDeleted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	admin, recruiter, newcomer := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	require.Len(t, a.templatesInOrder(admin), 4)
	a.saveTemplate(recruiter, map[string]any{"name": "Check in", "subject": "Hello", "body": "Hi"})
	for _, tpl := range a.templatesInOrder(admin) {
		require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/email-templates/"+tpl.Id, admin, nil).Status)
	}
	assert.Empty(t, a.templateNames(newcomer))
	assert.Empty(t, a.templateNames(admin))
	assert.Equal(t, []string{"Check in"}, a.templateNames(recruiter))
}

// Templates saved while all were the company's: a recruiter's become theirs;
// the starters, an admin's, one an admin has changed and one whose maker has
// left stay the company's. Nothing is deleted, and updating again after going
// back works when two people use one name.
func TestEmailTemplatesSavedBeforeGoToWhoSavedThem(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_email_own"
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
	version := migrationVersion(t, "email_templates_own")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	var tenant string
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Northwind Trading Sdn Bhd') RETURNING id`).Scan(&tenant))
	users := map[string]string{}
	for who, role := range map[string]string{"admin": "admin", "recruiter": "recruiter", "sourcer": "sourcer", "left": "recruiter"} {
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO app_user (tenant_id, email, name, role, active) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			tenant, who+"@northwind.test", who, role, who != "left").Scan(&id))
		users[who] = id
	}
	add := func(tpl, by string, audited bool, changedBy string) {
		t.Helper()
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO email_template (tenant_id, name, subject, body, created_by) VALUES ($1, $2, 'x', 'x', $3) RETURNING id`, tenant, tpl, users[by]).Scan(&id))
		log := func(action, who string) {
			_, err := sqlDB.ExecContext(ctx, `INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id) VALUES ($1, $2, $3, 'email_template', $4)`, tenant, users[who], action, id)
			require.NoError(t, err)
		}
		if audited {
			log("email_template.created", by)
		}
		if changedBy != "" {
			log("email_template.updated", changedBy)
		}
	}
	add("Starter", "recruiter", false, "")
	add("By the admin", "admin", true, "")
	add("Mine", "recruiter", true, "")
	add("Mine, changed", "sourcer", true, "sourcer")
	add("The admin changed it", "recruiter", true, "admin")
	add("Of someone who left", "left", true, "")

	// What a person sees as the app reads it: held by row-level security.
	sees := func(who string) []string {
		t.Helper()
		tx, err := sqlDB.BeginTx(ctx, nil)
		require.NoError(t, err)
		defer func() { _ = tx.Rollback() }()
		_, err = tx.ExecContext(ctx, `SET LOCAL ROLE hiringplug_app`)
		require.NoError(t, err)
		_, err = tx.ExecContext(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)`, tenant, users[who])
		require.NoError(t, err)
		rows, err := tx.QueryContext(ctx, `SELECT name FROM email_template ORDER BY name`)
		require.NoError(t, err)
		defer func() { _ = rows.Close() }()
		var out []string
		for rows.Next() {
			var n string
			require.NoError(t, rows.Scan(&n))
			out = append(out, n)
		}
		require.NoError(t, rows.Err())
		return out
	}
	company := []string{"By the admin", "Of someone who left", "Starter", "The admin changed it"}
	require.Len(t, sees("admin"), 6, "all, before")
	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	assert.ElementsMatch(t, company, sees("admin"))
	assert.ElementsMatch(t, append([]string{"Mine"}, company...), sees("recruiter"))
	assert.ElementsMatch(t, append([]string{"Mine, changed"}, company...), sees("sourcer"))

	_, err = sqlDB.ExecContext(ctx, `INSERT INTO email_template (tenant_id, name, subject, body, created_by, owned_by) VALUES ($1, 'mine', 'x', 'x', $2, $2)`, tenant, users["sourcer"])
	require.NoError(t, err, "two people, one name")
	_, err = migrations.DownTo(ctx, version-1)
	require.NoError(t, err)
	assert.Len(t, sees("admin"), 7, "the company's again, none deleted")
	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	assert.ElementsMatch(t, company, sees("admin"))
	assert.ElementsMatch(t, append([]string{"Mine, changed", "mine"}, company...), sees("sourcer"))
}
