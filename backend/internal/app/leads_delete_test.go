package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Deleting job leads (1.181.0), the owner's "all the respective users ought
// to be able to delete the job leads they save": whoever saved a lead may
// delete it; another's, or one a source brought in, only an owner or admin.
func TestJobLeadsAreDeletedByWhoeverSavedThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	admin, recruiter, sourcer := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	viewer := tenant.Users[api.RoleViewer].Token
	del := func(token, id string) *response { return a.request(http.MethodDelete, "/v1/job-leads/"+id, token, nil) }

	mine := a.saveLead(sourcer, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager"})
	assert.Equal(t, tenant.Users[api.RoleSourcer].ID, *mine.SavedBy, "who saved it")
	theirs := a.saveLead(recruiter, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant"})
	auto := a.saveLead(admin, map[string]any{"companyName": "Feed Co", "title": "Clerk"})
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job_lead SET created_by = 'system' WHERE id = $1`, auto.Id)
	require.NoError(t, err)

	assert.Equal(t, http.StatusForbidden, del(viewer, mine.Id).Status, "leads:manage")
	res := del(sourcer, theirs.Id)
	require.Equal(t, http.StatusForbidden, res.Status, "another's lead: %s", res.Body)
	assert.Equal(t, api.ErrorCodeFORBIDDEN, res.Error().Error.Code)
	assert.Equal(t, http.StatusForbidden, del(sourcer, auto.Id).Status, "one a source brought in")

	res = del(sourcer, mine.Id)
	require.Equal(t, http.StatusOK, res.Status, "their own: %s", res.Body)
	var done api.LeadDeleted
	res.JSON(&done)
	assert.Equal(t, api.LeadDeleted{Deleted: 1, Kept: 0}, done)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/job-leads/"+mine.Id, sourcer, nil).Status, "gone")
	assert.Equal(t, http.StatusNotFound, del(sourcer, mine.Id).Status)
	assert.Equal(t, http.StatusOK, del(admin, theirs.Id).Status, "an admin deletes another's")
	assert.Equal(t, http.StatusOK, del(admin, auto.Id).Status, "and one a source brought in")
	assert.Empty(t, a.jobLeads(admin, ""))
}

// Review of 1.181.0 (1.182.1): a deleted lead leaves every folder it was in;
// the same job's open copies on other sites go with it when the caller may
// delete them, and those another person saved stay (and are counted).
func TestDeletingALeadTakesItsCopiesAndFolderPlaces(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	linkedin := a.saveLead(sourcer, map[string]any{"companyName": "Maju Foods", "title": "Finance Manager", "url": "https://www.linkedin.com/jobs/view/4300000101/"})
	jobstreet := a.saveLead(sourcer, map[string]any{"companyName": "Maju Foods Sdn. Bhd.", "title": "Finance  manager", "url": "https://my.jobstreet.com/job/81300101"})
	theirs := a.saveLead(recruiter, map[string]any{"companyName": "Maju Foods Bhd", "title": "Finance Manager", "url": "https://my.jobstreet.com/job/81300102"})
	other := a.saveLead(sourcer, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant"})
	f := a.folder(http.MethodPost, "/v1/folders", sourcer, map[string]any{"kind": "lead", "name": "Hot"}, http.StatusCreated)
	a.folder(http.MethodPost, "/v1/folders/"+f.Id+"/items", sourcer, map[string]any{"itemIds": []string{linkedin.Id, jobstreet.Id, other.Id}}, http.StatusOK)

	res := a.request(http.MethodDelete, "/v1/job-leads/"+linkedin.Id, sourcer, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var done api.LeadDeleted
	res.JSON(&done)
	assert.Equal(t, api.LeadDeleted{Deleted: 2, Kept: 1}, done, "its copy the sourcer saved goes too; the recruiter's stays")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/job-leads/"+jobstreet.Id, sourcer, nil).Status)
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/job-leads/"+theirs.Id, sourcer, nil).Status)
	assert.Equal(t, 1, a.folders(sourcer, "lead")["Hot"].ItemCount, "the folder counts only what is left")
}
