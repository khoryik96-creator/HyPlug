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

	assert.Equal(t, http.StatusNoContent, del(sourcer, mine.Id).Status, "their own")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/job-leads/"+mine.Id, sourcer, nil).Status, "gone")
	assert.Equal(t, http.StatusNotFound, del(sourcer, mine.Id).Status)
	assert.Equal(t, http.StatusNoContent, del(admin, theirs.Id).Status, "an admin deletes another's")
	assert.Equal(t, http.StatusNoContent, del(admin, auto.Id).Status, "and one a source brought in")
	assert.Empty(t, a.jobLeads(admin, ""))
}
