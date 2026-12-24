package app_test

// What Bring in all asks once per person, or the bell every minute, reads
// the few rows it needs and not all of them: with 80,000 people the first
// kind made the run ten times slower, and the pages with it. Made-up people only.

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// rowsRead is how many rows of table do read, by index or not, as the app's
// user. Reading the whole table is switched off, so that a table too small
// to need an index shows whether one can be used.
func rowsRead(t *testing.T, p authz.Principal, table string, do func(ctx context.Context, tx pgx.Tx)) (n int64) {
	t.Helper()
	ctx := context.Background()
	require.NoError(t, database.InTx(ctx, testutil.Current.App, p, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "SET LOCAL enable_seqscan = off")
		require.NoError(t, err)
		const read = `SELECT coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0) FROM pg_stat_xact_user_tables WHERE relname = $1`
		var before int64
		require.NoError(t, tx.QueryRow(ctx, read, table).Scan(&before))
		do(ctx, tx)
		require.NoError(t, tx.QueryRow(ctx, read, table).Scan(&n))
		n -= before
		return nil
	}))
	return n
}

func seedAdmin(t *testing.T, sql string, args ...any) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), sql, args...)
	require.NoError(t, err, sql)
}

func TestWhoHasThisLinkedInProfileIsFoundWithoutReadingEveryCandidate(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	p := authz.NewPrincipal(tenant.ID, owner.ID, "", "", api.RoleOwner)
	seedAdmin(t, `INSERT INTO candidate (tenant_id, first_name, last_name, linkedin_url, created_by)
		SELECT $1, 'Person', 'Number' || g, 'https://www.linkedin.com/in/bring-all-' || g, $2 FROM generate_series(1, 2000) g`, tenant.ID, owner.ID)
	seedAdmin(t, `INSERT INTO candidate (tenant_id, first_name, last_name, linkedin_url, created_by, binned_at)
		VALUES ($1, 'Dana', 'Lim', 'https://www.linkedin.com/in/in-the-bin', $2, now())`, tenant.ID, owner.ID)
	seedAdmin(t, `INSERT INTO candidate (tenant_id, first_name, last_name, linkedin_url, created_by)
		VALUES ($1, 'Mei', 'Tan', 'https://www.linkedin.com/in/another-company', $2)`, other.ID, other.Users[api.RoleOwner].ID)
	seedAdmin(t, `ANALYZE candidate`)
	id := func(n string) string {
		return adminText(t, `SELECT id FROM candidate WHERE tenant_id = $1 AND linkedin_url = 'https://www.linkedin.com/in/bring-all-' || $2`, tenant.ID, n)
	}
	for _, c := range []struct{ url, self, want string }{
		{"https://www.linkedin.com/in/bring-all-1500", "", id("1500")},
		{"https://www.LinkedIn.com/in/Bring-All-1500/", "", id("1500")},   // the same address, written another way
		{"https://my.linkedin.com/in/bring-all-1500?x=1", "", id("1500")}, // the same profile, at another address
		{"https://www.linkedin.com/in/bring-all-1500", id("1500"), ""},    // themselves
		{"https://www.linkedin.com/in/nobody-has-this-one", "", ""},       // read every candidate before
		{"https://www.linkedin.com/in/in-the-bin", "", ""},                // in the Bin
		{"https://www.linkedin.com/in/another-company", "", ""},           // another company's
	} {
		var got string
		read := rowsRead(t, p, "candidate", func(ctx context.Context, tx pgx.Tx) {
			require.NoError(t, tx.QueryRow(ctx, `SELECT coalesce((SELECT id FROM app_candidate_with_linkedin_except($1, $2)), '')`, c.url, c.self).Scan(&got))
			if c.self == "" {
				var plain string
				require.NoError(t, tx.QueryRow(ctx, `SELECT coalesce((SELECT id FROM app_candidate_with_linkedin($1)), '')`, c.url).Scan(&plain))
				assert.Equal(t, got, plain, c.url)
			}
		})
		assert.Equal(t, c.want, got, c.url)
		assert.Less(t, read, int64(20), "%s: rows read of 2,000 candidates", c.url)
	}
}

func TestAnArchivePersonsFilesAreFoundWithoutReadingEveryFile(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	export := manyInJobAdder(3)
	export.Note("71", `{"noteId":71,"type":"Call","text":"Both came in","createdAt":"2026-01-02T00:00:00Z"}`, "1000", "1001")
	export.NoteFile("71", "81", "Test result.pdf", "application/pdf", append(append([]byte{}, minimalPDF...), "\n% note"...))
	_, err := a.importJobAdder(tenant.ID, export, false)
	require.NoError(t, err)
	seedAdmin(t, `INSERT INTO jobadder_file (tenant_id, source_key, person_id, file_name, content_type, size_bytes, sha256, storage_key, import_id)
		SELECT f.tenant_id, 'more-' || g, p.id, 'More ' || g || '.pdf', f.content_type, f.size_bytes, f.sha256, f.storage_key || g, f.import_id
		FROM generate_series(1, 2000) g, (SELECT * FROM jobadder_file WHERE tenant_id = $1 ORDER BY id LIMIT 1) f, jobadder_person p
		WHERE p.tenant_id = $1 AND p.jobadder_id = '1002'`, tenant.ID)
	seedAdmin(t, `ANALYZE jobadder_file`)

	p := authz.NewPrincipal(tenant.ID, owner.ID, "", "", api.RoleOwner)
	queries, err := os.ReadFile("../../db/queries/jobadder.sql")
	require.NoError(t, err)
	_, query, _ := strings.Cut(string(queries), "-- name: JobadderPersonFiles :many\n")
	query, _, _ = strings.Cut(query, ";")
	names := map[string][]string{"1000": {"CV 1000.pdf", "Test result.pdf"}, "1001": {"CV 1001.pdf", "Test result.pdf"}}
	for person, want := range names {
		id := adminText(t, `SELECT id FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = $2`, tenant.ID, person)
		res := a.request("GET", "/v1/jobadder/people/"+id, owner.Token, nil)
		require.Equal(t, 200, res.Status, "%s", res.Body)
		var detail api.JobadderPerson
		res.JSON(&detail)
		got := make([]string, len(detail.Files))
		for i, f := range detail.Files {
			got[i] = f.FileName
		}
		assert.Equal(t, want, got, "their own files, then those of notes about them")
		read := rowsRead(t, p, "jobadder_file", func(ctx context.Context, tx pgx.Tx) {
			tag, err := tx.Exec(ctx, strings.ReplaceAll(query, "@person_id", "$1"), id)
			require.NoError(t, err)
			assert.EqualValues(t, len(want), tag.RowsAffected())
		})
		assert.Less(t, read, int64(20), "rows read of the archive's 2,000 files")
	}
}

func TestTheBellReadsOnlyTheEntriesItShows(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner]
	p := authz.NewPrincipal(tenant.ID, owner.ID, "", "", api.RoleOwner)
	seedAdmin(t, `INSERT INTO audit_log (tenant_id, actor_id, action, entity_type, entity_id, changes)
		SELECT $1, $2, CASE WHEN g % 1000 = 0 THEN 'user.updated' ELSE 'jobadder.brought_in' END, 'jobadder_person', 'jap_' || g, '{}' FROM generate_series(1, 3000) g`, tenant.ID, owner.ID)
	seedAdmin(t, `ANALYZE audit_log`)
	var found []audit.Logged
	read := rowsRead(t, p, "audit_log", func(ctx context.Context, tx pgx.Tx) {
		var err error
		found, _, err = audit.Page(ctx, tx, audit.Filter{Actions: []string{"user.updated", "candidate.exported"}}, nil, 1000)
		require.NoError(t, err)
	})
	assert.Len(t, found, 3)
	assert.Less(t, read, int64(100), "rows read of the 3,000 a run wrote")
}
