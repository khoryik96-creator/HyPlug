package app_test

// An edit saved on the page keeps what the CV was (blind, the candidate's
// LinkedIn checked too), a laid-out file that cannot be read is said plainly,
// and what a run kept goes when the candidate is deleted for good.

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestABlindCVEditedOnThePageStaysBlindAndIsCheckedForLinkedIn(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "linkedinUrl": "https://www.linkedin.com/in/siti-aisyah-123/"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, true, studioContent("Accountant with audit experience."))
	edit := studioContent("Accountant who led audits.")

	res := a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	job := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	var payload api.CvRenderStudioJob
	require.NoError(t, json.Unmarshal(job.Payload, &payload))
	assert.Equal(t, "https://www.linkedin.com/in/siti-aisyah-123", payload.Identity.MustGet().Linkedin, "the worker sweeps for it")
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, "See linkedin.com/in/Siti-Aisyah-123"), ""))
	got := a.studioContent(token, run.Id)
	assert.Equal(t, 1, got.Version, "not saved")
	assert.Contains(t, got.Error.MustGet(), "LinkedIn")

	res = a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": edit, "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	job = claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, simpleDocx(t, "Candidate | Accountant who led audits."), ""))
	saved := a.studioContent(token, run.Id)
	require.Equal(t, 2, saved.Version)
	var blind bool
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT blind FROM formatted_cv WHERE document_id = $1`, saved.DocumentId).Scan(&blind))
	assert.True(t, blind, "the new file is a blind CV like the one it replaced")
}

func TestALaidOutFileThatCannotBeReadIsSaidPlainly(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, true, studioContent("Accountant with audit experience."))
	res := a.request(http.MethodPut, "/v1/studio-cvs/"+run.Id+"/content", token, map[string]any{"version": 1, "cv": studioContent("Accountant."), "bulletLevels": []any{}})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	job := claimAIJobWhere(t, aiConn, "studioCvId", run.Id)
	answerAIJob(t, a, aiConn, job, api.JobKindCvStudioRendered, rendered(t, job, []byte("PK but not a zip at all"), ""))
	got := a.studioContent(token, run.Id)
	assert.False(t, got.Saving, "not tried again and again until it is given up")
	assert.Contains(t, got.Error.MustGet(), "could not be read")
}

func TestWhatACVStudioRunKeptGoesWithTheCandidate(t *testing.T) {
	t.Parallel()
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn)
	c := a.createCandidate(admin, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	run := formattedForEditing(t, a, aiConn, admin, c.Id, false, studioContent("Accountant with audit experience."))

	res := a.bin(admin, map[string]any{"kind": "candidate", "id": c.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)
	var left int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM studio_cv WHERE id = $1`, run.Id).Scan(&left))
	assert.Zero(t, left, "deleted for good: what their CV said goes too")
}
