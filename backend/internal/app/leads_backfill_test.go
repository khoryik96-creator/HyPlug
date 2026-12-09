package app_test

import (
	"context"
	"database/sql"
	"io/fs"
	"net/url"
	"path"
	"strconv"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The leads_unified migration on leads saved before it: the earliest lead of each ad gets
// the ad's key, so later copies of it are found; copies saved before keep
// none (nothing is lost, and the unique index holds). A source's leads are
// from a feed, the others saved by hand.
func TestLeadsSavedBeforeGetTheirAdsKey(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_leads_key"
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
	version := migrationVersion(t, "leads_unified")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	tenants := make([]string, 2)
	for i := range tenants {
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO tenant (name) VALUES ('Agency') RETURNING id`).Scan(&tenants[i]))
	}
	lead := func(tenant, title, address, kind string, ageDays int) string {
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, `INSERT INTO job_lead (tenant_id, company_name, title, url, source_kind, first_seen_at, created_by)
			VALUES ($1, 'Maju Foods Bhd', $2, NULLIF($3, ''), NULLIF($4, ''), now() - make_interval(days => $5), 'usr_test') RETURNING id`,
			tenant, title, address, kind, ageDays).Scan(&id))
		return id
	}
	newer := lead(tenants[0], "HRBP (saved again)", "https://www.linkedin.com/jobs/search/?currentJobId=4012345678", "", 1)
	older := lead(tenants[0], "HRBP", "https://my.linkedin.com/jobs/view/hrbp-at-maju-4012345678/", "", 5)
	feed := lead(tenants[0], "Payroll Executive", "https://jobs.lever.co/maju/abc?lever-source=LinkedIn", "lever", 3)
	none := lead(tenants[0], "Accountant", "", "", 2)
	elsewhere := lead(tenants[1], "HRBP", "https://www.linkedin.com/jobs/view/4012345678", "", 9)

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	type row struct {
		key    sql.NullString
		origin string
	}
	got := map[string]row{}
	rows, err := sqlDB.QueryContext(ctx, `SELECT id, url_key, origin FROM job_lead`)
	require.NoError(t, err)
	defer func() { _ = rows.Close() }()
	for rows.Next() {
		var id string
		var r row
		require.NoError(t, rows.Scan(&id, &r.key, &r.origin))
		got[id] = r
	}
	require.NoError(t, rows.Err())
	linkedin := sql.NullString{String: "linkedin.com/jobs/view/4012345678", Valid: true}
	assert.Equal(t, row{linkedin, "manual"}, got[older], "the earliest copy")
	assert.Equal(t, row{sql.NullString{}, "manual"}, got[newer], "a later copy keeps none")
	assert.Equal(t, row{sql.NullString{String: "jobs.lever.co/maju/abc", Valid: true}, "feed"}, got[feed])
	assert.Equal(t, row{sql.NullString{}, "manual"}, got[none])
	assert.Equal(t, row{linkedin, "manual"}, got[elsewhere], "another company's lead is its own")
}

// migrationVersion is the number of the migration named *_<name>.sql (set
// when it merges: other migrations may land first).
func migrationVersion(t *testing.T, name string) int64 {
	t.Helper()
	files, err := fs.Glob(db.Migrations(), "*_"+name+".sql")
	require.NoError(t, err)
	require.Len(t, files, 1, "one migration named %s", name)
	prefix, _, _ := strings.Cut(path.Base(files[0]), "_")
	version, err := strconv.ParseInt(prefix, 10, 64)
	require.NoError(t, err)
	return version
}
