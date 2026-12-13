package app_test

// hp jobadder-import (1.193.0): MigratorX's export (a synthetic one, made
// up) kept in the company's archive exactly as extracted, idempotent by
// JobAdder ids, a dry run writing nothing, and an export that fails its
// integrity check refused whole.

import (
	"archive/zip"
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/virusscan/virusscantest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Made-up JobAdder records, as JobAdder writes them (spacing, field order
// and all), kept byte for byte.
const (
	ainaRecord = `{"candidateId":7, "firstName":"Aina","lastName":"Rahman","email":"aina.rahman@example.test","mobile":"+60 12-345 6701",` +
		`"employment":{"current":{"position":"Finance Manager","employer":"Contoh Foods Sdn Bhd","salary":{"ratePer":"Year","rateHigh":187654,"currency":"MYR"}}},` +
		`"status":{"name":"Active  "},"updatedAt":"2024-03-05T10:00:00Z","createdAt":"2019-01-02T03:04:05Z"}`
	benItem  = `{"candidateId":8,"firstName":"Ben","lastName":"Lim","email":"Ben.Lim@example.test","phone":"03-2222 3388","updatedAt":"2021-07-01T00:00:00Z"}`
	chuaItem = `{"candidateId":9,"firstName":"Chua","lastName":"Mei Ling","email":"chua.meiling@example.test","status":{"name":"Do not call"},"updatedAt":"2018-11-30T08:00:00Z"}`
	callNote = `{"noteId":"11111111-0000-4000-8000-000000000001","type":"Phone call","text":"Called about a CFO role.\n  Keep  the spacing; 15/3 follow up.",` +
		`"createdAt":"2023-02-01T03:00:00Z","createdBy":{"firstName":"Siti","lastName":"Example"},"attachments":[{"attachmentId":55,"fileName":"call summary.txt"}],` +
		`"candidates":[{"candidateId":7,"firstName":"Aina","lastName":"Rahman"}]}`
	cvMeta     = `{"attachmentId":99,"fileName":"Aina Rahman CV.pdf","type":"Resume","dateCreated":"2020-05-05T00:00:00Z"}`
	letterMeta = `{"attachmentId":98,"fileName":"Cover letter.txt","type":"CoverLetter"}`
)

// syntheticJobAdder is a small made-up extraction: Aina (her own request,
// with pay), Ben and Chua (a page of candidates), a call note about Aina
// with a file, and Aina's CV and cover letter.
func syntheticJobAdder() *jobaddertest.Export {
	e := jobaddertest.New()
	e.Candidate("7", ainaRecord)
	e.CandidateList([]string{"8", "9"}, []string{benItem, chuaItem})
	e.Note("11111111-0000-4000-8000-000000000001", callNote, "7")
	e.CandidateFile("7", "99", "Aina Rahman CV.pdf", "application/pdf", minimalPDF, cvMeta)
	e.CandidateFile("7", "98", "Cover letter.txt", "text/plain", []byte("Dear hiring manager, made-up letter."), letterMeta)
	e.NoteFile("11111111-0000-4000-8000-000000000001", "55", "call summary.txt", "text/plain", []byte("Made-up call summary."))
	return e
}

// importJobAdder writes the export into a new directory and imports it.
func (a *testApp) importJobAdder(tenantID string, e *jobaddertest.Export, dry bool) (jobadder.ImportCounts, error) {
	a.t.Helper()
	manifest, parts := e.Write(a.t, a.t.TempDir(), 3)
	return a.modules.Jobadder.Import(context.Background(), jobadder.ImportOptions{Tenant: tenantID, DryRun: dry, Manifest: manifest, Parts: parts})
}

// archiveRows counts a company's archive rows (as the database's owner).
func archiveRows(t *testing.T, tenantID string) map[string]int {
	t.Helper()
	out := map[string]int{}
	for _, table := range []string{"jobadder_import", "jobadder_person", "jobadder_person_compensation", "jobadder_note", "jobadder_note_person", "jobadder_file"} {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), "SELECT count(*) FROM "+table+" WHERE tenant_id = $1", tenantID).Scan(&n))
		out[table] = n
	}
	return out
}

func adminText(t *testing.T, query string, args ...any) string {
	t.Helper()
	var s string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), query, args...).Scan(&s))
	return s
}

func TestJobAdderImportKeepsTheExportExactlyAsExtracted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	counts, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	assert.Equal(t, 3, counts.People.Added)
	assert.Equal(t, 1, counts.People.WithPay)
	assert.Equal(t, 1, counts.Notes.Added)
	assert.Equal(t, 3, counts.Files.Added, "Aina's CV and letter, and the note's file")
	assert.Empty(t, counts.Files.NotKept)
	assert.Equal(t, map[string]int{"jobadder_import": 1, "jobadder_person": 3, "jobadder_person_compensation": 1, "jobadder_note": 1,
		"jobadder_note_person": 1, "jobadder_file": 3}, archiveRows(t, tenant.ID))

	// Byte for byte: Chua's item as JobAdder wrote it, Aina's whole record
	// with her pay (kept apart), the note's text with its spacing.
	assert.Equal(t, chuaItem, adminText(t, `SELECT record FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '9'`, tenant.ID))
	assert.Equal(t, "Ben.Lim@example.test", adminText(t, `SELECT email FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '8'`, tenant.ID),
		"not cleaned: as written")
	aina := adminText(t, `SELECT record FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '7'`, tenant.ID)
	assert.NotContains(t, aina, "salary")
	assert.NotContains(t, aina, "187654")
	assert.Contains(t, aina, `"status":{"name":"Active  "}`, "the status as written, never renamed")
	assert.Equal(t, ainaRecord, adminText(t, `SELECT c.original FROM jobadder_person_compensation c JOIN jobadder_person p ON p.id = c.person_id
		WHERE p.tenant_id = $1 AND p.jobadder_id = '7'`, tenant.ID))
	assert.Equal(t, callNote, adminText(t, `SELECT record FROM jobadder_note WHERE tenant_id = $1`, tenant.ID))
	assert.Equal(t, "Called about a CFO role.\n  Keep  the spacing; 15/3 follow up.", adminText(t, `SELECT body FROM jobadder_note WHERE tenant_id = $1`, tenant.ID))

	// The files, as served, in the file store.
	recruiter := tenant.Users[api.RoleRecruiter].Token
	id := adminText(t, `SELECT id FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '7'`, tenant.ID)
	var person api.JobadderPerson
	res := a.request(http.MethodGet, "/v1/jobadder/people/"+id, recruiter, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&person)
	require.Len(t, person.Files, 3)
	for _, f := range person.Files {
		if f.FileName == "Aina Rahman CV.pdf" {
			assert.Equal(t, "Resume", f.Kind.MustGet())
			download := a.request(http.MethodGet, "/v1/jobadder/people/"+id+"/files/"+f.Id, recruiter, nil)
			require.Equal(t, http.StatusOK, download.Status)
			assert.Equal(t, minimalPDF, download.Body)
		}
	}

	// The audit log names rows, never a value.
	var changes string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT coalesce(string_agg(changes::text, ' '), '') FROM audit_log WHERE tenant_id = $1 AND action LIKE 'jobadder.%'`, tenant.ID).Scan(&changes))
	assert.Contains(t, changes, id)
	assertNoAmount(t, changes, "187654")
	assert.NotContains(t, changes, "CFO")
	assert.NotContains(t, changes, "Aina")
}

func TestJobAdderImportAgainAddsWhatIsNewAndKeepsWhatWasBroughtIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)

	again, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	assert.Equal(t, 3, again.People.Unchanged)
	assert.Zero(t, again.People.Added+again.People.Updated)
	assert.Equal(t, 1, again.Notes.Unchanged)
	assert.Equal(t, 3, again.Files.Unchanged)
	assert.Equal(t, 2, archiveRows(t, tenant.ID)["jobadder_import"])
	assert.Equal(t, 3, archiveRows(t, tenant.ID)["jobadder_person"])

	// Chua is brought into HyPlug; then a newer extraction changes Ben and
	// Chua and adds Dewi.
	chua := adminText(t, `SELECT id FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '9'`, tenant.ID)
	res := a.request(http.MethodPost, "/v1/jobadder/people/"+chua+"/bring", tenant.Users[api.RoleRecruiter].Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	newer := jobaddertest.New()
	newer.Candidate("7", ainaRecord)
	newBen := strings.Replace(benItem, `"phone":"03-2222 3388"`, `"phone":"03-2222 3399"`, 1)
	newChua := strings.Replace(chuaItem, "Do not call", "Active", 1)
	dewi := `{"candidateId":10,"firstName":"Dewi","lastName":"Sari","updatedAt":"2025-01-01T00:00:00Z"}`
	newer.CandidateList([]string{"8", "9", "10"}, []string{newBen, newChua, dewi})
	counts, err := a.importJobAdder(tenant.ID, newer, false)
	require.NoError(t, err)
	assert.Equal(t, 1, counts.People.Added, "Dewi")
	assert.Equal(t, 1, counts.People.Updated, "Ben")
	assert.Equal(t, 1, counts.People.Kept, "Chua: brought in, left as they were")
	assert.Equal(t, 1, counts.People.Unchanged, "Aina")
	assert.Equal(t, newBen, adminText(t, `SELECT record FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '8'`, tenant.ID))
	assert.Equal(t, chuaItem, adminText(t, `SELECT record FROM jobadder_person WHERE tenant_id = $1 AND jobadder_id = '9'`, tenant.ID))
	rows := archiveRows(t, tenant.ID)
	assert.Equal(t, 4, rows["jobadder_person"])
	assert.Equal(t, 1, rows["jobadder_note"], "nothing the newer export leaves out is deleted")
	assert.Equal(t, 3, rows["jobadder_file"])
}

func TestJobAdderDryRunWritesNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	dry, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), true)
	require.NoError(t, err)
	for table, n := range archiveRows(t, tenant.ID) {
		assert.Zero(t, n, table)
	}
	var files int
	require.NoError(t, filepath.WalkDir(filesDir, func(path string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.Contains(path, tenant.ID) {
			files++
		}
		return nil
	}))
	assert.Zero(t, files, "no file kept")
	real, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	assert.Equal(t, real, dry, "a dry run counts what the run does")
}

func TestJobAdderExportFailingItsIntegrityCheckIsRefused(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	manifest, parts := syntheticJobAdder().Write(t, t.TempDir(), 3)
	opts := jobadder.ImportOptions{Tenant: tenant.ID, Manifest: manifest}

	opts.Parts = parts[1:]
	_, err := a.modules.Jobadder.Import(context.Background(), opts)
	require.Error(t, err, "a part missing")
	assert.Contains(t, err.Error(), "integrity")

	opts.Parts = append([]string{changeObject(t, parts[0])}, parts[1:]...)
	_, err = a.modules.Jobadder.Import(context.Background(), opts)
	require.Error(t, err, "an object changed")
	assert.Contains(t, err.Error(), "integrity")
	for table, n := range archiveRows(t, tenant.ID) {
		assert.Zero(t, n, table)
	}
}

// changeObject is a copy of a part with one object's last byte changed.
func changeObject(t *testing.T, part string) string {
	t.Helper()
	r, err := zip.OpenReader(part)
	require.NoError(t, err)
	defer func() { _ = r.Close() }()
	out := filepath.Join(t.TempDir(), filepath.Base(part))
	f, err := os.Create(out) //nolint:gosec // the test's own directory
	require.NoError(t, err)
	z := zip.NewWriter(f)
	changed := false
	for _, m := range r.File {
		rc, err := m.Open()
		require.NoError(t, err)
		data, err := io.ReadAll(rc)
		require.NoError(t, err)
		_ = rc.Close()
		if !changed && strings.HasPrefix(m.Name, "objects/") && len(data) > 0 {
			data[len(data)-1] ^= 1
			changed = true
		}
		w, err := z.CreateHeader(&zip.FileHeader{Name: m.Name, Method: zip.Store})
		require.NoError(t, err)
		_, err = w.Write(data)
		require.NoError(t, err)
	}
	require.NoError(t, z.Close())
	require.NoError(t, f.Close())
	return out
}

// Every file is checked for viruses as it is kept: one with a virus is not
// kept and is named in the counts; the rest of the export goes in.
func TestJobAdderFileWithAVirusIsNotKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_CLAMAV_ADDR": virusscantest.Clamd(t)})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	e := syntheticJobAdder()
	e.CandidateFile("7", "97", "Old CV.pdf", "application/pdf", append(append([]byte{}, minimalPDF...), virusscantest.EICAR...),
		`{"attachmentId":97,"fileName":"Old CV.pdf","type":"Resume"}`)

	counts, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, 3, counts.Files.Added, "the clean files are kept")
	require.Len(t, counts.Files.NotKept, 1, "the infected one is named")
	assert.Contains(t, counts.Files.NotKept[0], "97")
	assert.Equal(t, 3, archiveRows(t, tenant.ID)["jobadder_file"])
	assert.Empty(t, adminText(t, "SELECT coalesce(string_agg(file_name, ','), '') FROM jobadder_file WHERE tenant_id = $1 AND file_name = 'Old CV.pdf'", tenant.ID))
}
