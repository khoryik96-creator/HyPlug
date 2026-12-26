package app_test

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/db"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The cv_words migration on the CVs, the lists and the learning there were
// before it, and back.
func TestTheWordsOfCVsReadBeforeAreMadeToo(t *testing.T) {
	ctx := context.Background()
	name := testutil.Current.Name + "_words"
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
	version := migrationVersion(t, "cv_words")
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
	agency := made(`INSERT INTO tenant (name) VALUES ('Agency') RETURNING id`)
	candidate := made(`INSERT INTO candidate (tenant_id, first_name, created_by) VALUES ($1, 'Mei', 'usr_x') RETURNING id`, agency)
	cv := func(text string) string {
		return made(`INSERT INTO document (tenant_id, candidate_id, source, status, file_name, content_type, size_bytes, sha256, storage_key, extracted_text, created_by)
			VALUES ($1, $2, 'original', 'extracted', 'cv.pdf', 'application/pdf', 1, repeat('0', 64), $3, $3, 'usr_x') RETURNING id`, agency, candidate, text)
	}
	before := cv("Accountant. Certified .NET developer.")
	list := func(jd string, automatic bool, items ...string) string {
		id := made(`INSERT INTO talent_search (tenant_id, created_by, status, job_id, job_hash, jd, key_requirements) VALUES ($1, 'system', 'done', 'job_1', 'x', $2, $3) RETURNING id`,
			agency, jd, items)
		exec(`INSERT INTO match_pair_check (tenant_id, job_id, candidate_id, job_hash, cv_hash, automatic, search_id) VALUES ($1, 'job_1', $2, 'x', $3, $4, $3)`,
			agency, candidate, id, automatic)
		return id
	}
	long := strings.Repeat("a line of it ", 700)
	short := list("Look after the systems.", true, "SQL Server", "NET Core", "NET", "NETWORKS", "Internet")
	cut, whole := list(long, true, "SQL Server"), list(long, false, "SQL Server")
	exec(`INSERT INTO match_learning (tenant_id, due_at) VALUES ($1, now() + interval '20 hours')`, agency)

	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	words := func(document string) (words string) {
		t.Helper()
		require.NoError(t, sqlDB.QueryRowContext(ctx, `SELECT array_to_string(tsvector_to_array(words), ' ') FROM cv_search WHERE document_id = $1`, document).Scan(&words))
		return words
	}
	assert.Equal(t, "accounting0 certif develop dotnet", words(before))
	assert.Equal(t, "accounting0 certif develop dotnet", words(cv("accounting, certification & DOTNET developers")), "and those of a CV read since")
	kept := func(id string) (items string) {
		t.Helper()
		require.NoError(t, sqlDB.QueryRowContext(ctx, `SELECT array_to_string(key_requirements, ', ') FROM talent_search WHERE id = $1`, id).Scan(&items))
		return items
	}
	assert.Equal(t, "SQL Server, .NET Core, .NET, NETWORKS, Internet", kept(short))
	assert.Empty(t, kept(cut), "listed from the start of the job's text only: asked for again")
	assert.Equal(t, "SQL Server", kept(whole))
	var due time.Time
	require.NoError(t, sqlDB.QueryRowContext(ctx, `SELECT due_at FROM match_learning`).Scan(&due))
	assert.WithinDuration(t, time.Now(), due, time.Minute, "learned again")

	_, err = migrations.DownTo(ctx, version-1)
	require.NoError(t, err)
	assert.NotEmpty(t, made(`SELECT document_id FROM cv_search WHERE document_id = $1`, cv("Baker.")), "back as it was, a CV is still read")
	_, err = migrations.UpTo(ctx, version)
	require.NoError(t, err)
	assert.Equal(t, "accounting0 certif develop dotnet", words(before))
}
