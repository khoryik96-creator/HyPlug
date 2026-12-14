package app_test

// JobAdder's records follow what happens in HyPlug (1.196.0): a client with
// JobAdder placements stays out of the Bin (deleting its jobs would delete
// them), a candidate brought in and then deleted for good takes the
// archive's record of them along (a later import does not bring them back),
// a merge moves the archive's link to the candidate kept (and an undo moves
// it back), and a JobAdder placement's salary shown leaves no line about no
// one in "Who was shown a salary".

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) archivePage(token, id string) (api.JobadderPerson, int) {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/people/"+id, token, nil)
	var p api.JobadderPerson
	if res.Status == http.StatusOK {
		res.JSON(&p)
	}
	return p, res.Status
}

func (a *testApp) bringIn(token, id string) api.JobadderBrought {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/jobadder/people/"+id+"/bring", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var b api.JobadderBrought
	res.JSON(&b)
	return b
}

func TestAClientWithJobAdderPlacementsIsKeptOutOfTheBin(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	tiga := recordTarget(t, tenant.ID, "companies", "503") // its job 702 has two JobAdder placements

	var check api.BinCheck
	res := a.request(http.MethodGet, "/v1/bin/check?kind=company&id="+tiga, admin, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&check)
	assert.Equal(t, "It has 2 placements: placements and their invoices are kept, so it cannot be deleted.", check.Blocked.MustGet())
	res = a.bin(admin, map[string]any{"kind": "company", "id": tiga})
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeBINBLOCKED, res.Error().Error.Code)

	// Its jobs moved to another company first, they and their placements stay.
	delima := recordTarget(t, tenant.ID, "companies", "504")
	res = a.bin(admin, map[string]any{"kind": "company", "id": tiga, "moveTo": delima})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)
	assert.Equal(t, 3, tables(t, tenant.ID)["placement"], "every JobAdder placement is kept")
	assert.Equal(t, delima, adminText(t, `SELECT company_id FROM job_order WHERE id = $1`, recordTarget(t, tenant.ID, "jobs", "702")))
}

func TestACandidateBroughtInFromJobAdderAndDeletedForGoodIsNotFoundThereAgain(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	aina := archivePerson(t, tenant.ID, "7")
	keys := adminText(t, `SELECT string_agg(storage_key, ',') FROM jobadder_file WHERE tenant_id = $1`, tenant.ID)
	require.NotEmpty(t, keys)
	brought := a.bringIn(admin, aina)

	res := a.bin(admin, map[string]any{"kind": "candidate", "id": brought.CandidateId})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)

	assert.Empty(t, a.searchArchive(admin, "aina").Items, "not found in the archive again")
	_, status := a.archivePage(admin, aina)
	assert.Equal(t, http.StatusNotFound, status)
	assert.Equal(t, "{}||true", adminText(t, `SELECT record || '|' || first_name || last_name || coalesce(email, '') || '|' || (erased_at IS NOT NULL)
		FROM jobadder_person WHERE id = $1`, aina), "her record is emptied; the row stays, so a later import knows")
	gone := map[string]int{}
	for _, table := range []string{"jobadder_person_compensation", "jobadder_note", "jobadder_note_person", "jobadder_file"} {
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, "SELECT count(*) FROM "+table+" WHERE tenant_id = $1", tenant.ID).Scan(&n))
		gone[table] = n
	}
	assert.Equal(t, map[string]int{"jobadder_person_compensation": 0, "jobadder_note": 0, "jobadder_note_person": 0, "jobadder_file": 0}, gone,
		"her pay, the note about her alone and every file of hers went with her")
	for _, key := range splitKeys(keys) {
		_, err := a.deps.Files.Open(key)
		assert.Error(t, err, "the stored file %s is removed", key)
	}
	// Her JobAdder placement stays (placements and invoices are kept), under
	// the name JobAdder gave, with no record to open.
	placed := a.placementsOf(admin)[recordTarget(t, tenant.ID, "placements", "801")]
	assert.Equal(t, "Aina Rahman", placed.CandidateName)
	assert.True(t, placed.JobadderPersonId.IsNull() || !placed.JobadderPersonId.IsSpecified())
	assert.True(t, placed.CandidateId.IsNull())

	// The same export again: she is left out.
	again, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	assert.Equal(t, 1, again.People.Erased)
	assert.Zero(t, again.People.WithPay, "her pay is not kept again: not counted as kept apart")
	assert.Zero(t, again.People.Added+again.People.Updated+again.Notes.Added+again.Files.Added)
	assert.Empty(t, a.searchArchive(admin, "aina").Items)
	assert.Equal(t, "{}", adminText(t, `SELECT record FROM jobadder_person WHERE id = $1`, aina))
}

func splitKeys(s string) []string {
	var out []string
	start := 0
	for i := 0; i <= len(s); i++ {
		if i == len(s) || s[i] == ',' {
			out = append(out, s[start:i])
			start = i + 1
		}
	}
	return out
}

func TestAMergeTakesTheJobAdderRecordToTheCandidateKeptAndAnUndoBringsItBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	aina := archivePerson(t, tenant.ID, "7")
	dup := a.bringIn(admin, aina).CandidateId
	keep := a.createCandidate(admin, map[string]any{"firstName": "Aina", "lastName": "Rahman", "email": "aina.rahman." + tenant.ID + "@mail.test"})

	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", admin, map[string]any{"duplicateId": dup, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	page, _ := a.archivePage(admin, aina)
	assert.Equal(t, keep.Id, page.CandidateId.MustGet(), "the archive opens the candidate kept")
	placement := recordTarget(t, tenant.ID, "placements", "801")
	assert.Equal(t, keep.Id, a.placementsOf(admin)[placement].CandidateId.MustGet(), "so does her JobAdder placement")
	assert.Empty(t, a.searchArchive(admin, "aina").Items, "still brought in")

	merges := a.merges(admin, keep.Id)
	require.Len(t, merges, 1)
	res = a.undoMerge(admin, merges[0].Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	page, _ = a.archivePage(admin, aina)
	assert.Equal(t, dup, page.CandidateId.MustGet(), "back with the candidate she was brought in as")
}

func TestAJobAdderPlacementsSalaryShownLeavesNoLineAboutNoOne(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)

	res := a.request(http.MethodGet, "/v1/placements?includeSalary=true", admin, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), `"120000.00"`, "the JobAdder salary is shown")
	assert.Equal(t, "0", adminText(t, `SELECT count(*)::text FROM salary_view WHERE tenant_id = $1 AND (candidate_id = '' OR '' = ANY(candidate_ids))`, tenant.ID),
		"no line for a candidate who is not in HyPlug")
}
