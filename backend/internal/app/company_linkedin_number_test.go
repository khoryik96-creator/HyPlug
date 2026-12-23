package app_test

import (
	"context"
	"net/http"
	"net/url"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

const northwindPage = "https://www.linkedin.com/company/northwind-trading/"

func numberPath(companyID string) string { return "/v1/companies/" + companyID + "/linkedin-number" }

// keptNumber is LinkedIn's number kept for the company's page now (nil: none).
func (a *testApp) keptNumber(token, companyID string) *api.CompanyLinkedinNumber {
	a.t.Helper()
	res := a.request(http.MethodGet, numberPath(companyID), token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.CompanyLinkedinNumberOrNone
	res.JSON(&out)
	if out.Kept.IsNull() {
		return nil
	}
	n := out.Kept.MustGet()
	return &n
}

func (a *testApp) keepNumber(token, companyID, page, number, name string) *response {
	a.t.Helper()
	body := map[string]any{"companyUrl": page, "linkedinCompanyId": number}
	if name != "" {
		body["linkedinCompanyName"] = name
	}
	return a.request(http.MethodPut, numberPath(companyID), token, body)
}

func (a *testApp) setCompanyPage(token string, c api.Company, page any) api.Company {
	a.t.Helper()
	res := a.request(http.MethodPatch, "/v1/companies/"+c.Id, token, map[string]any{"version": c.Version, "linkedinUrl": page})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&c)
	return c
}

func numbersChanged(page api.AuditLogPage) []any {
	out := []any{}
	for _, e := range page.Items {
		if e.Action == "company.linkedin_number_kept" {
			out = append(out, e.Changes["linkedinCompanyId"])
		}
	}
	return out
}

// Read once from the company's LinkedIn page, the number is kept for the
// whole agency: a colleague gets it, however the page was saved. It belongs
// to that page: another page saved, or none, and it is not used; the page put
// back, and it is right again.
func TestLinkedInsNumberIsKeptForTheAgencyAndOnlyWithItsPage(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	token, colleague := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	// Saved untidily, as people paste it.
	co := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": "my.linkedin.com/company/Northwind-Trading/about/?trk=x"})
	assert.Nil(t, a.keptNumber(token, co.Id), "none read yet")

	res := a.keepNumber(token, co.Id, "https://www.linkedin.com/company/Northwind-Trading/", "1234567", "Northwind Trading")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	n := a.keptNumber(colleague, co.Id)
	require.NotNil(t, n, "a colleague uses it")
	assert.Equal(t, "1234567", n.LinkedinCompanyId)
	assert.Equal(t, northwindPage, n.CompanyUrl)
	assert.Equal(t, "Northwind Trading", n.LinkedinCompanyName.MustGet())
	assert.False(t, n.Due)

	a.request(http.MethodGet, "/v1/companies/"+co.Id, token, nil).JSON(&co)
	co = a.setCompanyPage(token, co, "linkedin.com/company/northwind-group")
	assert.Nil(t, a.keptNumber(token, co.Id), "another page now: its number is not known")
	assert.Equal(t, []string{"companyUrl"}, fieldNames(t, a.keepNumber(token, co.Id, northwindPage, "1234567", "").Error()),
		"read from the page it had, by a screen opened before the change")
	co = a.setCompanyPage(token, co, nil)
	assert.Nil(t, a.keptNumber(token, co.Id), "no page now")
	assert.Equal(t, []string{"companyUrl"}, fieldNames(t, a.keepNumber(token, co.Id, northwindPage, "1234567", "").Error()))
	a.setCompanyPage(token, co, "https://www.linkedin.com/company/northwind-trading")
	require.NotNil(t, a.keptNumber(token, co.Id), "its page put back: its number is right again")

	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, numberPath("comp_01jbz6w0m0k8q9x2r3s4t5v6w7"), token, nil).Status)
}

// What is refused: another company's page, an address that is no company
// page, a number of the wrong form, or not the one in the page's own address.
func TestOnlyTheNumberOfTheCompanysOwnPageIsKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	co := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": northwindPage})
	for page, field := range map[string]string{
		"https://www.linkedin.com/company/bluewater-logistics/": "companyUrl",
		"https://www.linkedin.com/in/dana-lim":                  "companyUrl",
		"https://example.com/company/northwind-trading/":        "companyUrl",
	} {
		assert.Equal(t, []string{field}, fieldNames(t, a.keepNumber(token, co.Id, page, "1234567", "").Error()), page)
	}
	for _, number := range []string{"", "12a", "-5", "1234567890123456789012345"} {
		assert.Equal(t, http.StatusBadRequest, a.keepNumber(token, co.Id, northwindPage, number, "").Status, number)
	}
	assert.Nil(t, a.keptNumber(token, co.Id))
	numeric := a.createCompany(token, map[string]any{"name": "Bluewater Logistics", "linkedinUrl": "https://www.linkedin.com/company/7654321/"})
	assert.Equal(t, []string{"linkedinCompanyId"}, fieldNames(t, a.keepNumber(token, numeric.Id, "https://www.linkedin.com/company/7654321/", "1234567", "").Error()))
	assert.Equal(t, http.StatusOK, a.keepNumber(token, numeric.Id, "https://www.linkedin.com/company/7654321/", "7654321", "").Status)
}

// Another number read from the same page (LinkedIn merged two pages, say)
// replaces the one kept, and the audit log says so; the same number again
// adds nothing to it, and keeps the name noted before. After 180 days the
// number is due to be read again, and is still given.
func TestTheNewestReadOfThePageWinsAndIsAudited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	token, admin := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token
	co := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": northwindPage})
	for _, read := range [][2]string{{"1234567", "Northwind Trading"}, {"1234567", ""}} {
		require.Equal(t, http.StatusOK, a.keepNumber(token, co.Id, northwindPage, read[0], read[1]).Status)
	}
	assert.Equal(t, "Northwind Trading", a.keptNumber(token, co.Id).LinkedinCompanyName.MustGet())
	assert.Equal(t, []any{map[string]any{"from": nil, "to": "1234567"}}, numbersChanged(a.auditLog(admin, "")))

	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE company_linkedin_number SET read_at = now() - interval '181 days' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	old := a.keptNumber(token, co.Id)
	require.NotNil(t, old)
	assert.True(t, old.Due)
	assert.Equal(t, "1234567", old.LinkedinCompanyId)

	require.Equal(t, http.StatusOK, a.keepNumber(token, co.Id, northwindPage, "9999999", "").Status)
	now := a.keptNumber(token, co.Id)
	assert.Equal(t, "9999999", now.LinkedinCompanyId)
	assert.False(t, now.Due, "read just now")
	assert.True(t, now.LinkedinCompanyName.IsNull(), "the name was the other number's")
	page := a.auditLog(admin, "")
	assert.Equal(t, []any{map[string]any{"from": "1234567", "to": "9999999"}, map[string]any{"from": nil, "to": "1234567"}}, numbersChanged(page))
	assert.Equal(t, northwindPage, auditEntryOf(t, page, "company.linkedin_number_kept", co.Id).Changes["page"])
}

// Two people read a page for the first time at the same moment: one number is kept, noted once.
func TestTheFirstNumberKeptByTwoAtOnceIsNotedOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	co := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": northwindPage})
	var wg sync.WaitGroup
	status := make([]int, 4)
	for i := range status {
		wg.Go(func() { status[i] = a.keepNumber(token, co.Id, northwindPage, "1234567", "Northwind Trading").Status })
	}
	wg.Wait()
	assert.Equal(t, []int{200, 200, 200, 200}, status)
	assert.Len(t, numbersChanged(a.auditLog(tenant.Users[api.RoleAdmin].Token, "")), 1)
}

// A merge keeps the right number: the company kept has its own page's, or
// the duplicate's when it takes over the duplicate's page.
func TestAMergedCompanyHasTheNumberOfThePageItKeeps(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	merge := func(keep, dup api.Company) {
		res := a.request(http.MethodPost, "/v1/companies/"+keep.Id+"/merge", token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	const groupPage = "https://www.linkedin.com/company/northwind-group/"
	keep := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": northwindPage})
	dup := a.createCompany(token, map[string]any{"name": "Northwind Group", "linkedinUrl": groupPage})
	require.Equal(t, http.StatusOK, a.keepNumber(token, dup.Id, groupPage, "222", "").Status)
	merge(keep, dup)
	assert.Nil(t, a.keptNumber(token, keep.Id), "the duplicate's number is another page's")

	require.Equal(t, http.StatusOK, a.keepNumber(token, keep.Id, northwindPage, "111", "").Status)
	bare := a.createCompany(token, map[string]any{"name": "Northwind Trading"})
	a.request(http.MethodGet, "/v1/companies/"+keep.Id, token, nil).JSON(&keep)
	merge(bare, keep)
	require.NotNil(t, a.keptNumber(token, bare.Id), "it took over the duplicate's page")
	assert.Equal(t, "111", a.keptNumber(token, bare.Id).LinkedinCompanyId)
}

// Whoever may start from the number may read and keep it (Find HR, the
// contacts' checks, Job leads), nobody else; another agency has its own.
func TestWhoMayUseLinkedInsNumberOfACompany(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	token, sourcer, viewer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleViewer].Token
	co := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": northwindPage})
	version := 0
	allow := func(permissions ...string) {
		version = a.setRole(tenant.Users[api.RoleOwner].Token, "sourcer",
			map[string]any{"version": version, "permissions": permissions, "candidateScope": "all", "jobCandidates": true}, http.StatusOK).Version
	}
	for _, one := range []string{"contacts:create", "contacts:update", "leads:manage"} {
		allow(one)
		assert.Equal(t, http.StatusOK, a.request(http.MethodGet, numberPath(co.Id), sourcer, nil).Status, one)
		assert.Equal(t, http.StatusOK, a.keepNumber(sourcer, co.Id, northwindPage, "1234567", "").Status, one)
	}
	allow("companies:read", "companies:update", "contacts:read", "leads:read")
	for _, who := range []string{sourcer, viewer} {
		assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, numberPath(co.Id), who, nil).Status)
		assert.Equal(t, http.StatusForbidden, a.keepNumber(who, co.Id, northwindPage, "9", "").Status)
	}

	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, numberPath(co.Id), other, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.keepNumber(other, co.Id, northwindPage, "9", "").Status)
	theirs := a.createCompany(other, map[string]any{"name": "Northwind Trading Sdn Bhd", "linkedinUrl": northwindPage})
	assert.Nil(t, a.keptNumber(other, theirs.Id), "read by another agency: not shared")
	require.Equal(t, http.StatusOK, a.keepNumber(other, theirs.Id, northwindPage, "7", "").Status)
	assert.Equal(t, "1234567", a.keptNumber(token, co.Id).LinkedinCompanyId)
}

// The contacts' checks say which company they are for, so its number can be asked for.
func TestLinkedinChecksSayTheirCompany(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	co := a.createCompany(token, map[string]any{"name": "Bluewater Logistics", "linkedinUrl": "https://www.linkedin.com/company/bluewater-logistics/"})
	dana := a.createContact(token, map[string]any{"companyId": co.Id, "firstName": "Dana", "lastName": "Lim", "linkedinUrl": "https://www.linkedin.com/in/dana-lim"})
	assert.Equal(t, co.Id, a.startLinkedinChecks(token, map[string]any{"contactId": dana.Id}).CompanyId)
	assert.Equal(t, co.Id, a.startLinkedinChecks(token, map[string]any{"companyId": co.Id}).CompanyId)

	// A page whose address holds a letter LinkedIn encodes: starting its check failed as "Something went wrong on our side".
	accent := a.createCompany(token, map[string]any{"name": "Société Contoh", "linkedinUrl": "https://www.linkedin.com/company/soci%C3%A9t%C3%A9-contoh/"})
	mei := a.createContact(token, map[string]any{"companyId": accent.Id, "firstName": "Mei", "lastName": "Tan", "linkedinUrl": "https://www.linkedin.com/in/mei-tan"})
	assert.Equal(t, accent.Id, a.startLinkedinChecks(token, map[string]any{"contactId": mei.Id}).CompanyId)
}

// The company_linkedin_number migration on what was read before it.
func TestNumbersReadBeforeAreKept(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_number"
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
	version := migrationVersion(t, "company_linkedin_number")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	exec := func(query string, args ...any) {
		t.Helper()
		_, err := sqlDB.ExecContext(ctx, query, args...)
		require.NoError(t, err)
	}
	made := func(query string, args ...any) (id string) {
		t.Helper()
		require.NoError(t, sqlDB.QueryRowContext(ctx, query, args...).Scan(&id))
		return id
	}
	const newTenant, page = `INSERT INTO tenant (name) VALUES ($1) RETURNING id`, "https://www.linkedin.com/company/"
	agency, other := made(newTenant, "Agency"), made(newTenant, "Another")
	company := func(tenant, name, linkedin, editedAgo string) string {
		return made(`INSERT INTO company (tenant_id, name, type, linkedin_url, created_by, updated_at) VALUES ($1, $2, 'client', $3, 'usr_x', now() - $4::interval) RETURNING id`,
			tenant, name, linkedin, editedAgo)
	}
	scan := func(tenant, companyID, url, number, shown, ago string) {
		exec(`INSERT INTO hr_scan (tenant_id, company_id, linkedin_company_id, linkedin_company_name, linkedin_company_url, keywords, pages, started_by, started_at)
			VALUES ($1, $2, $3, $4, NULLIF($5, ''), '{HR}', 1, 'usr_x', now() - $6::interval)`, tenant, companyID, number, shown, url, ago)
	}
	checked := func(tenant, companyID, url, number, ago string) {
		contact := made(`INSERT INTO contact (tenant_id, company_id, first_name, created_by) VALUES ($1, $2, 'Dana', 'usr_x') RETURNING id`, tenant, companyID)
		exec(`INSERT INTO contact_linkedin_check (tenant_id, contact_id, company_id, profile_url, company_url, linkedin_company_id, status, requested_by, checked_at)
			VALUES ($1, $2, $3, 'https://www.linkedin.com/in/dana-lim', $4, $5, 'observed', 'usr_x', now() - $6::interval)`, tenant, contact, companyID, url, number, ago)
	}
	follows := func(companyID, number, ago string) {
		exec(`INSERT INTO lead_follow (tenant_id, user_id, company_id, linkedin_company_id, created_at) VALUES ($1, 'usr_x', $2, $3, now() - $4::interval)`,
			agency, companyID, number, ago)
	}

	agree := company(agency, "Northwind Trading", "https://my.linkedin.com/company/Northwind-Trading/about", "1 day")
	scan(agency, agree, page+"northwind-trading/", "11", "Northwind Trading", "200 days")
	checked(agency, agree, page+"Northwind-Trading/", "11", "20 days")
	disagree := company(agency, "Bluewater Logistics", page+"bluewater-logistics", "1 day")
	scan(agency, disagree, page+"bluewater-logistics/", "21", "Bluewater", "9 days")
	checked(agency, disagree, page+"bluewater-logistics/", "22", "8 days")
	moved := company(agency, "Contoh Logistik", page+"contoh-logistik-new", "1 day") // its page was another when it was read
	scan(agency, moved, page+"contoh-logistik/", "31", "Contoh Logistik", "9 days")
	numeric := company(agency, "Numeric Address", page+"777", "1 day")
	checked(agency, numeric, page+"777/", "778", "8 days")
	noAddress := company(agency, "Before 1.157", page+"no-address", "1 day")
	scan(agency, noAddress, "", "41", "No Address", "300 days")
	pulled := company(agency, "Followed Since", page+"followed-since", "90 days")
	follows(pulled, "51", "30 days")
	editedLater := company(agency, "Edited Since", page+"edited-since", "10 days")
	follows(editedLater, "61", "30 days")
	theirs := company(other, "Northwind Trading", page+"northwind-trading", "1 day")
	scan(other, theirs, page+"northwind-trading/", "12", "Northwind (theirs)", "9 days")

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	type kept struct {
		page, number, name string
		daysAgo            int
	}
	got := map[string][]kept{}
	rows, err := sqlDB.QueryContext(ctx, `SELECT tenant_id, page, linkedin_company_id, coalesce(linkedin_name, ''), extract(day FROM now() - read_at)::int
		FROM company_linkedin_number ORDER BY page`)
	require.NoError(t, err)
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var tenant string
		var k kept
		require.NoError(t, rows.Scan(&tenant, &k.page, &k.number, &k.name, &k.daysAgo))
		got[tenant] = append(got[tenant], k)
	}
	require.NoError(t, rows.Err())
	assert.Equal(t, []kept{
		{page + "followed-since/", "51", "", 30}, // not edited since it was followed: read from the page it has
		{page + "northwind-trading/", "11", "Northwind Trading", 20},
	}, got[agency], "only where every read of the page agrees and it is a company's page today")
	assert.Equal(t, []kept{{page + "northwind-trading/", "12", "Northwind (theirs)", 9}}, got[other], "each agency's own reads")
}
