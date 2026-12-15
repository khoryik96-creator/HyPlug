package app_test

// Bulk Bring into HyPlug (1.205.0) with JobAdder's own duplicates in one
// batch, and a batch whose job fails for good. Made-up data only.

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) batchNow(token, id string) api.JobadderBringBatch {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/jobadder/bring-batches/"+id, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var b api.JobadderBringBatch
	res.JSON(&b)
	return b
}

func TestABulkBringInOfJobAddersDuplicatesMakesOneCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, twiceInJobAdder(), false)
	require.NoError(t, err)
	ids := []string{archivePerson(t, tenant.ID, "21"), archivePerson(t, tenant.ID, "22"), archivePerson(t, tenant.ID, "23"), archivePerson(t, tenant.ID, "24")}

	b := a.bringBatch(recruiter, map[string]any{"personIds": ids}, http.StatusAccepted)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	done := a.batchNow(recruiter, b.Id)
	assert.Equal(t, api.JobadderBringBatchStatus("done"), done.Status)
	assert.Equal(t, [3]int{2, 2, 0}, [3]int{done.Made, done.Joined, done.Refused}, "Nurul once (her other two records join her), Kamal on his own")
	require.Len(t, done.Results, 4)
	nurul := done.Results[0].CandidateId.MustGet()
	assert.Equal(t, nurul, done.Results[1].CandidateId.MustGet())
	assert.Equal(t, nurul, done.Results[2].CandidateId.MustGet())
	assert.NotEqual(t, nurul, done.Results[3].CandidateId.MustGet())
	assert.Equal(t, "2", adminText(t, `SELECT count(*)::text FROM candidate WHERE tenant_id = $1`, tenant.ID))
}

func TestABulkBringInWhoseJobFailsForGoodSaysSo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, syntheticJobAdder(), false)
	require.NoError(t, err)
	b := a.bringBatch(recruiter, map[string]any{"personIds": []string{archivePerson(t, tenant.ID, "7")}}, http.StatusAccepted)

	worker, err := app.NewWorker(a.deps, a.modules)
	require.NoError(t, err)
	dead := worker.OnDead[api.JobKindJobadderBringBatch]
	require.NotNil(t, dead, "the worker ends a batch whose job failed for good")
	payload, err := json.Marshal(api.JobadderBringBatchJob{BatchId: b.Id})
	require.NoError(t, err)
	require.NoError(t, database.InTx(t.Context(), a.deps.Pool, authz.System(tenant.ID), func(tx pgx.Tx) error {
		return dead(t.Context(), tx, jobqueue.Job{TenantID: tenant.ID, Kind: api.JobKindJobadderBringBatch, Payload: payload})
	}))
	got := a.batchNow(recruiter, b.Id)
	assert.Equal(t, api.JobadderBringBatchStatus("failed"), got.Status, "its page stops waiting")
	assert.Contains(t, got.Error.MustGet(), "the rest were not")
}
