package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// clientWithOpenJob is a made-up client and its open job as JobAdder writes
// them, the job described as text.
func clientWithOpenJob(text string) *jobaddertest.Export {
	e := jobaddertest.New()
	e.Detail("companies", "/companies/{companyId}", "/companies/501", "501", `{"companyId":501,"name":"Northwind Trading"}`)
	e.Detail("contacts", "/contacts/{contactId}", "/contacts/601", "601",
		`{"contactId":601,"firstName":"Mei","lastName":"Tan","email":"mei@northwind.example","position":"HR Director","company":{"companyId":501}}`)
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/701", "701", `{"jobId":701,"jobTitle":"SAP FICO Business Analyst","company":{"companyId":501},`+
		`"contact":{"contactId":601},"status":{"name":"Open","active":true},"jobDescription":"`+text+`","createdAt":"2023-06-01T00:00:00Z"}`)
	return e
}

// watchNow runs the hourly match watch now, and everything it starts.
func (w *countingAI) watchNow() {
	w.t.Helper()
	ctx := context.Background()
	for range 2 { // a job is read by meaning first, then checked in full
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE match_watch SET checked_at = now() - interval '2 hours' WHERE tenant_id = $1`, w.tenantID)
		require.NoError(w.t, err)
		_, err = w.a.modules.Matching.ScheduleWatch(ctx, w.tenantID)
		require.NoError(w.t, err)
		w.work()
	}
}

// Jobs made live from JobAdder (thousands at once), or changed by a later
// import, never each have the AI check their top possible candidates: they
// are noted as they read, and found for free. Once a person changes one's
// text, it is checked as any job.
func TestJobsMadeLiveFromJobAdderAreNotEachCheckedByTheAI(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	ai := newCountingAI(t, a, tenant.ID)
	dana := a.createCandidate(rec, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "SAP FICO Analyst"})
	withCV(t, a, ai.conn, rec, dana.Id, meiCV)
	a.request(http.MethodGet, "/v1/meaning/status", rec, nil)
	ai.work()
	_, err := testutil.Current.Admin.Exec(ctx, `DELETE FROM match_auto_profile WHERE tenant_id = $1`, tenant.ID) // her own check aside
	require.NoError(t, err)
	clear(ai.paid) // her own CV

	_, err = a.holdJobAdder(tenant.ID, clientWithOpenJob("Configure SAP FI and CO: general ledger, accounts payable."), false)
	require.NoError(t, err)
	a.releaseJobAdder(tenant.ID, false)
	jobID := adminText(t, `SELECT id FROM job_order WHERE tenant_id = $1`, tenant.ID)
	_, err = a.importJobAdder(tenant.ID, clientWithOpenJob("Configure SAP FI and CO: general ledger, accounts payable, asset accounting."), false)
	require.NoError(t, err)
	assert.Contains(t, adminText(t, `SELECT description FROM job_order WHERE id = $1`, jobID), "asset accounting", "a later import changed it")
	// The hourly check goes through jobs with an owner.
	res := a.request(http.MethodPut, "/v1/jobs/"+jobID+"/owner", owner, map[string]any{"ownerId": tenant.Users[api.RoleRecruiter].ID})
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	ai.watchNow()
	assert.Empty(t, ai.paid, "companies, contacts and jobs made live ask nothing: no industry pick, no top 20")
	list := suggestionsFor(t, a, rec, jobID)
	require.NotEmpty(t, list.Items, "her possible job all the same")
	assert.Equal(t, dana.Id, list.Items[0].CandidateId)
	assert.False(t, list.Items[0].Scope.IsSpecified(), "not checked by the AI")
	assert.Zero(t, autoCheck(t, a, owner).CheckedToday)

	var j api.JobOrder
	a.request(http.MethodGet, "/v1/jobs/"+jobID, rec, nil).JSON(&j)
	res = a.request(http.MethodPatch, "/v1/jobs/"+jobID, rec, map[string]any{"version": j.Version, "description": sapJobText})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	ai.watchNow()
	assert.Equal(t, map[api.JobKind]int{api.JobKindTalentRank: 1}, ai.paid, "a person changed its text: checked as any job")
}

// The whole of an account made live (companies, contacts, jobs, placements,
// invoices) and its people's notes brought in: nothing asked.
func TestAWholeJobAdderAccountMadeLiveAsksNoPaidAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	ai := newCountingAI(t, a, tenant.ID)
	_, err := a.importJobAdder(tenant.ID, jobAdderAccount(), false)
	require.NoError(t, err)
	require.NotEqual(t, "0|0|0|0|0", liveFromJobAdder(t, tenant.ID))
	brought := a.bringIn(rec, archivePerson(t, tenant.ID, "7"))
	require.NotZero(t, brought.NotesAdded, "no call summary is written from them")
	ai.watchNow()
	assert.Empty(t, ai.paid)
	assert.Zero(t, a.usedThisMonth(rec))
}
