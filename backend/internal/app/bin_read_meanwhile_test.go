package app_test

import (
	"net/http"
	"testing"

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
// once they are back: it is read again. One read before is not.
func TestACVReadWhileInTheBinCountsOnceTheyAreBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	id := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim"}).Id
	for _, name := range []string{"before.pdf", "meanwhile.pdf"} {
		require.Equal(t, http.StatusCreated, a.upload("/v1/candidates/"+id+"/documents", owner, "original", name, pdfWith(name)).Status)
	}
	before, meanwhile := cvNamed(t, id, "before.pdf"), cvNamed(t, id, "meanwhile.pdf")
	a.readSaying(t, before, "Accountant", "ABC Berhad", "2020-01")

	back := a.intoBin(owner, id)
	a.readSaying(t, meanwhile, "Finance Manager", "XYZ Berhad", "2025-02")
	back()
	assert.Empty(t, given(getCandidate(t, a, owner, id).CurrentTitle))
	assert.Equal(t, "0", adminText(t, `SELECT count(*) FROM job WHERE kind = 'document.parse_cv' AND status = 'pending' AND payload->>'documentId' = $1`, before))
	a.readAgainSaying(t, meanwhile, "Finance Manager", "XYZ Berhad", "2025-02")
	assert.Equal(t, "Finance Manager", given(getCandidate(t, a, owner, id).CurrentTitle))
}

// So does a duplicate's CV whose merge was settled while the one kept was there.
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
