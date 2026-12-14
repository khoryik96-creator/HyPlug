package app_test

// How hp jobadder-import (1.196.0) runs beside the live app: it holds no
// transaction open while it works (that would keep the database from
// cleaning up after every other change for hours), one run at a time for a
// company, and an export's odd values (a NUL character, a very long path)
// neither stop it nor a later run.

import (
	"context"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// progressProbe runs check when the importer says a line containing line.
type progressProbe struct {
	line  string
	check func()
}

func (p *progressProbe) Write(b []byte) (int, error) {
	if strings.Contains(string(b), p.line) {
		p.check()
	}
	return len(b), nil
}

func TestJobAdderImportHoldsNoTransactionOpenWhileItRuns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	manifest, parts := syntheticJobAdder().Write(t, t.TempDir(), 3)
	held := -1
	probe := &progressProbe{line: "Importing people", check: func() {
		// The staging connection's last statement counted the export's
		// objects missing (FROM ja_record): it is idle, not in a transaction.
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND state LIKE 'idle in transaction%' AND query LIKE '%FROM ja\_record r%'`).Scan(&held))
	}}
	_, err := a.modules.Jobadder.Import(ctx, jobadder.ImportOptions{Tenant: tenant.ID, Manifest: manifest, Parts: parts, Progress: probe})
	require.NoError(t, err)
	assert.Zero(t, held, "no transaction held open by the import's staging")
}

func TestJobAdderImportRunsOneAtATimeForACompany(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	manifest, parts := syntheticJobAdder().Write(t, t.TempDir(), 3)
	var second, dry, elsewhere error
	probe := &progressProbe{line: "Importing notes", check: func() {
		_, second = a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
		_, dry = a.importJobAdder(tenant.ID, syntheticJobAdder(), true)
		_, elsewhere = a.importJobAdder(other.ID, syntheticJobAdder(), false)
	}}
	first, err := a.modules.Jobadder.Import(ctx, jobadder.ImportOptions{Tenant: tenant.ID, Manifest: manifest, Parts: parts, Progress: probe})
	require.NoError(t, err)
	require.ErrorIs(t, second, jobadder.ErrImportRunning, "a second run while the first is running is refused")
	require.NoError(t, dry, "a dry run writes nothing: it may run meanwhile")
	require.NoError(t, elsewhere, "another company's import is its own")
	assert.Equal(t, 3, first.People.Added)
	assert.Equal(t, 1, archiveRows(t, tenant.ID)["jobadder_import"], "the refused run wrote nothing")

	again, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err, "once it has finished, the next run goes ahead")
	assert.Equal(t, 3, again.People.Unchanged)
}

func TestJobAdderOddValuesStopNoRun(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	person := `{"candidateId":21,"firstName":"Nur\u0000","lastName":"Example","email":"nur@example.test","updatedAt":"2022-01-01T00:00:00Z"}`
	note := `{"noteId":"note-21","type":"Email","text":"Line one\u0000line two","createdBy":{"firstName":"Siti\u0000"}}`
	long := strings.Repeat("9", 400)
	export := func() *jobaddertest.Export {
		e := jobaddertest.New()
		e.Candidate("21", person)
		e.Note("note-21", note, "21")
		e.CandidateFile("21", long, "Made up.txt", "text/plain", []byte("A made-up file."), `{"attachmentId":"`+long+`","fileName":"Made up.txt","type":"Other"}`)
		return e
	}

	counts, err := a.importJobAdder(tenant.ID, export(), false)
	require.NoError(t, err, "a NUL character in a value does not stop the run")
	assert.Equal(t, 1, counts.People.Added)
	assert.Equal(t, 1, counts.Notes.Added)
	assert.Equal(t, 1, counts.Files.Added)
	assert.Equal(t, person, adminText(t, `SELECT record FROM jobadder_person WHERE tenant_id = $1`, tenant.ID), "the record byte for byte")
	assert.Equal(t, "Nur", adminText(t, `SELECT first_name FROM jobadder_person WHERE tenant_id = $1`, tenant.ID))
	assert.Equal(t, "Line oneline two", adminText(t, `SELECT body FROM jobadder_note WHERE tenant_id = $1`, tenant.ID))

	again, err := a.importJobAdder(tenant.ID, export(), false)
	require.NoError(t, err, "a file served at a very long path is the same file on the next run")
	assert.Equal(t, 1, again.Files.Unchanged)
	assert.Equal(t, 1, again.People.Unchanged)
	assert.Equal(t, 1, archiveRows(t, tenant.ID)["jobadder_file"])
}
