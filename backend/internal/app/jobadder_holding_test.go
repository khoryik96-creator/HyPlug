package app_test

// The JobAdder archive as a holding area (1.205.0): hp jobadder-import
// -archive-only keeps the companies, contacts, jobs, placements and invoices
// in the archive with nothing made live, later runs hold too, hp
// jobadder-release makes them live by the import's own rules (a dry run
// first, writing nothing), and hp jobadder-clear removes only what never
// went live, with its files. Made-up data only.

import (
	"context"
	"strings"
	"time"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// holdJobAdder imports the export with -archive-only.
func (a *testApp) holdJobAdder(tenantID string, e *jobaddertest.Export, dry bool) (jobadder.ImportCounts, error) {
	a.t.Helper()
	manifest, parts := e.Write(a.t, a.t.TempDir(), 3)
	return a.modules.Jobadder.Import(context.Background(), jobadder.ImportOptions{Tenant: tenantID, DryRun: dry, ArchiveOnly: true,
		Manifest: manifest, Parts: parts})
}

func (a *testApp) releaseJobAdder(tenantID string, dry bool) jobadder.Released {
	a.t.Helper()
	r, err := a.modules.Jobadder.Release(context.Background(), jobadder.ReleaseOptions{Tenant: tenantID, DryRun: dry})
	require.NoError(a.t, err)
	return r
}

// liveFromJobAdder is how many companies, contacts, jobs and placements were
// made from JobAdder, and how many invoices are on a job.
func liveFromJobAdder(t *testing.T, tenantID string) string {
	return adminText(t, `SELECT (SELECT count(*) FROM company WHERE tenant_id = $1 AND imported_from IS NOT NULL) || '|' ||
		(SELECT count(*) FROM contact WHERE tenant_id = $1 AND imported_from IS NOT NULL) || '|' ||
		(SELECT count(*) FROM job_order WHERE tenant_id = $1 AND imported_from IS NOT NULL) || '|' ||
		(SELECT count(*) FROM placement WHERE tenant_id = $1 AND imported_from IS NOT NULL) || '|' ||
		(SELECT count(*) FROM jobadder_invoice WHERE tenant_id = $1 AND job_order_id IS NOT NULL)`, tenantID)
}

func TestJobAdderArchiveOnlyHoldsEverythingUntilReleased(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	here := a.clientsHere(tenant.Users[api.RoleRecruiter].Token)
	queued := func() string { return adminText(t, `SELECT count(*)::text FROM job WHERE tenant_id = $1`, tenant.ID) }
	before := queued()

	dry, err := a.holdJobAdder(tenant.ID, jobAdderAccount(), true)
	require.NoError(t, err)
	assert.True(t, dry.Holding, "a dry run says what it would hold")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_hold WHERE tenant_id = $1`, tenant.ID), "and writes nothing")

	c, err := a.holdJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.True(t, c.Holding)
	assert.Equal(t, [5]int{3, 3, 4, 5, 3}, [5]int{c.Companies.Held, c.Contacts.Held, c.Jobs.Held, c.Placements.Held, c.Invoices.Held})
	assert.Equal(t, [5]int{dry.Companies.Held, dry.Contacts.Held, dry.Jobs.Held, dry.Placements.Held, dry.Invoices.Held},
		[5]int{c.Companies.Held, c.Contacts.Held, c.Jobs.Held, c.Placements.Held, c.Invoices.Held}, "the dry run counted the same")
	assert.Equal(t, 3, c.People.Added, "people are kept in the archive as always")
	assert.Equal(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID), "nothing made live")
	assert.Empty(t, recordTarget(t, tenant.ID, "companies", "501"), "not even matched: HyPlug's records are not touched")

	// A later run without -archive-only holds too: the hold is the company's.
	c, err = a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.True(t, c.Holding)
	assert.Equal(t, 3, c.Companies.Held)
	assert.Equal(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID))

	// The release's dry run says what is held and what it would make live.
	r := a.releaseJobAdder(tenant.ID, true)
	assert.True(t, r.Holding)
	assert.Equal(t, [5]int{3, 3, 4, 5, 3}, [5]int{r.Companies, r.Contacts, r.Jobs, r.Placements, r.InvoicesHeld})
	assert.Equal(t, [2]int{2, 2}, [2]int{r.Counts.Companies.Added, r.Counts.Companies.Matched})
	assert.Equal(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID), "a dry run writes nothing")
	assert.Equal(t, "5", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND left_out = 'held' AND entity = 'placements'`, tenant.ID))

	// The release: the same rules as a plain run.
	r = a.releaseJobAdder(tenant.ID, false)
	rc := r.Counts
	assert.Equal(t, [2]int{2, 2}, [2]int{rc.Companies.Added, rc.Companies.Matched}, "Tiga Bintang and Delima made; Contoh and Sinar found")
	assert.Equal(t, [3]int{1, 1, 1}, [3]int{rc.Contacts.Added, rc.Contacts.Matched, rc.Contacts.NoCompany})
	assert.Equal(t, [2]int{3, 1}, [2]int{rc.Jobs.Added, rc.Jobs.NoCompany})
	assert.Equal(t, [3]int{3, 1, 1}, [3]int{rc.Placements.Added, rc.Placements.NoJob, rc.Placements.NoStartDate})
	assert.Equal(t, 2, rc.Invoices.Updated, "job 701's two invoices put on it")
	assert.Equal(t, here.contoh, recordTarget(t, tenant.ID, "companies", "501"), "found by its website's address")
	assert.Equal(t, here.mei, recordTarget(t, tenant.ID, "contacts", "601"))
	assert.Equal(t, "2|1|3|3|2", liveFromJobAdder(t, tenant.ID))
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND left_out = 'held'`, tenant.ID))
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_hold WHERE tenant_id = $1`, tenant.ID), "the hold has ended")
	assert.Equal(t, before, queued(), "nothing fires: no job queued")
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.released'`, tenant.ID))

	// Found or made once: a run after the release changes nothing.
	c, err = a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.False(t, c.Holding)
	assert.Equal(t, [3]int{0, 0, 0}, [3]int{c.Companies.Added, c.Jobs.Added, c.Placements.Added})
	assert.Equal(t, "2|1|3|3|2", liveFromJobAdder(t, tenant.ID))
}

func TestJobAdderHoldLeavesWhatIsLiveAsItIs(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	job := recordTarget(t, tenant.ID, "jobs", "702")

	newer := jobAdderAccount()
	newer.Detail("jobs", "/jobs/{jobId}", "/jobs/702", "702", `{"jobId":702,"jobTitle":"Warehouse Supervisor (night)","company":{"companyId":503},`+
		`"contact":{"contactId":602},"status":{"name":"Closed","active":false},"createdAt":"2023-06-01T00:00:00Z"}`)
	newer.Detail("companies", "/companies/{companyId}", "/companies/505", "505", `{"companyId":505,"name":"Kopi Hub Sdn Bhd"}`)
	c, err := a.holdJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, "Warehouse Supervisor|open", adminText(t, `SELECT title || '|' || status FROM job_order WHERE id = $1`, job),
		"held: the job already live is left as it is")
	assert.Equal(t, 1, c.Companies.Held, "Kopi Hub waits in the archive")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM company WHERE tenant_id = $1 AND name = 'Kopi Hub Sdn Bhd'`, tenant.ID))

	r := a.releaseJobAdder(tenant.ID, false)
	assert.Equal(t, 1, r.Counts.Companies.Added)
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM company WHERE tenant_id = $1 AND name = 'Kopi Hub Sdn Bhd'`, tenant.ID))
	c, err = a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, 1, c.Jobs.Updated, "a run after the release brings the job's newer extraction")
	assert.Equal(t, "Warehouse Supervisor (night)|closed", adminText(t, `SELECT title || '|' || status FROM job_order WHERE id = $1`, job))
}

func TestJobAdderClearRemovesOnlyWhatNeverWentLive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	e := jobAdderAccount()
	// Ben is named by a placement made live; Chua has a CV and a note with a file.
	e.Detail("placements", "/placements/{placementId}", "/placements/809", "809",
		`{"placementId":809,"job":{"jobId":701},"candidate":{"candidateId":8},"startDate":"2022-06-01"}`)
	e.Note("22222222-0000-4000-8000-000000000002", `{"noteId":"22222222-0000-4000-8000-000000000002","type":"Email","text":"Made-up note."}`, "9")
	e.NoteFile("22222222-0000-4000-8000-000000000002", "56", "reply.txt", "text/plain", []byte("Made-up reply."))
	e.CandidateFile("9", "97", "Chua CV.pdf", "application/pdf", minimalPDF, `{"attachmentId":97,"fileName":"Chua CV.pdf","type":"Resume"}`)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	aina := a.bringIn(recruiter, archivePerson(t, tenant.ID, "7"))
	chuaFiles := adminText(t, `SELECT string_agg(f.storage_key, ',') FROM jobadder_file f LEFT JOIN jobadder_person p ON p.id = f.person_id
		WHERE f.tenant_id = $1 AND (p.jobadder_id = '9' OR f.file_name = 'reply.txt')`, tenant.ID)
	live := liveFromJobAdder(t, tenant.ID)
	rows := archiveRows(t, tenant.ID)

	dry, err := a.modules.Jobadder.Clear(context.Background(), jobadder.ClearOptions{Tenant: tenant.ID, DryRun: true})
	require.NoError(t, err)
	assert.Equal(t, jobadder.Cleared{People: 1, Notes: 1, Files: 2, Contacts: 1, Jobs: 1, Placements: 2, Invoices: 1}, dry,
		"Chua (her note and two files), contact 603 and job 703 of no company, placements 804 and 805, invoice 3 of no job")
	assert.Equal(t, rows, archiveRows(t, tenant.ID), "a dry run removes nothing")

	out, err := a.modules.Jobadder.Clear(context.Background(), jobadder.ClearOptions{Tenant: tenant.ID})
	require.NoError(t, err)
	assert.Equal(t, dry, out)
	assert.Equal(t, live, liveFromJobAdder(t, tenant.ID), "nothing live is touched")
	assert.Equal(t, "7,8", adminText(t, `SELECT string_agg(jobadder_id, ',' ORDER BY jobadder_id) FROM jobadder_person WHERE tenant_id = $1`, tenant.ID),
		"Aina (brought in) and Ben (named by a live placement) stay")
	assert.Equal(t, aina.CandidateId, adminText(t, `SELECT candidate_id FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '7'`, tenant.ID))
	assert.Equal(t, "3", adminText(t, `SELECT count(*)::text FROM jobadder_file WHERE tenant_id = $1`, tenant.ID), "Aina's files and her note's stay")
	for _, key := range strings.Split(chuaFiles, ",") {
		_, err := a.deps.Files.Open(key)
		assert.Error(t, err, "removed from the file store: %s", key)
	}
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM jobadder_record WHERE tenant_id = $1 AND target_id IS NULL`, tenant.ID))
	assert.NotEmpty(t, recordTarget(t, tenant.ID, "jobs", "701"), "records made live stay")
	changes := adminText(t, `SELECT changes::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.archive_cleared'`, tenant.ID)
	assert.Contains(t, changes, `"people": 1`)
	assert.NotContains(t, changes, "Chua", "counts only")

	// Run again, the export brings back what was cleared, and only that.
	c, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, 1, c.People.Added)
	assert.Equal(t, [2]int{0, 0}, [2]int{c.Jobs.Added, c.Placements.Added})
	assert.Equal(t, live, liveFromJobAdder(t, tenant.ID))
}

// Someone brought into HyPlug while hp jobadder-clear runs is never removed:
// the clear waits for their bring-in and reads them again (it removed their
// archive row, and with it the link to their candidate, before 1.206.2).
func TestJobAdderClearLeavesSomeoneBroughtInWhileItRuns(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	ben := archivePerson(t, tenant.ID, "8")
	cand := a.createCandidate(tenant.Users[api.RoleRecruiter].Token, map[string]any{"firstName": "Ben", "lastName": "Lim"})

	// Ben's bring-in, not committed yet.
	bringing, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = bringing.Rollback(ctx) }()
	_, err = bringing.Exec(ctx, `UPDATE jobadder_person SET candidate_id = $2, brought_at = now() WHERE tenant_id = $1 AND id = $3`,
		tenant.ID, cand.Id, ben)
	require.NoError(t, err)

	done := make(chan error, 1)
	var out jobadder.Cleared
	go func() {
		var err error
		out, err = a.modules.Jobadder.Clear(ctx, jobadder.ClearOptions{Tenant: tenant.ID})
		done <- err
	}()
	// The clear reaches Ben's row and waits for the bring-in.
	require.Eventually(t, func() bool {
		return adminText(t, `SELECT count(*)::text FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%jobadder_person%'`) != "0"
	}, 20*time.Second, 50*time.Millisecond)
	require.NoError(t, bringing.Commit(ctx))
	require.NoError(t, <-done)

	assert.Equal(t, 2, out.People, "Aina and Chua, never brought in")
	assert.Equal(t, cand.Id, adminText(t, `SELECT candidate_id FROM jobadder_person WHERE tenant_id = $1 AND id = $2`, tenant.ID, ben),
		"Ben's archive row stays, linked to his candidate")
}
