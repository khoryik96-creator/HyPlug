package app_test

import (
	"context"
	"net/http"
	"slices"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) addManyToJob(token, jobID string, candidateIDs ...string) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/jobs/"+jobID+"/applications/batch", token, map[string]any{"candidateIds": candidateIDs})
}

// "Add 3 to a job" (1.188.0): the chosen candidates go on the job at its
// first stage, as if added one by one; those already on it are skipped and
// the result says so, as it does for any the caller cannot see.
func TestPipelineAddsManyCandidatesToAJob(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer, api.RoleHiringManager)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	farid := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	nurul := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	aina := a.createCandidate(token, map[string]any{"firstName": "Aina", "lastName": "Rahim"})
	onIt := a.addToJob(token, job.Id, nurul.Id)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	stranger := a.createCandidate(other, map[string]any{"firstName": "Elsewhere"})

	res := a.addManyToJob(tenant.Users[api.RoleSourcer].Token, job.Id, farid.Id, nurul.Id, aina.Id, farid.Id, stranger.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var done api.ApplicationBatch
	res.JSON(&done)
	assert.Equal(t, []string{farid.Id, aina.Id}, done.Added, "in the order sent, each once")
	assert.Equal(t, []string{nurul.Id}, done.AlreadyOn, "already on the job: skipped")
	assert.Equal(t, []string{stranger.Id}, done.NotFound, "another company's candidate does not exist here")

	var list api.ApplicationList
	a.request(http.MethodGet, "/v1/jobs/"+job.Id+"/applications", token, nil).JSON(&list)
	require.Len(t, list.Items, 3)
	stages := map[string]api.Stage{}
	versions := map[string]int{}
	for _, app := range list.Items {
		stages[app.CandidateId], versions[app.CandidateId] = app.Stage, app.Version
	}
	assert.Equal(t, map[string]api.Stage{farid.Id: api.StageApplied, nurul.Id: api.StageApplied, aina.Id: api.StageApplied}, stages, "the first stage")
	assert.Equal(t, onIt.Version, versions[nurul.Id], "the one already on it is left as it was")

	var created int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'application.created'`, tenant.ID).Scan(&created))
	assert.Equal(t, 3, created, "each one added is recorded, as one added by hand")

	res = a.addManyToJob(token, job.Id, farid.Id, aina.Id)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&done)
	assert.Empty(t, done.Added)
	assert.Equal(t, []string{farid.Id, aina.Id}, done.AlreadyOn, "asked again: all skipped")

	extra := a.createCandidate(token, map[string]any{"firstName": "Lim"})
	for _, role := range []api.Role{api.RoleViewer, api.RoleHiringManager} {
		res = a.addManyToJob(tenant.Users[role].Token, job.Id, extra.Id)
		assert.Equal(t, http.StatusForbidden, res.Status, "%s may look, not add", role)
	}
	a.request(http.MethodGet, "/v1/jobs/"+job.Id+"/applications", token, nil).JSON(&list)
	assert.Len(t, list.Items, 3, "nobody added by those who may not")

	assert.Equal(t, http.StatusNotFound, a.addManyToJob(other, job.Id, stranger.Id).Status, "another company's job")
	assert.Equal(t, http.StatusBadRequest, a.addManyToJob(token, job.Id).Status, "nobody to add")
}

// Two people adding the same candidates to one job at the same moment, chosen
// in a different order: both get through (one adds each candidate, the other
// finds them on it), never one refused with a server error.
func TestPipelineAddManyAtOnceInAnyOrder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	tokens := []string{tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token}
	company := a.createCompany(tokens[0], map[string]any{"name": "Maju Foods Bhd"})
	var ids []string
	for range 24 {
		ids = append(ids, a.createCandidate(tokens[0], map[string]any{"firstName": "Nurul", "lastName": "Huda"}).Id)
	}
	backwards := slices.Clone(ids)
	slices.Reverse(backwards)
	for round := range 3 {
		job := a.createJob(tokens[0], map[string]any{"companyId": company.Id, "title": "Plant Accountant"})
		orders := [][]string{ids, backwards}
		results := make([]*response, len(orders))
		var wg sync.WaitGroup
		for i, order := range orders {
			wg.Add(1)
			go func() {
				defer wg.Done()
				results[i] = a.addManyToJob(tokens[i], job.Id, order...)
			}()
		}
		wg.Wait()
		added := 0
		for i, res := range results {
			require.Equal(t, http.StatusOK, res.Status, "round %d, adder %d: %s", round, i, res.Body)
			var done api.ApplicationBatch
			res.JSON(&done)
			assert.Len(t, done.Added, len(ids)-len(done.AlreadyOn), "everyone, added or on it already")
			added += len(done.Added)
			sent := orders[i]
			assert.True(t, slices.IsSortedFunc(done.Added, func(x, y string) int { return slices.Index(sent, x) - slices.Index(sent, y) }), "in the order sent")
		}
		assert.Equal(t, len(ids), added, "round %d: each added once", round)
	}
}
