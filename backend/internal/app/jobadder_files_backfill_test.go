package app_test

import (
	"context"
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

// The attachments migration on JobAdder records deleted for good in HyPlug
// before it: no import keeps files of theirs, as of those deleted since. One
// still there, in the Bin or not made live yet gets its own.
func TestRecordsDeletedForGoodBeforeKeepNoFilesOfJobAdder(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_files_gone"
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
	version := migrationVersion(t, "attachments")
	_, err = migrations.UpTo(ctx, version-1)
	require.NoError(t, err)

	one := func(query string, args ...any) string {
		t.Helper()
		var id string
		require.NoError(t, sqlDB.QueryRowContext(ctx, query, args...).Scan(&id))
		return id
	}
	tenant := one(`INSERT INTO tenant (name) VALUES ('Agency') RETURNING id`)
	company := one(`INSERT INTO company (tenant_id, name, created_by) VALUES ($1, 'Maju Foods', 'system') RETURNING id`, tenant)
	contact := one(`INSERT INTO contact (tenant_id, company_id, first_name, created_by) VALUES ($1, $2, 'Aisyah', 'system') RETURNING id`, tenant, company)
	binned := one(`INSERT INTO contact (tenant_id, company_id, first_name, created_by, binned_at) VALUES ($1, $2, 'Wei', 'system', now()) RETURNING id`, tenant, company)
	job := one(`INSERT INTO job_order (tenant_id, company_id, title, created_by) VALUES ($1, $2, 'Clerk', 'system') RETURNING id`, tenant, company)
	run := one(`INSERT INTO jobadder_import (tenant_id, snapshot, source) VALUES ($1, 's', 's') RETURNING id`, tenant)
	for i, r := range [][2]string{
		{"companies", company}, {"companies", "comp_gone"}, {"contacts", contact}, {"contacts", binned}, {"contacts", "cont_gone"}, {"contacts", ""},
		{"jobs", job}, {"jobs", "jo_gone"},
	} {
		one(`INSERT INTO jobadder_record (tenant_id, entity, jobadder_id, record, record_sha256, target_id, import_id)
			VALUES ($1, $2, $3::int::text, '{}', repeat('a', 64), nullif($4, ''), $5) RETURNING id`, tenant, r[0], i, r[1], run)
	}

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	assert.Equal(t, "comp_gone, cont_gone, jo_gone", one(`SELECT string_agg(target_id, ', ' ORDER BY target_id) FROM jobadder_record WHERE files_gone_at IS NOT NULL`))
}
