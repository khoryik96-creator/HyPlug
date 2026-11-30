package app_test

// The work status new candidates start with (Settings, owners and admins):
// every new candidate whose upload, import or application gives none starts
// with it; candidates already in HyPlug keep theirs, a CV for one of them
// included. A screening call saves the status said on it.

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestNewCandidatesStartWithTheCompanysWorkStatus(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter)
	owner, admin, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	status := func(id string) *api.CandidateAvailability {
		var c api.Candidate
		res := a.request(http.MethodGet, "/v1/candidates/"+id, recruiter, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&c)
		if c.Availability.IsNull() || !c.Availability.IsSpecified() {
			return nil
		}
		v := c.Availability.MustGet()
		return &v
	}
	policies := func(token string) api.Policies {
		var p api.Policies
		res := a.request(http.MethodGet, "/v1/settings/policies", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&p)
		return p
	}
	looking, passive := api.CandidateAvailability("looking"), api.CandidateAvailability("passive")

	already := a.createCandidate(recruiter, map[string]any{"firstName": "Bala", "email": "bala@example.com"})
	assert.Nil(t, status(already.Id), "none until the company chooses one")
	assert.True(t, policies(recruiter).NewCandidateAvailability.IsNull(), "Unknown at first, and everyone may see it")

	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/settings/policies", recruiter,
		map[string]any{"emailSalaryVisibility": "salary_roles", "newCandidateAvailability": "looking"}).Status, "owners and admins only")
	res := a.request(http.MethodPut, "/v1/settings/policies", owner, map[string]any{"emailSalaryVisibility": "salary_roles", "newCandidateAvailability": "looking"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var saved api.Policies
	res.JSON(&saved)
	assert.Equal(t, looking, saved.NewCandidateAvailability.MustGet())
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = 'settings.policies_changed' AND changes ? 'newCandidateAvailability'`, tenant.ID).Scan(&audited))
	assert.Equal(t, 1, audited)

	assert.Nil(t, status(already.Id), "candidates already here keep theirs")
	added := a.createCandidate(recruiter, map[string]any{"firstName": "Siti"})
	assert.Equal(t, &looking, status(added.Id), "a new one starts with the company's")
	given := a.createCandidate(recruiter, map[string]any{"firstName": "Mei", "availability": "passive"})
	assert.Equal(t, &passive, status(given.Id), "one given (an Excel column) keeps its own")

	t.Run("an imported CV starts with it; a CV for someone already here leaves theirs alone", func(t *testing.T) {
		res := a.request(http.MethodPost, "/v1/cv-imports", recruiter, map[string]any{"source": "linkedin"})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var imp api.CvImport
		res.JSON(&imp)
		add := func(name string, data []byte) api.CvImportItem {
			res := a.upload("/v1/cv-imports/"+imp.Id+"/files", recruiter, "", name, data)
			require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
			var it api.CvImportItem
			res.JSON(&it)
			return it
		}
		fresh := add("Aina.pdf", pdfWith("Aina"))
		assert.Equal(t, &looking, status(fresh.CandidateId.MustGet()), "while it is read too")
		dup := add("Bala.pdf", pdfWith("Bala"))
		text, profile := cvOf("Aina Lee", "aina@example.com", "linkedin.com/in/aina-lee")
		readImported(t, a, conn, fresh.Id, text, profile)
		text, profile = cvOf("Bala Kumar", "bala@example.com", "linkedin.com/in/bala")
		readImported(t, a, conn, dup.Id, text, profile)

		got := a.cvImport(recruiter, imp.Id)
		for _, it := range got.Items {
			if it.Id == dup.Id {
				require.Equal(t, already.Id, it.CandidateId.MustGet(), "added to the one already here")
			}
		}
		assert.Equal(t, &looking, status(fresh.CandidateId.MustGet()))
		assert.Nil(t, status(already.Id), "the CV said nothing about their status: still none")
	})

	t.Run("left out of a change it stays; admins may change it; none again", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/settings/policies", owner, map[string]any{"emailSalaryVisibility": "everyone"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.Equal(t, looking, policies(owner).NewCandidateAvailability.MustGet())
		res = a.request(http.MethodPut, "/v1/settings/policies", admin, map[string]any{"emailSalaryVisibility": "everyone", "newCandidateAvailability": "passive"})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.Equal(t, &passive, status(a.createCandidate(recruiter, map[string]any{"firstName": "Raj"}).Id))
		res = a.request(http.MethodPut, "/v1/settings/policies", admin, map[string]any{"emailSalaryVisibility": "everyone", "newCandidateAvailability": nil})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		assert.True(t, policies(owner).NewCandidateAvailability.IsNull())
		assert.Nil(t, status(a.createCandidate(recruiter, map[string]any{"firstName": "Ali"}).Id))
		res = a.request(http.MethodPut, "/v1/settings/policies", admin, map[string]any{"emailSalaryVisibility": "everyone", "newCandidateAvailability": "busy"})
		assert.Equal(t, http.StatusBadRequest, res.Status, "only a work status")
	})
}

func TestAScreeningCallSavesTheWorkStatusSaid(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Siti"})
	path := "/v1/candidates/" + c.Id + "/screening-calls"

	res := a.request(http.MethodPost, path, recruiter, map[string]any{"version": c.Version, "availability": "passive", "notes": "Open to offers."})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var got api.ScreeningCallResult
	res.JSON(&got)
	assert.Equal(t, api.CandidateAvailability("passive"), got.Candidate.Availability.MustGet())
	assert.True(t, got.Candidate.AvailabilitySince.IsSpecified() && !got.Candidate.AvailabilitySince.IsNull(), "since today")

	res = a.request(http.MethodPost, path, sourcer, map[string]any{"version": got.Candidate.Version, "availability": "looking"})
	assert.Equal(t, http.StatusForbidden, res.Status, "a role that may not change status may not on a call either: %s", res.Body)
	res = a.request(http.MethodPost, path, recruiter, map[string]any{"version": got.Candidate.Version, "availability": nil})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&got)
	assert.True(t, got.Candidate.Availability.IsNull(), "Unknown again")
}
