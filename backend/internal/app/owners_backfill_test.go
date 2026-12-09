package app_test

import (
	"context"
	"database/sql"
	"net/url"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The contact_company_owner migration on contacts and companies added
// before it: each belongs to whoever added it, while that person is a user
// of the company; otherwise (someone gone, a key, the system, another
// company's user) to nobody.
func TestContactsAndCompaniesAddedBeforeBelongToWhoAddedThem(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_owners"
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
	version := migrationVersion(t, "contact_company_owner")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	tenants := make([]string, 2)
	users := make([]string, 2)
	for i := range tenants {
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Agency') RETURNING id`).Scan(&tenants[i]))
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO app_user (tenant_id, email, name, role) VALUES ($1, 'aina@agency.example', 'Aina', 'recruiter') RETURNING id`,
			tenants[i]).Scan(&users[i]))
	}
	company := func(name, by string) string {
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO company (tenant_id, name, created_by) VALUES ($1, $2, $3) RETURNING id`, tenants[0], name, by).Scan(&id))
		return id
	}
	contact := func(companyID, firstName, by string) string {
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO contact (tenant_id, company_id, first_name, created_by) VALUES ($1, $2, $3, $4) RETURNING id`,
			tenants[0], companyID, firstName, by).Scan(&id))
		return id
	}
	theirs := company("Maju Foods", users[0])
	gone := company("Kenanga Bank", "usr_01jbz6w0m0k8q9x2r3s4t5v6w7")
	otherCompanys := company("Sinar Holdings", users[1])
	byKey := company("Cahaya Retail", "key_sync")
	theirContact := contact(theirs, "Aisyah", users[0])
	goneContact := contact(theirs, "Wei", "usr_01jbz6w0m0k8q9x2r3s4t5v6w7")
	systemContact := contact(theirs, "Aidil", "system")

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	owners := func(table string) map[string]sql.NullString {
		rows, err := sqlDB.QueryContext(ctx, `SELECT id, owner_id FROM `+table) //nolint:gosec // a table name of this test
		require.NoError(t, err)
		defer func() { _ = rows.Close() }()
		out := map[string]sql.NullString{}
		for rows.Next() {
			var id string
			var owner sql.NullString
			require.NoError(t, rows.Scan(&id, &owner))
			out[id] = owner
		}
		require.NoError(t, rows.Err())
		return out
	}
	aina := sql.NullString{String: users[0], Valid: true}
	companies := owners("company")
	assert.Equal(t, aina, companies[theirs], "whoever added it")
	assert.False(t, companies[gone].Valid, "someone no longer a user: nobody")
	assert.False(t, companies[otherCompanys].Valid, "a user of another company: nobody")
	assert.False(t, companies[byKey].Valid, "an API key: nobody")
	contacts := owners("contact")
	assert.Equal(t, aina, contacts[theirContact])
	assert.False(t, contacts[goneContact].Valid)
	assert.False(t, contacts[systemContact].Valid)
}
