package app_test

// Whose the CVs and notes JobAdder sent after a merge are, once it is undone
// or can no longer be (jobadder/follow_undo.go). Made-up people and files only.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// readSaying has a CV read as saying that they are a title at a company since a
// month.
func (a *testApp) readSaying(t *testing.T, documentID, title, company, since string) {
	t.Helper()
	text := "Kuala Lumpur\n" + title + " | " + company + " | " + since + " - Present\nIFRS\n"
	readNewCV(t, a, aiConnFor(t), documentID, text, cvProfile("Kuala Lumpur", cvJob(title, company, since+" - Present", since, true)))
}

// settled lets the 30 days of a merge pass.
func (a *testApp) settled(t *testing.T, mergeID string) {
	t.Helper()
	ctx := context.Background()
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE candidate_merge SET merged_at = now() - interval '31 days', undo_until = now() - interval '1 day' WHERE id = $1`, mergeID)
	require.NoError(t, err)
	_, err = a.modules.Candidates.PurgeExpiredMerges(ctx, 500)
	require.NoError(t, err)
}

// countsNow has the details saved with a CV count for its candidate's profile,
// as is waiting to be done.
func (a *testApp) countsNow(t *testing.T, documentID string) {
	t.Helper()
	require.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM job WHERE kind = $1 AND status = 'pending' AND payload->>'documentId' = $2`, string(api.JobKindDocumentCountReading), documentID),
		"queued to count")
	runCoreJobsUntilIdle(t, a, adminText(t, `SELECT tenant_id FROM document WHERE id = $1`, documentID))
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
	a.countsNow(t, doc)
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

// A CV that came for a merged duplicate and is the main CV since goes back to
// them as it: before LinkedIn's PDF, not before one they sent. The kept one's
// only CV is theirs again.
func TestAnUndoneMergeSettlesTheMainCVOfBoth(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	for theirs, main := range map[string]string{"linkedin": "Arif 2025.pdf", "original": "Arif.docx"} {
		tenant := testutil.Current.NewTenant(t, api.RoleOwner)
		owner := tenant.Users[api.RoleOwner].Token
		e := people(dana, arif)
		_, err := a.importJobAdder(tenant.ID, e, false)
		require.NoError(t, err)
		kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
		dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
		a.adds(owner, kept, "linkedin", "Dana LinkedIn.docx")
		a.adds(owner, dup, theirs, "Arif.docx")
		id := a.mergeAway(owner, kept, dup)
		resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
		require.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
		if theirs == "original" {
			a.tags(owner, cvNamed(t, kept, "Arif 2025.pdf"), map[string]any{"main": true})
		}
		require.Equal(t, "Arif 2025.pdf", mainCVOf(t, kept), theirs)

		a.undone(owner, id)
		assert.Equal(t, "Dana LinkedIn.docx", mainCVOf(t, kept), theirs)
		assert.Equal(t, main, mainCVOf(t, dup), theirs)
	}
}

// One merged with no CV has the one that came for them since as their main CV
// once the merge is undone, though it was never the kept one's.
func TestAnUndoneMergeSettlesTheMainCVOfOneWhoHadNone(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	a.adds(owner, kept, "original", "Dana.docx")
	id := a.mergeAway(owner, kept, dup)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	require.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	require.Equal(t, "Dana.docx", mainCVOf(t, kept))

	a.undone(owner, id)
	assert.Equal(t, "Dana.docx", mainCVOf(t, kept))
	assert.Equal(t, "Arif 2025.pdf", mainCVOf(t, dup))
}

// A CV that came for a merged duplicate counts for the profile once the merge
// can no longer be undone.
func TestACVForAMergedDuplicateCountsOnceTheMergeIsSettled(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	id := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	doc := cvNamed(t, kept, "Arif 2025.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	require.Empty(t, given(getCandidate(t, a, owner, kept).CurrentTitle))

	a.settled(t, id)
	a.countsNow(t, doc)
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, kept).CurrentTitle))
}

// It is held back also on someone the kept one was merged into in turn.
func TestACVForAMergedDuplicateIsHeldThroughAnotherMerge(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	first := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	last := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim Mei"}).Id
	a.mergeAway(owner, last, kept)

	a.readSaying(t, cvNamed(t, last, "Arif 2025.pdf"), "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Empty(t, given(getCandidate(t, a, owner, last).CurrentTitle))

	// And counts for them once the merge it came after is settled.
	a.settled(t, first)
	a.countsNow(t, cvNamed(t, last, "Arif 2025.pdf"))
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, last).CurrentTitle))
}

// What the duplicate had already when it came for the kept one too is not
// theirs once the merge is undone: the next import gives them their own.
func TestAnUndoneMergeOwesTheKeptOneWhatTheDuplicateHad(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	noteAbout(e, 1, "About both.", "2024-01-01", "2")
	resume(e, "2", "20", "Both.pdf", "Resume", "2023-05-01")
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	id := a.mergeAway(owner, kept, dup)

	now := people(dana, arif)
	noteAbout(now, 1, "About both.", "2024-01-01", "1", "2")
	resume(now, "2", "20", "Both.pdf", "Resume", "2023-05-01")
	now.CandidateFile("1", "10", "Both.pdf", "application/pdf", pdfWith("20"), `{"attachmentId":10,"fileName":"Both.pdf","type":"Resume","dateCreated":"2023-05-01T00:00:00Z"}`)
	assert.Zero(t, a.later(tenant.ID, now), "on the one candidate already")

	a.undone(owner, id)
	assert.Empty(t, a.notesOn(owner, "candidate", kept))
	assert.Equal(t, jobadder.LaterCounts{People: 1, Notes: 1, CVs: 1}, a.later(tenant.ID, now))
	for _, c := range []string{kept, dup} {
		assert.Equal(t, "About both.", lastLines(a.notesOn(owner, "candidate", c)))
		assert.Equal(t, "Both.pdf", inUse(t, c))
	}
	assert.Zero(t, a.later(tenant.ID, now))
}

// A CV both had from JobAdder stays the kept one's after an undo, and still
// gives its place to a newer one from there.
func TestACVThatStaysAfterAnUndoneMergeIsStillJobAdders(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	id := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	// The duplicate's is the newer of the two, so the CV is made from it.
	resume(e, "2", "20", "Both.pdf", "Resume", "2023-05-02")
	e.CandidateFile("1", "10", "Both.pdf", "application/pdf", pdfWith("20"), `{"attachmentId":10,"fileName":"Both.pdf","type":"Resume","dateCreated":"2023-05-01T00:00:00Z"}`)
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	a.undone(owner, id)
	assert.Equal(t, "Both.pdf", inUse(t, kept))
	for _, name := range []string{"added 1.pdf", "added 2.pdf", "added 3.pdf"} {
		require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+kept+"/documents", owner, "original", name, pdfWith(name)).Status)
	}

	resume(e, "1", "11", "Dana 2024.pdf", "Resume", "2024-05-01")
	assert.Equal(t, 0, a.later(tenant.ID, e).CVsLeft)
	assert.Equal(t, "Dana 2024.pdf, added 1.pdf, added 2.pdf, added 3.pdf", inUse(t, kept))
	assert.Equal(t, "Both.pdf", inBinNow(t, kept))
}

// A CV that came for both of them is the kept one's own too: it counts for
// them at once, whichever record it was made from.
func TestACVForBothMergedCountsForTheKeptOne(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	resume(e, "2", "20", "Both.pdf", "Resume", "2025-05-02")
	e.CandidateFile("1", "10", "Both.pdf", "application/pdf", pdfWith("20"), `{"attachmentId":10,"fileName":"Both.pdf","type":"Resume","dateCreated":"2025-05-01T00:00:00Z"}`)
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))

	a.readSaying(t, cvNamed(t, kept, "Both.pdf"), "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, kept).CurrentTitle))
}

// A CV of the duplicate's that made room on the one profile counts for them
// once an undone merge took it out of the Bin.
func TestAnUndoneMergeReadsACVFromTheBinAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	id := a.mergeAway(owner, kept, dup)
	for _, name := range []string{"added 1.pdf", "added 2.pdf", "added 3.pdf"} {
		require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+kept+"/documents", owner, "original", name, pdfWith(name)).Status)
	}
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	doc := cvNamed(t, kept, "Arif 2025.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	resume(e, "1", "10", "Dana 2026.pdf", "Resume", "2026-05-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	require.Equal(t, "Arif 2025.pdf", inBinNow(t, kept))

	a.undone(owner, id)
	assert.Equal(t, "Arif 2025.pdf", inUse(t, dup))
	a.countsNow(t, doc)
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, dup).CurrentTitle))
}

// A reading of the kept one's CV that is being saved as the merge is undone
// may have found it was not their newest: the undo waits for it, and has the
// CV read again.
func TestAnUndoneMergeWaitsForAReadingBeingSaved(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	id := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	resume(e, "1", "10", "Dana 2025.pdf", "Resume", "2025-03-01")
	assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
	doc := cvNamed(t, kept, "Dana 2025.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")

	job := adminText(t, `INSERT INTO job (tenant_id, queue, kind, payload, status, locked_until) VALUES ($1, 'core', $2, jsonb_build_object('documentId', $3::text), 'running', now() + interval '1 hour') RETURNING id::text`,
		tenant.ID, string(api.JobKindDocumentCvParsed), doc)
	saving, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = saving.Rollback(ctx) }()
	_, err = saving.Exec(ctx, `SELECT 1 FROM document WHERE id = $1 FOR UPDATE`, doc)
	require.NoError(t, err)
	_, err = saving.Exec(ctx, `DELETE FROM job WHERE id::text = $1`, job)
	require.NoError(t, err)

	done := make(chan *response, 1)
	go func() { done <- a.undoMerge(owner, id) }()
	select {
	case res := <-done:
		assert.Fail(t, "undone beside the reading", "%s", res.Body)
		done <- res
	case <-time.After(700 * time.Millisecond): // it waits
	}
	require.NoError(t, saving.Commit(ctx))
	res := <-done
	require.Less(t, res.Status, 300, "%s", res.Body)
	a.countsNow(t, doc)
}

// A CV that counted for the kept one's profile counts again after an undone
// merge, for what it could not say beside the duplicate's history: their title,
// and the work history that went back. One corrected since stays.
func TestAnUndoneMergeCountsTheKeptOnesCVAgain(t *testing.T) {
	t.Parallel()
	for name, theirs := range map[string]bool{"a history that went back": true, "a history corrected since": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t)
			tenant := testutil.Current.NewTenant(t, api.RoleOwner)
			owner := tenant.Users[api.RoleOwner].Token
			e := people(dana, arif)
			_, err := a.importJobAdder(tenant.ID, e, false)
			require.NoError(t, err)
			kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
			dup := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
			if theirs {
				a.jobsOf(owner, getCandidate(t, a, owner, dup), job("Clerk", "Grab", "2026-01", nil, true), job("Clerk", "Shell", "2013", nil, false))
				adminText(t, `UPDATE candidate SET current_title = 'Accountant' WHERE id = $1 RETURNING id`, kept) // JobAdder's, set by no one here
			}
			id := a.mergeAway(owner, kept, dup)
			resume(e, "1", "10", "Dana 2025.pdf", "Resume", "2025-03-01")
			assert.Equal(t, jobadder.LaterCounts{People: 1, CVs: 1}, a.later(tenant.ID, e))
			doc := cvNamed(t, kept, "Dana 2025.pdf")
			a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
			want := "Finance Manager"
			if theirs {
				require.Equal(t, "Accountant", given(getCandidate(t, a, owner, kept).CurrentTitle), "older than the history there now")
			} else {
				want = "Finance Lead"
				a.jobsOf(owner, getCandidate(t, a, owner, kept), job(want, "XYZ Berhad", "2025-02", nil, true))
			}

			a.undone(owner, id)
			a.countsNow(t, doc)
			got := getCandidate(t, a, owner, kept)
			assert.Equal(t, "Finance Manager", given(got.CurrentTitle))
			require.Len(t, got.Experience, 1)
			assert.Equal(t, want, given(got.Experience[0].Title))
		})
	}
}
