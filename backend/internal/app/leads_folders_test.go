package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// The owner's ask (1.167.0, as CV Studio's Job Leads had): folders of job
// leads, made, renamed, shared and deleted like other folders; Job leads
// lists one folder's leads; only real leads of this agency go in, and
// deleting a folder leaves its leads.
func TestJobLeadFoldersHoldLeadsAndFilterJobLeads(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer, api.RoleRecruiter)
	me, colleague := tenant.Users[api.RoleSourcer], tenant.Users[api.RoleRecruiter]
	maju := a.saveLead(me.Token, map[string]any{"companyName": "Maju Foods Bhd", "title": "Finance Manager", "url": "https://my.jobstreet.com/job/81230001"})
	sinar := a.saveLead(me.Token, map[string]any{"companyName": "Sinar Kapital", "title": "Payroll Lead", "url": "https://www.linkedin.com/jobs/view/4055555557/"})
	a.saveLead(me.Token, map[string]any{"companyName": "Contoh Berhad", "title": "HR Business Partner"})

	f := a.folder(http.MethodPost, "/v1/folders", me.Token, map[string]any{"kind": "lead", "name": "Hot this week"}, http.StatusCreated)
	assert.Equal(t, api.FolderKind("lead"), f.Kind)
	got := a.folder(http.MethodPost, "/v1/folders/"+f.Id+"/items", me.Token, map[string]any{"itemIds": []string{maju.Id, sinar.Id}}, http.StatusOK)
	assert.Equal(t, 2, got.ItemCount)
	assert.ElementsMatch(t, []string{"Maju Foods Bhd", "Sinar Kapital"}, leadCompanies(a.jobLeads(me.Token, "?folder="+f.Id)))
	assert.Equal(t, []string{"Sinar Kapital"}, leadCompanies(a.jobLeads(me.Token, "?folder="+f.Id+"&site=linkedin")), "with the other filters")
	assert.Len(t, a.jobLeads(me.Token, ""), 3, "without a folder, every lead")

	res := a.request(http.MethodPost, "/v1/folders/"+f.Id+"/items", me.Token, map[string]any{"itemIds": []string{"cand_00000000000000000000000000"}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "a lead folder holds leads only: %s", res.Body)
	res = a.request(http.MethodPost, "/v1/folders/"+f.Id+"/items", me.Token, map[string]any{"itemIds": []string{"lead_00000000000000000000000000"}})
	assert.Equal(t, http.StatusNotFound, res.Status, "a made-up lead never goes in")
	elsewhere := testutil.Current.NewTenant(t, api.RoleSourcer)
	theirs := a.saveLead(elsewhere.Users[api.RoleSourcer].Token, map[string]any{"companyName": "Other Agency Client", "title": "Accountant"})
	got = a.folder(http.MethodPost, "/v1/folders/"+f.Id+"/items", me.Token, map[string]any{"itemIds": []string{maju.Id, theirs.Id}}, http.StatusOK)
	assert.Equal(t, 2, got.ItemCount, "nor another agency's lead")

	res = a.request(http.MethodGet, "/v1/job-leads?folder="+f.Id, colleague.Token, nil)
	assert.Equal(t, http.StatusNotFound, res.Status, "a folder not shared with them is not found")
	a.folder(http.MethodPut, "/v1/folders/"+f.Id+"/shares/"+colleague.ID, me.Token, nil, http.StatusOK)
	assert.Len(t, a.jobLeads(colleague.Token, "?folder="+f.Id), 2, "shared: they see its leads")

	companyFolder := a.folder(http.MethodPost, "/v1/folders", me.Token, map[string]any{"kind": "company", "name": "Targets"}, http.StatusCreated)
	res = a.request(http.MethodGet, "/v1/job-leads?folder="+companyFolder.Id, me.Token, nil)
	assert.Equal(t, http.StatusNotFound, res.Status, "a company folder does not filter leads")

	f = a.folders(me.Token, "lead")["Hot this week"]
	renamed := a.folder(http.MethodPatch, "/v1/folders/"+f.Id, me.Token, map[string]any{"name": "Pitch on Monday", "version": f.Version}, http.StatusOK)
	assert.Equal(t, "Pitch on Monday", renamed.Name)
	a.folder(http.MethodDelete, "/v1/folders/"+f.Id, me.Token, nil, http.StatusNoContent)
	assert.Empty(t, a.folders(me.Token, "lead"))
	require.Len(t, a.jobLeads(me.Token, ""), 3, "deleting a folder leaves its leads")
}
