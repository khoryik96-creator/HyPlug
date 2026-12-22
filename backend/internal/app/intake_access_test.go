package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A role with Import CVs (intake:create) and not See dropdowns and fields
// (settings:read) imports a CV: the web app cannot read the company's
// sources then, and sends HyPlug's own (from WhatsApp, a LinkedIn message
// or profile, Outlook, or a file dropped on Bola), which are taken even
// when the company deleted them from its list. Without Import CVs it is
// refused, naming that permission.
func TestImportingCVsNeedsNoAccessToTheCompanysDropdowns(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	defaults := authz.PermissionsForRole(api.RoleRecruiter)
	role := func(version int, perms []api.Permission) {
		t.Helper()
		a.setRole(owner, "recruiter", map[string]any{"version": version, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	}

	// The company keeps two sources of its own; HyPlug's are deleted from its list.
	res := a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_source", owner, map[string]any{
		"options": []map[string]any{{"label": "WhatsApp"}, {"label": "Walk-in"}}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	role(0, without(defaults, api.PermissionSettingsRead))
	refusedFor(t, a.request(http.MethodGet, "/v1/settings/fields", recruiter, nil), api.PermissionSettingsRead, "the lists stay closed to it")
	for i, source := range []string{"direct", "linkedin"} {
		res = a.request(http.MethodPost, "/v1/cv-imports", recruiter, map[string]any{"source": source})
		require.Equal(t, http.StatusCreated, res.Status, "%s: %s", source, res.Body)
		var imp api.CvImport
		res.JSON(&imp)
		item := itemOf(t, a.upload("/v1/cv-imports/"+imp.Id+"/files", recruiter, "", "Dana Lim.pdf", pdfWith("Dana Lim "+source)))
		assert.Equal(t, api.CvImportItemStatusReading, item.Status, "file %d is taken and read", i)
	}

	role(1, without(defaults, api.PermissionIntakeCreate))
	refusedFor(t, a.request(http.MethodPost, "/v1/cv-imports", recruiter, map[string]any{"source": "direct"}), api.PermissionIntakeCreate, "no Import CVs")
}
