package app_test

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestWhatsAppMessages(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token

	// The starters are there the first time; salary and interview fields cannot be used.
	var list api.WhatsAppTemplateList
	res := a.request(http.MethodGet, "/v1/whatsapp-templates", recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	require.Len(t, list.Items, 3)
	assert.Contains(t, list.Placeholders, "job.title")
	assert.NotContains(t, list.Placeholders, "candidate.expectedSalary")
	bad := a.request(http.MethodPost, "/v1/whatsapp-templates", recruiter, map[string]any{"name": "Pay", "body": "You asked for {{candidate.expectedSalary}}"})
	assert.Equal(t, http.StatusBadRequest, bad.Status, "%s", bad.Body)

	res = a.request(http.MethodPost, "/v1/whatsapp-templates", recruiter, map[string]any{"name": "Shortlisted", "body": "Hi {{candidate.firstName}}, you are shortlisted for {{job.title}} at {{company.name}}. {{sender.name}}"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var tpl api.WhatsAppTemplate
	res.JSON(&tpl)
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/whatsapp-templates", recruiter, map[string]any{"name": "shortlisted", "body": "x"}).Status, "names are unique among one's own")
	res = a.request(http.MethodPut, "/v1/whatsapp-templates/"+tpl.Id, recruiter, map[string]any{"version": tpl.Version, "name": "Shortlisted", "body": tpl.Body + " Thanks!"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	stale := a.request(http.MethodPut, "/v1/whatsapp-templates/"+tpl.Id, recruiter, map[string]any{"version": tpl.Version, "name": "Shortlisted", "body": "x"})
	require.Equal(t, http.StatusConflict, stale.Status, "stale version")
	assert.NotContains(t, stale.Error().Error.Message, "someone else", "nobody else can change it")

	// For a candidate on a job: filled, and their number without a country code as a chat number.
	company := a.createCompany(recruiter, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter, map[string]any{"title": "Finance Manager", "companyId": company.Id})
	siti := a.createCandidate(recruiter, map[string]any{"firstName": "Siti", "lastName": "Aminah", "phone": "012-345 6789"})
	app := a.addToJob(recruiter, job.Id, siti.Id)
	res = a.request(http.MethodPost, "/v1/whatsapp-drafts", recruiter, map[string]any{"templateId": tpl.Id, "candidateId": siti.Id, "applicationId": app.Id, "timeZone": "Asia/Kuala_Lumpur"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var d api.WhatsAppDraft
	res.JSON(&d)
	assert.Contains(t, d.Text, "Hi Siti, you are shortlisted for Finance Manager at Contoh Berhad.")
	assert.Empty(t, d.Missing)
	require.Len(t, d.Numbers, 1)
	assert.Equal(t, "60123456789", *d.Numbers[0].ChatNumber)

	// Blank, for a contact: their mobile and office phone (one not a valid number).
	hr := a.createContact(recruiter, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman", "mobile": "+65 9123 4567", "phone": "12"})
	res = a.request(http.MethodPost, "/v1/whatsapp-drafts", recruiter, map[string]any{"contactId": hr.Id, "timeZone": "Asia/Kuala_Lumpur"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&d)
	assert.Empty(t, d.Text)
	require.Len(t, d.Numbers, 2)
	assert.Equal(t, "Mobile", d.Numbers[0].Label)
	assert.Equal(t, "6591234567", *d.Numbers[0].ChatNumber)
	assert.Nil(t, d.Numbers[1].ChatNumber, "not a valid number")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/whatsapp-drafts", recruiter, map[string]any{"timeZone": "Asia/Kuala_Lumpur"}).Status, "a candidate or a contact")

	// The message sent is logged as a WhatsApp note.
	res = a.request(http.MethodPost, "/v1/notes", recruiter, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "whatsapp", "body": "WhatsApp to +60123456789:\n" + d.Text})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var note api.Note
	res.JSON(&note)
	assert.Equal(t, api.NoteKindWhatsapp, note.Kind)
}

func TestWhatsAppDraftListsThePersonsFields(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token

	// Settings shows the fields with their labels, salary aside.
	var list api.WhatsAppTemplateList
	a.request(http.MethodGet, "/v1/whatsapp-templates", recruiter, nil).JSON(&list)
	require.Len(t, list.Fields, len(list.Placeholders))
	assert.Equal(t, api.WhatsAppField{Key: "candidate.firstName", Label: "First name"}, list.Fields[0])
	assert.Contains(t, list.Fields, api.WhatsAppField{Key: "sender.name", Label: "Your name"})
	for _, f := range list.Fields {
		assert.NotContains(t, f.Key, "alary", "no salary field")
	}

	// A candidate with salary saved, on two jobs: the chosen application's job and company.
	contoh := a.createCompany(recruiter, map[string]any{"name": "Contoh Berhad"})
	other := a.createCompany(recruiter, map[string]any{"name": "Lain Sdn Bhd"})
	finance := a.createJob(recruiter, map[string]any{"title": "Finance Manager", "companyId": contoh.Id})
	audit := a.createJob(recruiter, map[string]any{"title": "Audit Lead", "companyId": other.Id})
	siti := a.createCandidate(recruiter, map[string]any{"firstName": "Siti", "lastName": "Aminah", "phone": "012-345 6789"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/candidates/"+siti.Id+"/compensation", recruiter, map[string]any{
		"expectedVersion": 0, "currentSalary": map[string]any{"amount": "8500", "currency": "MYR", "period": "month"},
		"expectedSalary": map[string]any{"min": "10000", "max": "12000", "currency": "MYR", "period": "month"},
	}).Status)
	a.addToJob(recruiter, finance.Id, siti.Id)
	onAudit := a.addToJob(recruiter, audit.Id, siti.Id)

	draft := func(body map[string]any) map[string]api.WhatsAppFieldValue {
		res := a.request(http.MethodPost, "/v1/whatsapp-drafts", recruiter, body)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		require.NotContains(t, string(res.Body), "8,500")
		require.NotContains(t, string(res.Body), "10,000")
		var d api.WhatsAppDraft
		res.JSON(&d)
		require.NotEmpty(t, d.Fields)
		out := map[string]api.WhatsAppFieldValue{}
		for _, f := range d.Fields {
			assert.NotContains(t, f.Key, "alary", "no salary field")
			out[f.Key] = f
		}
		assert.Equal(t, "candidate.firstName", d.Fields[0].Key, "in the order fields are offered")
		return out
	}
	fields := draft(map[string]any{"candidateId": siti.Id, "applicationId": onAudit.Id, "timeZone": "Asia/Kuala_Lumpur"})
	assert.Equal(t, api.WhatsAppFieldValue{Key: "candidate.firstName", Label: "First name", Value: "Siti"}, fields["candidate.firstName"])
	assert.Equal(t, "Siti Aminah", fields["candidate.fullName"].Value)
	assert.Equal(t, api.WhatsAppFieldValue{Key: "job.title", Label: "Job title", Value: "Audit Lead"}, fields["job.title"])
	assert.Equal(t, "Lain Sdn Bhd", fields["company.name"].Value)
	assert.NotEmpty(t, fields["sender.name"].Value)
	assert.Empty(t, fields["client.name"].Value, "unknown values are empty")

	// Without an application there is no job.
	fields = draft(map[string]any{"candidateId": siti.Id, "timeZone": "Asia/Kuala_Lumpur"})
	assert.Empty(t, fields["job.title"].Value)
	assert.Equal(t, "Job title", fields["job.title"].Label)

	// A contact's draft has the contact's values.
	hr := a.createContact(recruiter, map[string]any{"companyId": contoh.Id, "firstName": "Aisyah", "lastName": "Rahman", "mobile": "+65 9123 4567"})
	fields = draft(map[string]any{"contactId": hr.Id, "timeZone": "Asia/Kuala_Lumpur"})
	assert.Equal(t, "Aisyah", fields["candidate.firstName"].Value)
	assert.Equal(t, "Aisyah Rahman", fields["candidate.fullName"].Value)
	assert.Equal(t, "Contoh Berhad", fields["company.name"].Value)
	assert.Empty(t, fields["job.title"].Value)
}

// myWhatsAppTemplates lists a person's WhatsApp templates by name.
func (a *testApp) myWhatsAppTemplates(token string) map[string]api.WhatsAppTemplate {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/whatsapp-templates", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.WhatsAppTemplateList
	res.JSON(&list)
	out := map[string]api.WhatsAppTemplate{}
	for _, tpl := range list.Items {
		out[tpl.Name] = tpl
	}
	require.Len(a.t, out, len(list.Items), "each once")
	return out
}

// saveWhatsAppTemplate saves one as the person of token.
func (a *testApp) saveWhatsAppTemplate(token, name, body string) api.WhatsAppTemplate {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/whatsapp-templates", token, map[string]any{"name": name, "body": body})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var out api.WhatsAppTemplate
	res.JSON(&out)
	return out
}

// A WhatsApp template belongs to the person who saved it (the owner:
// "can i only see templates i saved"): nobody else lists it, fills a message
// from it, changes it or deletes it, whatever their role.
func TestWhatsAppTemplatesAreEachPersonsOwn(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token

	// Each gets starters of their own, and saves under the same name as the other.
	starters := a.myWhatsAppTemplates(recruiter)
	require.Len(t, starters, 3)
	theirs := a.myWhatsAppTemplates(owner)
	require.Len(t, theirs, 3)
	for name, tpl := range starters {
		require.Contains(t, theirs, name)
		assert.NotEqual(t, tpl.Id, theirs[name].Id, "%s: a starter each", name)
	}
	recruiters := a.saveWhatsAppTemplate(recruiter, "Offer follow up", "Hi {{candidate.firstName}}, any news on the offer?")
	owners := a.saveWhatsAppTemplate(owner, "Offer follow up", "Hello {{candidate.fullName}}, have you decided?")
	res := a.request(http.MethodPost, "/v1/whatsapp-templates", recruiter, map[string]any{"name": "offer  FOLLOW up", "body": "x"})
	require.Equal(t, http.StatusBadRequest, res.Status, "one's own name is taken: %s", res.Body)
	assert.Contains(t, string(res.Body), "you already have a WhatsApp template with this name")
	assert.Equal(t, recruiters, a.myWhatsAppTemplates(recruiter)["Offer follow up"])
	assert.Equal(t, owners, a.myWhatsAppTemplates(owner)["Offer follow up"])
	assert.Len(t, a.myWhatsAppTemplates(recruiter), 4)
	assert.Len(t, a.myWhatsAppTemplates(owner), 4)
	assert.NotContains(t, a.myWhatsAppTemplates(admin), "Offer follow up", "nor does an admin see anyone's")

	// Someone else's id is not found, wherever it is used, and stays as it was.
	dana := a.createCandidate(recruiter, map[string]any{"firstName": "Dana", "lastName": "Lim", "phone": "012-345 6789"})
	draft := func(token, templateID string) *response {
		return a.request(http.MethodPost, "/v1/whatsapp-drafts", token, map[string]any{"templateId": templateID, "candidateId": dana.Id, "timeZone": "Asia/Kuala_Lumpur"})
	}
	for _, other := range []struct {
		who, token string
		tpl        api.WhatsAppTemplate
	}{{"the owner", owner, recruiters}, {"an admin", admin, recruiters}, {"a recruiter", recruiter, owners}} {
		path := "/v1/whatsapp-templates/" + other.tpl.Id
		for did, res := range map[string]*response{
			"fills a message from": draft(other.token, other.tpl.Id),
			"changes":              a.request(http.MethodPut, path, other.token, map[string]any{"version": other.tpl.Version, "name": "Mine now", "body": "x"}),
			"deletes":              a.request(http.MethodDelete, path, other.token, nil),
		} {
			assert.Equal(t, http.StatusNotFound, res.Status, "%s %s someone else's: %s", other.who, did, res.Body)
			// Whole words of it: the answer's request id is letters by chance, and once held "ffer".
			for _, words := range []string{"offer follow up", "news on the offer", "have you decided"} {
				assert.NotContains(t, strings.ToLower(string(res.Body)), words, "nothing about it is said")
			}
		}
	}
	assert.Equal(t, recruiters, a.myWhatsAppTemplates(recruiter)["Offer follow up"], "as it was")
	assert.Equal(t, owners, a.myWhatsAppTemplates(owner)["Offer follow up"], "as it was")

	// The database itself hides it, whatever the query; the owner may do everything else.
	as := func(role api.Role, sql string, args ...any) (int64, error) {
		var n int64
		err := database.InTx(ctx, testutil.Current.App, authz.NewPrincipal(tenant.ID, tenant.Users[role].ID, "", "", role), func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, sql, args...)
			n = tag.RowsAffected()
			return err
		})
		return n, err
	}
	for _, sql := range []string{`SELECT id FROM whatsapp_template WHERE id = $1`, `UPDATE whatsapp_template SET body = 'x' WHERE id = $1`, `DELETE FROM whatsapp_template WHERE id = $1`} {
		n, err := as(api.RoleOwner, sql, recruiters.Id)
		require.NoError(t, err)
		assert.Zero(t, n, sql)
	}
	n, err := as(api.RoleRecruiter, `SELECT id FROM whatsapp_template WHERE id = $1`, recruiters.Id)
	require.NoError(t, err)
	assert.Equal(t, int64(1), n, "who saved it sees it")
	for _, sql := range []string{
		`INSERT INTO whatsapp_template (tenant_id, name, body, created_by) VALUES (app_current_tenant(), 'Planted', 'x', $1)`,
		`UPDATE whatsapp_template SET created_by = $1 WHERE name = 'Offer follow up'`,
	} {
		_, err = as(api.RoleOwner, sql, tenant.Users[api.RoleRecruiter].ID)
		require.ErrorContains(t, err, "row-level security", "nobody gives someone else a template: %s", sql)
	}

	// A recruiter fills from, changes and deletes their own.
	res = draft(recruiter, recruiters.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var d api.WhatsAppDraft
	res.JSON(&d)
	assert.Equal(t, "Hi Dana, any news on the offer?", d.Text)
	res = a.request(http.MethodPut, "/v1/whatsapp-templates/"+recruiters.Id, recruiter, map[string]any{"version": recruiters.Version, "name": "Offer chase", "body": "Hi {{candidate.firstName}}?"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/whatsapp-templates/"+recruiters.Id, recruiter, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/whatsapp-templates/"+recruiters.Id, recruiter, nil).Status, "gone")
	assert.Len(t, a.myWhatsAppTemplates(recruiter), 3)
	assert.Equal(t, owners, a.myWhatsAppTemplates(owner)["Offer follow up"], "the owner's of the same name stays")

	// The audit log, which others read, says what was done and never a template's name or words.
	var entries, telling int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE changes::text ~* 'offer|news|chase')
		FROM audit_log WHERE tenant_id = $1 AND entity_type = 'whatsapp_template'`, tenant.ID).Scan(&entries, &telling))
	assert.Equal(t, 4, entries, "two saved, one changed, one deleted")
	assert.Zero(t, telling)
}

// The starters are per person: two requests at once for someone with no
// templates neither fail nor add them twice, and a role that may not add
// templates (emails.templates:create) sees and uses its starters, changing none.
func TestWhatsAppStartersArePerPerson(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	assert.Contains(t, authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsTemplatesCreate)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "candidateScope": "all", "jobCandidates": true,
		"permissions": append(without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionEmailsTemplatesCreate), api.PermissionEmailsTemplatesManage)}, http.StatusOK)

	const atOnce = 6
	answers := make([]*response, atOnce)
	var wg sync.WaitGroup
	for i := range answers {
		wg.Go(func() { answers[i] = a.request(http.MethodGet, "/v1/whatsapp-templates", recruiter, nil) })
	}
	wg.Wait()
	for _, res := range answers {
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var list api.WhatsAppTemplateList
		res.JSON(&list)
		assert.Len(t, list.Items, 3)
	}
	starters := a.myWhatsAppTemplates(recruiter)
	require.Len(t, starters, 3)

	arif := a.createCandidate(recruiter, map[string]any{"firstName": "Arif", "lastName": "Rahman", "phone": "012-345 6789"})
	for name, tpl := range starters {
		res := a.request(http.MethodPost, "/v1/whatsapp-drafts", recruiter, map[string]any{"templateId": tpl.Id, "candidateId": arif.Id, "timeZone": "Asia/Kuala_Lumpur"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var d api.WhatsAppDraft
		res.JSON(&d)
		assert.Contains(t, d.Text, "Arif", name)
		// Changing the company's email templates (emails.templates:manage) gives nothing here.
		path := "/v1/whatsapp-templates/" + tpl.Id
		refusedFor(t, a.request(http.MethodPut, path, recruiter, map[string]any{"version": tpl.Version, "name": name, "body": "x"}), api.PermissionEmailsTemplatesCreate, "change "+name)
		refusedFor(t, a.request(http.MethodDelete, path, recruiter, nil), api.PermissionEmailsTemplatesCreate, "delete "+name)
	}
	refusedFor(t, a.request(http.MethodPost, "/v1/whatsapp-templates", recruiter, map[string]any{"name": "Mine", "body": "x"}), api.PermissionEmailsTemplatesCreate, "add")
	assert.Equal(t, starters, a.myWhatsAppTemplates(recruiter), "as they were")
}

// Templates saved while they were the company's stay with who saved them:
// nothing is deleted, copied or changed. Down works when two people use the
// same name, and updating again after it does too.
func TestWhatsAppTemplatesSavedBeforeStayWithWhoSavedThem(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_whatsapp_own"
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
	version := migrationVersion(t, "whatsapp_templates_private")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	var tenant string
	require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Northwind Trading Sdn Bhd') RETURNING id`).Scan(&tenant))
	_, err = sqlDB.ExecContext(ctx, `INSERT INTO whatsapp_template (tenant_id, name, body, created_by) VALUES
		($1, 'Introduce a role', 'Hi', 'usr_owner'), ($1, 'Offer follow up', 'Hello', 'usr_owner'), ($1, 'Ask for a CV', 'Hey', 'usr_recruiter')`, tenant)
	require.NoError(t, err)
	kept := func() string {
		t.Helper()
		var rows string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `SELECT string_agg(w::text, E'\n' ORDER BY id) FROM whatsapp_template w`).Scan(&rows))
		return rows
	}
	before := kept()
	// What a person sees as the app reads it: held by row-level security.
	sees := func(user string) string {
		t.Helper()
		tx, err := sqlDB.BeginTx(ctx, nil)
		require.NoError(t, err)
		defer func() { _ = tx.Rollback() }()
		_, err = tx.ExecContext(ctx, `SET LOCAL ROLE hiringplug_app`)
		require.NoError(t, err)
		_, err = tx.ExecContext(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true)`, tenant, user)
		require.NoError(t, err)
		var names string
		require.NoError(t, tx.QueryRowContext(ctx, `SELECT coalesce(string_agg(name, ', ' ORDER BY name, created_by), '') FROM whatsapp_template`).Scan(&names))
		return names
	}
	const everyones = "Ask for a CV, Introduce a role, Offer follow up"
	assert.Equal(t, everyones, sees("usr_recruiter"), "the company's, before")

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	assert.Equal(t, before, kept(), "every template as it was")
	assert.Equal(t, "Introduce a role, Offer follow up", sees("usr_owner"))
	assert.Equal(t, "Ask for a CV", sees("usr_recruiter"))
	assert.Empty(t, sees("usr_new"))

	_, err = sqlDB.ExecContext(ctx, `INSERT INTO whatsapp_template (tenant_id, name, body, created_by) VALUES ($1, 'offer follow up', 'Hi', 'usr_recruiter')`, tenant)
	require.NoError(t, err, "two people, one name")
	both := kept()
	_, err = migrations.DownTo(ctx, version-1)
	require.NoError(t, err)
	assert.Equal(t, both, kept(), "none is deleted")
	assert.Len(t, strings.Split(sees("usr_new"), ", "), 4, "the company's again")
	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	assert.Equal(t, both, kept())
	assert.Equal(t, "Ask for a CV, offer follow up", sees("usr_recruiter"))
}
