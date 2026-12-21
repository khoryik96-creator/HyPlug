package app_test

// Send to HyPlug (1.249.0): MigratorX sends its export with a code made in
// Settings › JobAdder import, in pieces that go on where a send stopped;
// HyPlug checks each file once whole, imports the export on the job queue
// (held in the archive), and a later export sends only what HyPlug lacks.
// Made-up data only.

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// exportFile is a file of an export as MigratorX sends it.
type exportFile struct {
	kind, digest       string
	path               string
	first, last, files int64
}

// exportFiles are an export's files: its parts (digests from the manifest,
// as MigratorX lists them), then its manifest.
func exportFiles(t *testing.T, e *jobaddertest.Export) []exportFile {
	t.Helper()
	manifest, parts := e.Write(t, t.TempDir(), 3)
	z, err := zip.OpenReader(manifest)
	require.NoError(t, err)
	defer func() { _ = z.Close() }()
	var m struct {
		Parts []struct {
			First, Last, Files int64
			Digest             string
		}
	}
	r, err := z.Open("manifest.json")
	require.NoError(t, err)
	require.NoError(t, json.NewDecoder(r).Decode(&m))
	require.Len(t, m.Parts, len(parts))
	var out []exportFile
	for i, p := range m.Parts {
		out = append(out, exportFile{kind: "part", digest: p.Digest, path: parts[i], first: p.First, last: p.Last, files: p.Files})
	}
	raw, err := os.ReadFile(manifest)
	require.NoError(t, err)
	sum := sha256.Sum256(raw)
	return append(out, exportFile{kind: "manifest", digest: hex.EncodeToString(sum[:]), path: manifest})
}

// sendPiece sends bytes [offset, offset+len(chunk)) of f.
func (a *testApp) sendPiece(code string, f exportFile, size, offset int64, chunk []byte) *response {
	a.t.Helper()
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	fields := [][2]string{{"kind", f.kind}, {"digest", f.digest}, {"size", strconv.FormatInt(size, 10)}, {"offset", strconv.FormatInt(offset, 10)}}
	if f.kind == "part" {
		fields = append(fields, [2]string{"first", strconv.FormatInt(f.first, 10)}, [2]string{"last", strconv.FormatInt(f.last, 10)},
			[2]string{"files", strconv.FormatInt(f.files, 10)})
	}
	for _, kv := range fields {
		require.NoError(a.t, w.WriteField(kv[0], kv[1]))
	}
	part, err := w.CreateFormFile("chunk", "chunk")
	require.NoError(a.t, err)
	_, err = part.Write(chunk)
	require.NoError(a.t, err)
	require.NoError(a.t, w.Close())
	return a.request(http.MethodPost, "/v1/jobadder/transfer/uploads", code, &buf, "Content-Type", w.FormDataContentType())
}

// sendFile sends a whole file in pieces of at most piece bytes, as
// MigratorX does, from what HyPlug holds of it; it returns how many pieces.
func (a *testApp) sendFile(code string, f exportFile, piece int64) int {
	a.t.Helper()
	raw, err := os.ReadFile(f.path)
	require.NoError(a.t, err)
	size, sent := int64(len(raw)), 0
	for offset := a.held(code, f).Received; offset < size; {
		end := min(offset+piece, size)
		res := a.sendPiece(code, f, size, offset, raw[offset:end])
		require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
		var got api.JobadderTransferFile
		res.JSON(&got)
		sent++
		offset = got.Received
		if got.Complete {
			break
		}
	}
	require.True(a.t, a.held(code, f).Complete, "%s kept whole", f.kind)
	return sent
}

func (a *testApp) session(code string) api.JobadderTransferSession {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/transfer/session", code, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var s api.JobadderTransferSession
	res.JSON(&s)
	return s
}

// held is what HyPlug holds of f (zero if nothing).
func (a *testApp) held(code string, f exportFile) api.JobadderTransferFile {
	for _, h := range a.session(code).Files {
		if string(h.Kind) == f.kind && h.Digest == f.digest {
			return h
		}
	}
	return api.JobadderTransferFile{}
}

// sendExport sends what HyPlug lacks of an export, and how many files it sent.
func (a *testApp) sendExport(code string, files []exportFile) int {
	a.t.Helper()
	sent := 0
	for _, f := range files {
		if !a.held(code, f).Complete {
			a.sendFile(code, f, 4096)
			sent++
		}
	}
	return sent
}

func (a *testApp) transferCode(token string) string {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/jobadder/transfer/codes", token, nil)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var c api.JobadderTransferCodeCreated
	res.JSON(&c)
	require.Regexp(a.t, `^hpjx_[0-9a-f]{48}$`, c.Code)
	return c.Code
}

func (a *testApp) transferPage(token string) api.JobadderTransfer {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/transfer", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var p api.JobadderTransfer
	res.JSON(&p)
	return p
}

func (a *testApp) startImport(code, manifest string, want int) api.JobadderTransferRun {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/jobadder/transfer/imports", code, map[string]any{"manifest": manifest})
	require.Equal(a.t, want, res.Status, "%s", res.Body)
	var run api.JobadderTransferRun
	if want == http.StatusAccepted {
		res.JSON(&run)
	}
	return run
}

func TestSendToHyPlugImportsTheExportAndALaterOneSendsOnlyWhatIsNew(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin := tenant.Users[api.RoleAdmin].Token
	code := a.transferCode(admin)

	// The code may send, and nothing else.
	s := a.session(code)
	assert.Equal(t, int64(testMaxUpload-64<<10), s.ChunkBytes, "a piece fits in an upload, with room for the form")
	assert.Empty(t, s.Files)
	assert.False(t, s.Run.IsSpecified() && !s.Run.IsNull())
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/jobadder/transfer", code, nil).Status)
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/candidates", code, nil).Status)
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPost, "/v1/jobadder/transfer/codes", tenant.Users[api.RoleRecruiter].Token, nil).Status)

	files := exportFiles(t, jobAdderAccount())
	manifest := files[len(files)-1]
	assert.Equal(t, 1, a.sendExport(code, files[len(files)-1:]), "the manifest first")
	e := a.request(http.MethodPost, "/v1/jobadder/transfer/imports", code, map[string]any{"manifest": manifest.digest}).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERINCOMPLETE, e.Error.Code)
	assert.EqualValues(t, len(files)-1, (*e.Error.Details)["missing"], "every part still to come")

	assert.Equal(t, len(files)-1, a.sendExport(code, files))
	assert.Equal(t, 0, a.sendExport(code, files), "sent again: nothing goes, HyPlug holds it all")
	res := a.sendPiece(code, files[0], 10, 0, []byte("0123456789")) // a piece of a file held whole: answered as it is
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	run := a.startImport(code, manifest.digest, http.StatusAccepted)
	assert.Equal(t, api.JobadderTransferRunStatus("queued"), run.Status)
	busy := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "score_contacts"}).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBUSY, busy.Error.Code, "one run at a time")
	runCoreJobsUntilIdle(t, a, tenant.ID)

	page := a.transferPage(admin)
	require.NotEmpty(t, page.Runs)
	done := page.Runs[0]
	require.Equal(t, api.JobadderTransferRunStatus("done"), done.Status, "%v", done.Error)
	people := done.Summary["people"].(map[string]any)
	assert.EqualValues(t, 3, people["added"])
	assert.True(t, page.Holding, "the first import is held in the archive until released")
	assert.Equal(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID))
	assert.True(t, page.Enabled)
	assert.Equal(t, [2]int{len(files) - 1, 1}, [2]int{page.Parts, page.Manifests})
	assert.True(t, page.NewestExport.IsSpecified() && !page.NewestExport.IsNull())
	require.Len(t, page.Codes, 1)
	assert.Equal(t, "Test admin", page.Codes[0].CreatedByName.MustGet())
	assert.True(t, page.Codes[0].LastUsedAt.IsSpecified() && !page.Codes[0].LastUsedAt.IsNull(), "when MigratorX last used it")

	// People go on using JobAdder: a later export. Its earlier parts are the
	// same; only its last part (grown) and its manifest are sent.
	later := jobAdderAccount()
	later.Candidate("31", `{"candidateId":31,"firstName":"Siti","lastName":"Contoh"}`)
	newer := exportFiles(t, later)
	sent := a.sendExport(code, newer)
	assert.Less(t, sent, len(newer), "only what HyPlug lacks is sent")
	a.startImport(code, newer[len(newer)-1].digest, http.StatusAccepted)
	// A catch-up sent while that import waits or runs: kept when it ends.
	latest := jobAdderAccount()
	latest.Candidate("31", `{"candidateId":31,"firstName":"Siti","lastName":"Contoh"}`)
	latest.Candidate("32", `{"candidateId":32,"firstName":"Ah","lastName":"Contoh"}`)
	newest := exportFiles(t, latest)
	assert.Positive(t, a.sendExport(code, newest))
	runCoreJobsUntilIdle(t, a, tenant.ID)
	page = a.transferPage(admin)
	again := page.Runs[0]
	require.Equal(t, api.JobadderTransferRunStatus("done"), again.Status, "%v", again.Error)
	people = again.Summary["people"].(map[string]any)
	assert.EqualValues(t, 1, people["added"], "the new person added")
	assert.EqualValues(t, 3, people["unchanged"], "the rest left as they were")
	assert.Equal(t, 0, a.sendExport(code, newest), "the export sent while it ran is all still here")
	a.startImport(code, newest[len(newest)-1].digest, http.StatusAccepted)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	page = a.transferPage(admin)
	require.Equal(t, api.JobadderTransferRunStatus("done"), page.Runs[0].Status, "%v", page.Runs[0].Error)
	assert.Equal(t, [2]int{len(newest) - 1, 1}, [2]int{page.Parts, page.Manifests}, "the older manifests and grown parts dropped")
	left, err := os.ReadDir(filepath.Join(transferDir, tenant.ID))
	require.NoError(t, err)
	assert.Len(t, left, len(newest), "and their files")
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.transfer_code_created'`, tenant.ID))

	// Making live with contacts ticked before they are sorted would make every one live.
	e = a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "release", "buckets": []string{"keep"}}).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERCONTACTSNOTSORTED, e.Error.Code)

	// Sorting the contacts and the release, from the page.
	for _, action := range []map[string]any{{"action": "score_contacts"}, {"action": "release", "buckets": []string{"keep", "check"}}} {
		res := a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, action)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		runCoreJobsUntilIdle(t, a, tenant.ID)
		r := a.transferPage(admin).Runs[0]
		assert.Equal(t, api.JobadderTransferRunStatus("done"), r.Status, "%s: %v", action["action"], r.Error)
	}
	page = a.transferPage(admin)
	assert.False(t, page.Holding, "released")
	assert.NotEqual(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID))

	// The migration done: the export sent is deleted, what was imported stays.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/jobadder/transfer", admin, nil).Status)
	assert.Empty(t, a.session(code).Files)
	_, err = os.Stat(filepath.Join(transferDir, tenant.ID))
	assert.True(t, os.IsNotExist(err))
	assert.Equal(t, "5", adminText(t, `SELECT count(*)::text FROM jobadder_person WHERE tenant_id = $1`, tenant.ID))
}

func TestASendCutShortGoesOnWhereItStopped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	code := a.transferCode(tenant.Users[api.RoleAdmin].Token)
	f := exportFiles(t, syntheticJobAdder())[0]
	raw, err := os.ReadFile(f.path)
	require.NoError(t, err)
	size := int64(len(raw))
	require.Greater(t, size, int64(300))

	require.Equal(t, http.StatusOK, a.sendPiece(code, f, size, 0, raw[:100]).Status)
	e := a.sendPiece(code, f, size, 0, raw[:100]).Error() // sent twice (the answer was lost)
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFEROFFSET, e.Error.Code)
	assert.EqualValues(t, 100, (*e.Error.Details)["received"], "it says where to go on from")
	e = a.sendPiece(code, f, size, 200, raw[200:300]).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFEROFFSET, e.Error.Code, "nor a gap")
	assert.EqualValues(t, 100, a.held(code, f).Received)
	e = a.sendPiece(code, f, size+5, 100, raw[100:110]).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBADFILE, e.Error.Code, "going on with another size")
	// Sent again from the start, packed otherwise (another MigratorX): it starts afresh.
	require.Equal(t, http.StatusOK, a.sendPiece(code, f, size+5, 0, raw[:50]).Status)
	assert.EqualValues(t, 50, a.held(code, f).Received)
	require.Equal(t, http.StatusOK, a.sendPiece(code, f, size, 0, raw[:100]).Status)
	assert.EqualValues(t, 100, a.held(code, f).Received)

	assert.Equal(t, 1, a.sendFile(code, f, 4096), "the rest in one piece, from byte 100")
	big := f
	big.digest = fmt.Sprintf("%064x", 2)
	chunk := int64(testMaxUpload - 64<<10)
	e = a.sendPiece(code, big, chunk+10, 0, make([]byte, chunk+1)).Error()
	assert.Equal(t, api.ErrorCodeVALIDATIONFAILED, e.Error.Code, "a piece larger than chunkBytes is refused")
}

func TestAFileThatIsNotWhatWasSaidIsDropped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	code := a.transferCode(tenant.Users[api.RoleAdmin].Token)
	files := exportFiles(t, syntheticJobAdder())

	wrong := files[0]
	wrong.digest = fmt.Sprintf("%064x", 1) // another part's digest
	raw, err := os.ReadFile(wrong.path)
	require.NoError(t, err)
	e := a.sendPiece(code, wrong, int64(len(raw)), 0, raw).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBADFILE, e.Error.Code)
	assert.Empty(t, a.session(code).Files, "not kept")

	old := jobaddertest.New() // made by a MigratorX before Send to HyPlug: its parts have no digest
	old.NoDigests = true
	old.Candidate("1", `{"candidateId":1,"firstName":"Synthetic"}`)
	oldFiles := exportFiles(t, old)
	manifest := oldFiles[len(oldFiles)-1]
	raw, err = os.ReadFile(manifest.path)
	require.NoError(t, err)
	e = a.sendPiece(code, manifest, int64(len(raw)), 0, raw).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFERBADFILE, e.Error.Code)
	assert.Contains(t, e.Error.Message, "too old")
	assert.Equal(t, "2", adminText(t, `SELECT count(*)::text FROM audit_log WHERE tenant_id = $1 AND action = 'jobadder.transfer_file_refused'`, tenant.ID))
}

func TestARevokedCodeOrOneWhoseMakerMayNoLongerManageStopsWorking(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin]
	code := a.transferCode(admin.Token)
	other := a.transferCode(admin.Token)
	page := a.transferPage(admin.Token)
	require.Len(t, page.Codes, 2)

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/jobadder/transfer/codes/"+page.Codes[1].Id, admin.Token, nil).Status)
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/jobadder/transfer/session", code, nil).Status, "revoked: at once")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/jobadder/transfer/session", other, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete, "/v1/jobadder/transfer/codes/"+page.Codes[1].Id, admin.Token, nil).Status)

	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE app_user SET role = 'recruiter' WHERE id = $1`, admin.ID)
	require.NoError(t, err)
	assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/jobadder/transfer/session", other, nil).Status,
		"its maker may no longer manage the import")
}

func TestSendToHyPlugIsOffWithoutAFolder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_JOBADDER_TRANSFER_DIR": ""})
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	assert.False(t, a.transferPage(admin).Enabled)
	code := a.transferCode(admin)
	e := a.request(http.MethodGet, "/v1/jobadder/transfer/session", code, nil).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFEROFF, e.Error.Code)
	e = a.request(http.MethodPost, "/v1/jobadder/transfer/runs", admin, map[string]any{"action": "import"}).Error()
	assert.Equal(t, api.ErrorCodeJOBADDERTRANSFEROFF, e.Error.Code)
}
