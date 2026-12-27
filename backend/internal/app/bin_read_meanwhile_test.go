package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// intoBin puts a candidate in the Bin; back takes them out of it.
func (a *testApp) intoBin(token, candidateID string) (back func()) {
	a.t.Helper()
	res := a.bin(token, map[string]any{"kind": "candidate", "id": candidateID})
	require.Less(a.t, res.Status, 300, "%s", res.Body)
	return func() {
		a.t.Helper()
		entry := adminText(a.t, `SELECT id FROM bin_entry WHERE record_id = $1`, candidateID)
		res := a.request(http.MethodPost, "/v1/bin/"+entry+"/restore", token, nil)
		require.Equal(a.t, http.StatusNoContent, res.Status, "%s", res.Body)
	}
}

// A CV read while its candidate was in the Bin brings their profile up to date
// once they are back: it is read again. One read before is not: that would undo
// what a person corrected since.
func TestACVReadWhileInTheBinCountsOnceTheyAreBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim"}).Id
	uploaded := func(name string) string {
		require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+id+"/documents", owner, "original", name, pdfWith(name)).Status)
		return cvNamed(t, id, name)
	}
	before := uploaded("before.pdf")
	a.readSaying(t, before, "Accountant", "ABC Berhad", "2020-01")
	meanwhile := uploaded("meanwhile.pdf")

	require.Equal(t, "Accountant", given(getCandidate(t, a, owner, id).CurrentTitle))
	back := a.intoBin(owner, id)
	a.readSaying(t, meanwhile, "Finance Manager", "XYZ Berhad", "2025-02")
	back()
	assert.Equal(t, "Accountant", given(getCandidate(t, a, owner, id).CurrentTitle))
	assert.Equal(t, "0", adminText(t, `SELECT count(*) FROM job WHERE kind = 'document.parse_cv' AND status = 'pending' AND payload->>'documentId' = $1`, before))
	a.readAgainSaying(t, meanwhile, "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, id).CurrentTitle))
}

// A CV that counted before stays so, read again while its candidate was in the
// Bin: once they are back it does not overwrite what a person corrected.
func TestACVThatCountedIsNotReadAgainAfterTheBin(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim"}).Id
	require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+id+"/documents", owner, "original", "cv.pdf", pdfWith("cv")).Status)
	doc := cvNamed(t, id, "cv.pdf")
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
	a.jobsOf(owner, getCandidate(t, a, owner, id), job("Senior Accountant", "ABC Berhad", "2020-01", nil, true))
	require.Equal(t, http.StatusAccepted, a.request(http.MethodPost, "/v1/documents/"+doc+"/parse", owner, nil).Status)

	back := a.intoBin(owner, id)
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
	back()
	assert.Equal(t, "0", adminText(t, `SELECT count(*) FROM job WHERE kind = 'document.parse_cv' AND status = 'pending' AND payload->>'documentId' = $1`, doc))
	assert.Equal(t, "Senior Accountant", given(getCandidate(t, a, owner, id).Experience[0].Title))
}

// A reading that is being saved as its candidate comes back out of the Bin
// found nobody there: the restore waits for it, and has the CV read again.
func TestARestoreWaitsForAReadingBeingSaved(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim"}).Id
	require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+id+"/documents", owner, "original", "cv.pdf", pdfWith("cv")).Status)
	doc := cvNamed(t, id, "cv.pdf")
	a.readSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")

	saving, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = saving.Rollback(ctx) }()
	_, err = saving.Exec(ctx, `SELECT 1 FROM document WHERE id = $1 FOR UPDATE`, doc)
	require.NoError(t, err)
	back := a.intoBin(owner, id)
	_, err = saving.Exec(ctx, `UPDATE document_reading SET profile_use = 'hidden' WHERE document_id = $1`, doc)
	require.NoError(t, err)

	done := make(chan struct{})
	go func() { defer close(done); back() }()
	select {
	case <-done:
		assert.Fail(t, "restored beside the reading")
	case <-time.After(700 * time.Millisecond): // it waits
	}
	require.NoError(t, saving.Commit(ctx))
	<-done
	a.readAgainSaying(t, doc, "Accountant", "ABC Berhad", "2020-01")
}

// A duplicate's CV whose merge was settled while the one kept was in the Bin
// counts for them once they are back too.
func TestAMergeSettledWhileInTheBinCountsOnceTheyAreBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := people(dana, arif)
	_, err := a.importJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	kept := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	merge := a.mergeAway(owner, kept, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId)
	resume(e, "2", "20", "Arif 2025.pdf", "Resume", "2025-05-01")
	require.Equal(t, 1, a.later(tenant.ID, e).CVs)
	doc := cvNamed(t, kept, "Arif 2025.pdf")
	a.readSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")

	back := a.intoBin(owner, kept)
	a.settled(t, merge)
	a.readAgainSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	back()
	a.readAgainSaying(t, doc, "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, kept).CurrentTitle))
}
