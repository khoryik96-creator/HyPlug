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

// The main CV gives its place to a newer one from JobAdder last of all, and
// never when a person chose it.
func TestTheMainCVGivesItsPlaceToANewerOneFromJobAdderLast(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	resume(e, "1", "10", "Dana 2020.pdf", "Resume", "2020-05-01")
	resume(e, "2", "20", "Arif 2020.pdf", "Resume", "2020-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	oldest := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	for i, year := range []int{2021, 2022, 2023} {
		resume(e, "1", fmt.Sprint(11+i), fmt.Sprintf("Dana %d.pdf", year), "Resume", fmt.Sprintf("%d-05-01", year))
	}
	require.Equal(t, 3, a.later(tenant.ID, e).CVs)
	require.Equal(t, "Dana 2020.pdf", mainCVOf(t, oldest))
	chosen := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	a.tags(owner, cvNamed(t, chosen, "Arif 2020.pdf"), map[string]any{"main": true})
	for i := range 3 {
		a.adds(owner, chosen, "original", fmt.Sprintf("added %d.docx", i))
	}

	resume(e, "1", "14", "Dana 2024.pdf", "Resume", "2024-05-01")
	resume(e, "2", "21", "Arif 2024.pdf", "Resume", "2024-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1, CVsLeft: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2021.pdf", inBinNow(t, oldest))
	assert.Equal(t, "Dana 2020.pdf", mainCVOf(t, oldest))
	assert.Empty(t, inBinNow(t, chosen), "no room for theirs")
	assert.Equal(t, "Arif 2020.pdf", mainCVOf(t, chosen))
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

// uploadedIn has the team upload a file (resume's, by its id) for someone, that long ago.
func uploadedIn(t *testing.T, a *testApp, owner, candidate, id, name, day string) {
	t.Helper()
	res := a.upload("/v1/candidates/"+candidate+"/documents", owner, "original", name, pdfWith(id))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	adminText(t, `UPDATE document SET id = new_id_at('doc', $2::timestamptz), created_at = $2::timestamptz WHERE id = $1 RETURNING id`, cvNamed(t, candidate, name), day)
}

// A file the team uploaded long ago that JobAdder has now too is not new: it
// keeps its place and is not counted, and one older in JobAdder never comes
// in front of it, with it or in a later import. A newer one does.
func TestAnOlderCVFromJobAdderStaysBehindAFileTheTeamHad(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	uploadedIn(t, a, owner, candidate, "10", "cv.pdf", "2024-01-10")

	resume(e, "1", "10", "cv.pdf", "Resume", "2026-11-01") // the team's own file, attached in JobAdder
	resume(e, "1", "11", "Dana June.pdf", "Resume", "2026-06-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "cv.pdf, Dana June.pdf", cvsOf(t, a, owner, candidate))

	resume(e, "1", "12", "Dana July.pdf", "Resume", "2026-07-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "cv.pdf, Dana July.pdf, Dana June.pdf", cvsOf(t, a, owner, candidate))

	resume(e, "1", "13", "Dana December.pdf", "Resume", "2026-12-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana December.pdf, cv.pdf, Dana July.pdf, Dana June.pdf", cvsOf(t, a, owner, candidate))
}

// The same when the archive's person joins someone in HyPlug who has the file.
func TestBringingSomeoneInKeepsTheFileTheTeamHadInFront(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	candidate := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.test"}).Id
	uploadedIn(t, a, owner, candidate, "10", "cv.pdf", "2024-01-10")
	e := people(dana)
	resume(e, "1", "10", "cv.pdf", "Resume", "2026-11-01")
	resume(e, "1", "11", "Dana June.pdf", "Resume", "2026-06-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	require.Equal(t, candidate, a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId)
	assert.Equal(t, "cv.pdf, Dana June.pdf", cvsOf(t, a, owner, candidate))

	// And with another of her records, brought in after.
	e.Candidate("2", `{"candidateId":2,"updatedAt":"2026-01-01T00:00:00Z",`+dana+`}`)
	resume(e, "2", "20", "Dana August.pdf", "Resume", "2026-08-01")
	_, err = a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	require.Equal(t, candidate, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	assert.Equal(t, "cv.pdf, Dana August.pdf, Dana June.pdf", cvsOf(t, a, owner, candidate))
}

// A CV attached in JobAdder again keeps its place here, behind an older one: a
// new CV is not put behind both, or the oldest of the three would pass for
// their newest.
func TestANewCVIsNotPutBehindOneAttachedAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	resume(e, "1", "10", "Dana again.pdf", "Resume", "2019-05-01")
	resume(e, "1", "11", "Dana 2020.pdf", "Resume", "2020-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId

	e.CandidateFile("1", "20", "Dana again.pdf", "application/pdf", pdfWith("10"), `{"attachmentId":20,"fileName":"Dana again.pdf","type":"Resume","dateCreated":"2024-05-01T00:00:00Z"}`)
	resume(e, "1", "21", "Dana 2021.pdf", "Resume", "2021-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2021.pdf, Dana 2020.pdf, Dana again.pdf", cvsOf(t, a, owner, candidate))
}

// A new CV is in front of the first of theirs that it is newer than: one of
// the team's that is newer in JobAdder, but itself behind an older one here,
// holds it back no more than that one's date does.
func TestANewCVFromJobAdderIsInFrontOfTheFirstItIsNewerThan(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	uploadedIn(t, a, owner, candidate, "10", "again.pdf", "2015-01-10")
	uploadedIn(t, a, owner, candidate, "11", "team 2018.pdf", "2018-01-10")

	resume(e, "1", "10", "again.pdf", "Resume", "2026-11-01")
	resume(e, "1", "11", "team 2018.pdf", "Resume", "2018-01-10")
	resume(e, "1", "12", "Dana June.pdf", "Resume", "2026-06-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana June.pdf, team 2018.pdf, again.pdf", cvsOf(t, a, owner, candidate))
}

// Brought in, a file of no type in JobAdder that is newer than the one they
// had already, a résumé there, is their newest CV all the same.
func TestBringingSomeoneInPutsANewerFileOfNoTypeInFront(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	candidate := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.test"}).Id
	uploadedIn(t, a, owner, candidate, "10", "cv.pdf", "2019-01-10")
	e := people(dana)
	resume(e, "1", "10", "cv.pdf", "Resume", "2019-01-10")
	e.CandidateFile("1", "11", "Dana 2026.pdf", "application/pdf", pdfWith("11"), `{"attachmentId":11,"fileName":"Dana 2026.pdf","dateCreated":"2026-06-01T00:00:00Z"}`)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	require.Equal(t, candidate, a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId)
	assert.Equal(t, "Dana 2026.pdf, cv.pdf", cvsOf(t, a, owner, candidate))
}

// A file of no type stays behind the résumé that came with it, though it is
// newer than that and than what the team had: a certificate is not their CV.
func TestBringingSomeoneInKeepsAFileOfNoTypeBehindTheResume(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	candidate := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.test"}).Id
	uploadedIn(t, a, owner, candidate, "9", "team 2024.pdf", "2024-01-10")
	e := people(dana)
	resume(e, "1", "10", "Resume.pdf", "Resume", "2023-01-10")
	for id, day := range map[string]string{"11": "2026-06-01", "12": "2025-06-01"} {
		e.CandidateFile("1", id, day+".pdf", "application/pdf", pdfWith(id), `{"attachmentId":`+id+`,"fileName":"`+day+`.pdf","dateCreated":"`+day+`T00:00:00Z"}`)
	}
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	require.Equal(t, candidate, a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId)
	assert.Equal(t, "team 2024.pdf, Resume.pdf, 2026-06-01.pdf, 2025-06-01.pdf", cvsOf(t, a, owner, candidate))
}

// A CV attached in JobAdder again is as new as the last time: an older one
// takes the place of another, whether it came with it or in a later import.
func TestACVAttachedAgainInJobAdderIsNotTheirOldest(t *testing.T) {
	t.Parallel()
	for name, atOnce := range map[string]bool{"in one import": true, "in the next import": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t)
			tenant := testutil.Current.NewTenant(t, api.RoleOwner)
			owner := tenant.Users[api.RoleOwner].Token
			e := people(dana)
			resume(e, "1", "10", "Dana again.pdf", "Resume", "2019-05-01")
			resume(e, "1", "11", "Dana 2020.pdf", "Resume", "2020-05-01")
			_, err := a.importJobAdder(tenant.ID, e, false)
			require.NoError(t, err)
			candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
			for _, name := range []string{"added 1.pdf", "added 2.pdf"} {
				require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+candidate+"/documents", owner, "original", name, pdfWith(name)).Status)
			}

			e.CandidateFile("1", "20", "Dana again.pdf", "application/pdf", pdfWith("10"), `{"attachmentId":20,"fileName":"Dana again.pdf","type":"Resume","dateCreated":"2024-05-01T00:00:00Z"}`)
			if !atOnce {
				assert.Equal(t, jobadder.LaterCounts{}, a.later(tenant.ID, e), "they have it already")
			}
			resume(e, "1", "21", "Dana 2021.pdf", "Resume", "2021-05-01")
			assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
			assert.Equal(t, "Dana 2020.pdf", inBinNow(t, candidate))
			assert.Equal(t, "Dana again.pdf, Dana 2021.pdf", adminText(t, `SELECT string_agg(file_name, ', ' ORDER BY created_at DESC, id DESC) FROM document
				WHERE candidate_id = $1 AND binned_at IS NULL AND file_name LIKE 'Dana%'`, candidate))
		})
	}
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

// An older CV never comes in front of one that is newer in JobAdder, also
// where those are dated the day they were brought in (before 1.262.0).
func TestAnOlderCVFromJobAdderNeverPassesForTheirNewest(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e, candidate := fourCVs(t, a, tenant.ID, owner)
	for _, year := range []int{2017, 2018, 2019, 2020} { // as each was added then, on one day
		was := adminText(t, `SELECT id FROM document WHERE candidate_id = $1 AND file_name = $2`, candidate, fmt.Sprintf("Dana %d.pdf", year))
		is := adminText(t, `UPDATE document SET created_at = date_trunc('day', now()) - interval '2 days',
			id = new_id_at('doc', date_trunc('day', now()) - interval '2 days' + $2 * interval '1 millisecond') WHERE id = $1 RETURNING id`, was, year)
		adminText(t, `UPDATE jobadder_file SET document_id = $2 WHERE document_id = $1 RETURNING id`, was, is)
	}

	resume(e, "1", "15", "Dana 2018 again.pdf", "Resume", "2018-07-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2018 again.pdf, Dana 2018.pdf, Dana 2019.pdf, Dana 2020.pdf", inUse(t, candidate))
	for _, by := range []string{"created_at DESC, id", "id"} { // what her page opens, and what search and the AI read
		assert.Equal(t, "Dana 2020.pdf", adminText(t, `SELECT file_name FROM document WHERE candidate_id = $1 AND binned_at IS NULL ORDER BY `+by+` DESC LIMIT 1`, candidate))
	}
}

// A profile is full with 8 files too, whatever they are: a newer CV takes the
// place of the oldest one from JobAdder then as well.
func TestANewerCVFromJobAdderFindsRoomAmongEightFiles(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana)
	resume(e, "1", "10", "Dana 2017.pdf", "Resume", "2017-05-01")
	resume(e, "1", "11", "Dana 2018.pdf", "Resume", "2018-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	for i := range 3 {
		res := a.upload("/v1/candidates/"+candidate+"/documents", owner, "formatted", fmt.Sprintf("formatted %d.pdf", i), pdfWith(fmt.Sprintf("formatted %d", i)))
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	for i := range 3 {
		adminText(t, `INSERT INTO document (tenant_id, candidate_id, source, file_name, content_type, size_bytes, sha256, storage_key, created_by)
			VALUES ($1, $2, 'reference', $3, 'application/pdf', 1, md5($3) || md5($3), 'k/' || $3, 'system') RETURNING id`, tenant.ID, candidate, fmt.Sprintf("reference %d.pdf", i))
	}

	resume(e, "1", "12", "Dana 2024.pdf", "Resume", "2024-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana 2017.pdf", inBinNow(t, candidate))
	assert.Contains(t, inUse(t, candidate), "Dana 2024.pdf")
}
