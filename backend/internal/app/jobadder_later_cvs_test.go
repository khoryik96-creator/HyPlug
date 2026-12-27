package app_test

// Where a CV that came from JobAdder for someone in HyPlug already goes among
// theirs, and whose place it may take (bring_later.go). Made-up people and
// files only.

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/virusscan/virusscantest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// inUse are a candidate's CVs not in the Bin, by name.
func inUse(t *testing.T, candidateID string) string {
	t.Helper()
	return adminText(t, `SELECT coalesce(string_agg(file_name, ', ' ORDER BY file_name COLLATE "C"), '') FROM document WHERE candidate_id = $1 AND binned_at IS NULL`, candidateID)
}

// fourCVs are Dana's of 2017 to 2020 in JobAdder: a full profile.
func fourCVs(t *testing.T, a *testApp, tenantID, owner string) (e *jobaddertest.Export, candidate string) {
	t.Helper()
	e = people(dana)
	for i, year := range []int{2017, 2018, 2019, 2020} {
		resume(e, "1", fmt.Sprint(10+i), fmt.Sprintf("Dana %d.pdf", year), "Resume", fmt.Sprintf("%d-05-01", year))
	}
	_, err := a.importJobAdder(tenantID, e, false)
	require.NoError(t, err)
	return e, a.bringIn(owner, archivePerson(t, tenantID, "1")).CandidateId
}

// A newer CV HyPlug refuses (here: the virus scanner knows it by now) takes
// nobody's place.
func TestARefusedCVFromJobAdderTakesNoOnesPlace(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_CLAMAV_ADDR": virusscantest.Clamd(t)})
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e, candidate := fourCVs(t, a, tenant.ID, owner)
	res := a.bin(owner, map[string]any{"kind": "candidate", "id": candidate})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var entry api.BinEntry
	res.JSON(&entry)
	resume(e, "1", "14", "Dana 2024.pdf", "Resume", "2024-05-01")
	assert.Equal(t, jobadder.LaterCounts{InBin: 1}, a.later(tenant.ID, e))
	infected := archivedAt(t, adminText(t, `SELECT storage_key FROM jobadder_file WHERE tenant_id = $1 AND file_name = 'Dana 2024.pdf'`, tenant.ID))
	require.NoError(t, os.WriteFile(infected, append(slices.Clone(minimalPDF), virusscantest.EICAR...), 0o600))
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", owner, nil).Status)

	assert.Equal(t, jobadder.LaterCounts{CVsLeft: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2017.pdf, Dana 2018.pdf, Dana 2019.pdf, Dana 2020.pdf", inUse(t, candidate), "all four are still hers")
	assert.Empty(t, inBinNow(t, candidate))
	assert.Empty(t, a.binList(owner))
}

// Before 1.262.0 a CV brought in was dated that day, not its day in JobAdder
// (and before 1.254.15 not marked as an import's): a newer one from there is
// still their newest, and takes the oldest's place.
func TestANewerCVComesBeforeThoseDatedTheDayTheyWereBroughtIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e, candidate := fourCVs(t, a, tenant.ID, owner)
	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE document SET created_at = now() - interval '2 days', imported = false WHERE candidate_id = $1`, candidate)
	require.NoError(t, err)

	resume(e, "1", "14", "Dana 2024.pdf", "Resume", "2024-05-01")
	resume(e, "1", "15", "Dana 2018 again.pdf", "Resume", "2018-07-01") // newer than two of hers
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 2}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2018 again.pdf, Dana 2019.pdf, Dana 2020.pdf, Dana 2024.pdf", inUse(t, candidate))
	assert.Equal(t, "Dana 2017.pdf, Dana 2018.pdf", inBinNow(t, candidate), "the oldest in JobAdder")
	const newest = `SELECT file_name FROM document WHERE candidate_id = $1 AND binned_at IS NULL ORDER BY %s DESC LIMIT 1`
	assert.Equal(t, "Dana 2024.pdf", adminText(t, fmt.Sprintf(newest, "created_at"), candidate), "what her page opens")
	assert.Equal(t, "Dana 2024.pdf", adminText(t, fmt.Sprintf(newest, "id"), candidate), "what search and the AI read")
}

// A CV someone added themselves never goes to the Bin for one from JobAdder,
// also one dropped on Import profiles that JobAdder has too.
func TestACVTheTeamImportedGivesItsPlaceToNone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	res := a.request(http.MethodPost, "/v1/cv-imports", owner, map[string]any{"source": "referral", "freeRules": true})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var imp api.CvImport
	res.JSON(&imp)
	res = a.upload("/v1/cv-imports/"+imp.Id+"/files", owner, "", "Dropped.pdf", pdfWith("10"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	candidate := adminText(t, `SELECT candidate_id FROM document WHERE tenant_id = $1 AND file_name = 'Dropped.pdf' AND imported`, tenant.ID)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE candidate SET first_name = 'Dana', last_name = 'Lim', email = 'dana.lim@example.test' WHERE id = $1`, candidate)
	require.NoError(t, err)

	e := people(dana)
	resume(e, "1", "10", "Dana 2017.pdf", "Resume", "2017-05-01") // the very file
	_, err = a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	brought := a.bringIn(owner, archivePerson(t, tenant.ID, "1"))
	require.Equal(t, candidate, brought.CandidateId)
	assert.Zero(t, brought.FilesAdded, "hers already")
	for i := range 3 {
		res := a.upload("/v1/candidates/"+candidate+"/documents", owner, "original", fmt.Sprintf("added %d.pdf", i), pdfWith(fmt.Sprintf("added %d", i)))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}

	resume(e, "1", "11", "Dana 2024.pdf", "Resume", "2024-05-01")
	assert.Equal(t, jobadder.LaterCounts{CVsLeft: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dropped.pdf, added 0.pdf, added 1.pdf, added 2.pdf", inUse(t, candidate))
	assert.Empty(t, inBinNow(t, candidate))
}

// A file the team uploaded long ago that JobAdder has now too is not new: it
// keeps its place and is not counted, and a CV that came with it takes its own.
func TestAFileTheTeamHasAlreadyKeepsItsPlaceAndMovesNoOther(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	res := a.upload("/v1/candidates/"+candidate+"/documents", owner, "original", "cv.pdf", pdfWith("10"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	_, err = testutil.Current.Admin.Exec(context.Background(), `UPDATE document SET id = new_id_at('doc', '2024-01-10'), created_at = '2024-01-10' WHERE candidate_id = $1`, candidate)
	require.NoError(t, err)

	resume(e, "1", "10", "cv.pdf", "Resume", "2026-11-01") // the team's own file, attached in JobAdder
	resume(e, "1", "11", "Dana 2026.pdf", "Resume", "2026-06-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2026.pdf, cv.pdf", cvsOf(t, a, owner, candidate), "newer than what they uploaded in 2024")
}

// What came is ordered by its dates in JobAdder alone: a file of no type
// there, newer than a résumé that came with it, is their newest CV.
func TestTheNewestCVFromJobAdderIsTheirNewestWhateverItsType(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	resume(e, "1", "10", "Dana January.pdf", "Resume", "2024-01-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId

	resume(e, "1", "11", "Dana 2023.pdf", "Resume", "2023-06-01")
	e.CandidateFile("1", "12", "Dana June.pdf", "application/pdf", pdfWith("12"), `{"attachmentId":12,"fileName":"Dana June.pdf","dateCreated":"2024-06-01T00:00:00Z"}`)
	resume(e, "1", "13", "Dana undated.pdf", "Resume", "")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 3}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana June.pdf, Dana January.pdf, Dana 2023.pdf, Dana undated.pdf", cvsOf(t, a, owner, candidate))
}
