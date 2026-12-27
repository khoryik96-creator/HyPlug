package app_test

// What JobAdder sends of people in HyPlug already (bring_later.go) while
// they are merged, a merge is undone, or another record of theirs is brought
// in. Made-up people and files only.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// mergeLock is what a merge of a candidate, and whatever holds merges of
// them, waits on (LockCandidateMerging).
const mergeLock = `hashtextextended('candidate merge ' || $1::text || ' ' || $2::text, 0)`

// mergeAway merges dup into kept and returns the merge, to undo.
func (a *testApp) mergeAway(token, kept, dup string) (mergeID string) {
	a.t.Helper()
	var keep api.Candidate
	a.request(http.MethodGet, "/v1/candidates/"+kept, token, nil).JSON(&keep)
	res := a.mergeInto(token, keep, dup)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	return a.merges(token, kept)[0].Id
}

// undone undoes a merge.
func (a *testApp) undone(token, mergeID string) {
	a.t.Helper()
	res := a.undoMerge(token, mergeID)
	require.Less(a.t, res.Status, 300, "%s", res.Body)
}

// Someone merged by mistake gets back what came for them from JobAdder since;
// what is the other's too stays there, and the next import gives them theirs.
func TestAnUndoneMergeTakesLaterNotesAndCVsAlong(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	noteAbout(e, 1, "Arif before.", "2024-01-01", "2")
	resume(e, "2", "20", "Arif 2023.pdf", "Resume", "2023-05-01")
	resume(e, "1", "10", "Dana 2023.pdf", "Resume", "2023-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	id := a.mergeAway(owner, kept, dup)

	noteAbout(e, 2, "Arif since.", "2024-02-01", "2")
	noteAbout(e, 3, "About both.", "2024-03-01", "1", "2")
	noteAbout(e, 4, "Dana since.", "2024-04-01", "1")
	resume(e, "2", "21", "Arif 2024.pdf", "Resume", "2024-05-01")
	resume(e, "1", "11", "Dana 2024.pdf", "Resume", "2024-06-01")
	resume(e, "2", "22", "Arif 2010.pdf", "Resume", "2010-05-01") // no room on the one profile
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 3, CVs: 2, CVsLeft: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Dana since. | About both. | Arif since. | Arif before.", lastLines(a.notesOn(owner, "candidate", kept)))

	a.undone(owner, id)
	assert.Equal(t, "Dana since. | About both.", lastLines(a.notesOn(owner, "candidate", kept)))
	assert.Equal(t, "Dana 2024.pdf, Dana 2023.pdf", cvsOf(t, a, owner, kept))
	assert.Equal(t, "Arif since. | Arif before.", lastLines(a.notesOn(owner, "candidate", dup)))
	assert.Equal(t, "Arif 2024.pdf, Arif 2023.pdf", cvsOf(t, a, owner, dup))
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, CVs: 1}, a.later(tenant.ID, e), "theirs of what is about both, and what had no room")
	assert.Equal(t, "About both. | Arif since. | Arif before.", lastLines(a.notesOn(owner, "candidate", dup)))
	assert.Equal(t, "Arif 2024.pdf, Arif 2023.pdf, Arif 2010.pdf", cvsOf(t, a, owner, dup))
	assert.Equal(t, "Dana since. | About both.", lastLines(a.notesOn(owner, "candidate", kept)))
	assert.Zero(t, a.later(tenant.ID, e))
}

// The CV that came for a merged duplicate does not say where the candidate
// kept works while the merge can be undone; undone, it says where the
// duplicate does.
func TestACVForAMergedDuplicateLeavesTheOthersProfileAlone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana+`,"employment":{"current":{"employer":"Contoh Foods","position":"Accountant"}}`, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	before := getCandidate(t, a, owner, kept)
	id := a.mergeAway(owner, kept, dup)

	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-03-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	doc := adminText(t, `SELECT id FROM document WHERE candidate_id = $1`, kept)
	conn := aiConnFor(t)
	says := cvProfile("Kuala Lumpur", cvJob("Finance Manager", "XYZ Berhad", "Mar 2025 - Present", "2025-03", true))
	const text = "ARIF RAHMAN\nKuala Lumpur\nFinance Manager | XYZ Berhad | Mar 2025 - Present\nIFRS\n"
	readNewCV(t, a, conn, doc, text, says)
	merged := getCandidate(t, a, owner, kept)
	assert.Equal(t, before.CurrentTitle, merged.CurrentTitle)
	assert.Equal(t, before.CurrentCompany, merged.CurrentCompany)
	assert.Empty(t, merged.Experience)
	assert.Equal(t, "parsed", adminText(t, `SELECT parse_status FROM document WHERE id = $1`, doc), "its details can still be used by hand")

	a.undone(owner, id)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{
		DocumentId: doc, Profile: nullable.NewNullableWithValue(says), ErrorMessage: nullable.NewNullNullable[string]()})
	back := getCandidate(t, a, owner, dup)
	assert.Equal(t, "Finance Manager", given(back.CurrentTitle), "read again for whose it is")
	assert.Len(t, back.Experience, 1)
	assert.Equal(t, before.CurrentTitle, getCandidate(t, a, owner, kept).CurrentTitle)
}

// readSaying has a CV read as saying that they are a title at a company since a
// month.
func (a *testApp) readSaying(t *testing.T, documentID, title, company, since string) {
	t.Helper()
	text := "Kuala Lumpur\n" + title + " | " + company + " | " + since + " - Present\nIFRS\n"
	readNewCV(t, a, aiConnFor(t), documentID, text, cvProfile("Kuala Lumpur", cvJob(title, company, since+" - Present", since, true)))
}

// cvNamed is a candidate's CV by its file name.
func cvNamed(t *testing.T, candidateID, name string) string {
	t.Helper()
	return adminText(t, `SELECT id FROM document WHERE candidate_id = $1 AND file_name = $2`, candidateID, name)
}

// A newer CV that came for a merged duplicate keeps none of the kept one's own
// from their profile, though it is behind it among their CVs.
func TestTheKeptOnesOwnCVCountsBesideOneForTheDuplicate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)

	resume(e, "1", "10", "Dana 2025.pdf", "Resume", "2025-03-01")
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 2}, a.later(tenant.ID, e))
	a.readSaying(t, cvNamed(t, kept, "Arif 2025.pdf"), "Driver", "Contoh Logistics", "2025-04")
	a.readSaying(t, cvNamed(t, kept, "Dana 2025.pdf"), "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, kept).CurrentTitle))
}

// A CV of the kept one's own that came while an even newer one of the
// duplicate's (theirs since before the merge) was in front of it is their
// newest once the merge is undone, and counts then.
func TestAnUndoneMergeReadsTheKeptOnesOwnCVAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	id := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)

	resume(e, "1", "10", "Dana 2025.pdf", "Resume", "2025-03-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	doc := cvNamed(t, kept, "Dana 2025.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	require.Empty(t, given(getCandidate(t, a, owner, kept).CurrentTitle), "not their newest yet")

	a.undone(owner, id)
	conn := aiConnFor(t)
	answerAIJob(t, a, conn, claimAIJobFor(t, conn, doc), api.JobKindDocumentCvParsed, api.DocumentCvParsedJob{DocumentId: doc, ErrorMessage: nullable.NewNullNullable[string](),
		Profile: nullable.NewNullableWithValue(cvProfile("Kuala Lumpur", cvJob("Finance Manager", "XYZ Berhad", "2025-02 - Present", "2025-02", true)))})
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, kept).CurrentTitle))
}

// A CV that went to the Bin on the one full profile, for one of the other's,
// is theirs again once the merge is undone: the kept one's, and the
// duplicate's.
func TestAnUndoneMergeGivesBackTheCVsThatMadeRoom(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	resume(e, "2", "20", "Arif 2016.pdf", "Resume", "2016-05-01")
	resume(e, "1", "10", "Dana 2017.pdf", "Resume", "2017-05-01")
	resume(e, "1", "11", "Dana 2018.pdf", "Resume", "2018-05-01")
	resume(e, "1", "12", "Dana 2019.pdf", "Resume", "2019-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	id := a.mergeAway(owner, kept, dup)

	resume(e, "1", "13", "Dana 2024.pdf", "Resume", "2024-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Arif 2016.pdf", inBinNow(t, kept))
	resume(e, "2", "21", "Arif 2025.pdf", "Resume", "2025-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	assert.Equal(t, "Arif 2016.pdf, Dana 2017.pdf", inBinNow(t, kept))

	a.undone(owner, id)
	assert.Equal(t, "Dana 2017.pdf, Dana 2018.pdf, Dana 2019.pdf, Dana 2024.pdf", inUse(t, kept))
	assert.Equal(t, "Arif 2016.pdf, Arif 2025.pdf", inUse(t, dup))
	assert.Empty(t, a.binList(owner))
	assert.Zero(t, a.later(tenant.ID, e))
}

// A merge made before 1.276.0 kept the records it moved alone, not when: its
// undo takes what came since along too.
func TestAnOlderMergeUndoneTakesLaterNotesAlong(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	noteAbout(e, 1, "Arif before.", "2024-01-01", "2")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	record := archivePerson(t, tenant.ID, "2")
	dup := a.bringIn(owner, record).CandidateId
	id := a.mergeAway(owner, kept, dup)
	ctx := context.Background()
	for _, as := range []string{
		`UPDATE candidate_merge SET moved = jsonb_set(moved, '{jobadder}', jsonb_build_array($1::text)) WHERE tenant_id = $2`,
		`UPDATE jobadder_note_person SET live_at = (SELECT brought_at FROM jobadder_person WHERE id = $1), live_notes = '{}' WHERE person_id = $1 AND tenant_id = $2`,
	} { // as they were then
		tag, err := testutil.Current.Admin.Exec(ctx, as, record, tenant.ID)
		require.NoError(t, err)
		require.EqualValues(t, 1, tag.RowsAffected())
	}

	noteAbout(e, 2, "Arif since.", "2024-02-01", "2")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1}, a.later(tenant.ID, e))
	a.undone(owner, id)
	assert.Equal(t, "Arif since. | Arif before.", lastLines(a.notesOn(owner, "candidate", dup)))
	assert.Empty(t, a.notesOn(owner, "candidate", kept))
	assert.Zero(t, a.later(tenant.ID, e))
}

// Bringing in another record of someone waits for an import that is giving
// them what came, so a note about both records is on them once.
func TestBringingInWaitsForTheImportGivingThemANote(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	_, err := a.importJobAdder(tenant.ID, people(dana), false)
	require.NoError(t, err)
	candidate := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	both := people(dana, dana)
	noteAbout(both, 1, "About both records.", "2024-02-01", "1", "2")
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1}, a.later(tenant.ID, both))
	first, second := archivePerson(t, tenant.ID, "1"), archivePerson(t, tenant.ID, "2")
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE jobadder_note_person SET live_at = NULL WHERE person_id = $1`, first)
	require.NoError(t, err)

	// The import, having written the note and not saved it yet.
	giving, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = giving.Rollback(ctx) }()
	_, err = giving.Exec(ctx, `SELECT pg_advisory_xact_lock(`+mergeLock+`)`, tenant.ID, candidate)
	require.NoError(t, err)
	_, err = giving.Exec(ctx, `UPDATE jobadder_note_person SET live_at = now() WHERE person_id = $1`, first)
	require.NoError(t, err)

	done := make(chan *response, 1)
	go func() { done <- a.request(http.MethodPost, "/v1/jobadder/people/"+second+"/bring", owner, nil) }()
	select {
	case res := <-done:
		assert.Fail(t, "brought in beside the import", "%s", res.Body)
		done <- res
	case <-time.After(700 * time.Millisecond): // it waits
	}
	require.NoError(t, giving.Commit(ctx))
	res := <-done
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "About both records.", lastLines(a.notesOn(owner, "candidate", candidate)), "once")
}

// A dry run holds no one it counted: not their merges, nor their records.
func TestADryRunHoldsNoOneItCounted(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	person := archivePerson(t, tenant.ID, "1")
	given, inBin := a.bringIn(owner, person).CandidateId, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	require.Equal(t, http.StatusCreated, a.bin(owner, map[string]any{"kind": "candidate", "id": inBin}).Status)
	noteAbout(e, 1, "Dana called.", "2024-02-01", "1")
	noteAbout(e, 2, "Arif called.", "2024-02-01", "2")

	looked := false
	manifest, parts := e.Write(t, t.TempDir(), 3)
	probe := &progressProbe{line: "Importing companies…", check: func() { // the step after
		looked = true
		for _, id := range []string{given, inBin} {
			var free bool
			require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(`+mergeLock+`)`, tenant.ID, id).Scan(&free))
			assert.True(t, free, "they can be merged")
		}
		_, err := testutil.Current.Admin.Exec(ctx, `SELECT 1 FROM jobadder_person WHERE id = $1 FOR NO KEY UPDATE NOWAIT`, person)
		assert.NoError(t, err)
	}}
	counts, err := a.modules.Jobadder.Import(ctx, jobadder.ImportOptions{Tenant: tenant.ID, DryRun: true, Manifest: manifest, Parts: parts, Progress: probe})
	require.NoError(t, err)
	assert.True(t, looked)
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, InBin: 1}, counts.Later)
}
