package app_test

// What the Word-like editor keeps follows the CV and the candidate: moved
// with a merged duplicate, gone when they are deleted for good, an edit kept
// of a CV with the salary only for those who may see salaries (in the
// database too), and a CV Studio run's copy dropped once the CV is replaced.

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestAMergedDuplicatesEditsGoWithIt(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	keep := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti@example.com"})
	dup := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	made, _ := a.formatCv(token, dup.Id, map[string]any{}, http.StatusCreated)
	a.openOffice(token, made.DocumentId)

	res := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var owner string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT candidate_id FROM office_edit WHERE document_id = $1`, made.DocumentId).Scan(&owner))
	assert.Equal(t, keep.Id, owner)
	assert.Equal(t, http.StatusOK, a.request(http.MethodPost, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", token, nil).Status)
}

func TestWhatTheEditorKeptGoesWithTheCandidate(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin)
	admin := tenant.Users[api.RoleAdmin].Token
	c := a.createCandidate(admin, map[string]any{"firstName": "Siti", "lastName": "Aisyah", "email": "siti@example.com"})
	made, _ := a.formatCv(admin, c.Id, map[string]any{"blind": true}, http.StatusCreated)
	_, editor := a.openOffice(admin, made.DocumentId)
	office.serve(simpleDocx(t, "Reach me at siti@example.com"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	require.JSONEq(t, `{"error":0}`, said)

	res := a.bin(admin, map[string]any{"kind": "candidate", "id": c.Id})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)
	var left int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM office_edit WHERE candidate_id = $1`, c.Id).Scan(&left))
	assert.Zero(t, left, "deleted for good: the kept edit (their email in it) goes too")
}

func TestAKeptEditOfASalaryCVIsForThoseWhoMaySeeSalaries(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	a := newTestApp(t, office.env())
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/candidates/"+c.Id+"/compensation", recruiter, map[string]any{
		"expectedVersion": 0, "currentSalary": map[string]any{"amount": "8500", "currency": "MYR", "period": "month"}, "expectedSalary": nil,
	}).Status)
	made, _ := a.formatCv(recruiter, c.Id, map[string]any{"includeSalary": true}, http.StatusCreated)
	a.openOffice(recruiter, made.DocumentId)

	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", recruiter, nil).Status)
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/formatted-cvs/"+made.DocumentId+"/office-edit", sourcer, nil).Status,
		"the row itself is not shown to them")
}

func TestACVStudioRunNoLongerSaysWhatACVEditedInWordDoes(t *testing.T) {
	t.Parallel()
	office := newFakeOffice(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn := aiConnection(t)
	a := newTestApp(t, matchingOn, office.env())
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	run := formattedForEditing(t, a, aiConn, token, c.Id, false, studioContent("Accountant with **audit** experience."))
	require.True(t, run.Editable)

	documentID := run.DocumentId.MustGet()
	_, editor := a.openOffice(token, documentID)
	office.serve(simpleDocx(t, "edited as a Word file"), http.StatusOK)
	_, said := a.callBack(editor, signed(t, officeSecret, ready(keyOf(editor), output(keyOf(editor)))))
	require.JSONEq(t, `{"error":0}`, said)

	res := a.request(http.MethodGet, "/v1/studio-cvs/"+run.Id+"/content", token, nil)
	assert.Equal(t, api.ErrorCodeSTUDIOCVNOTEDITABLE, res.Error().Error.Code)
	var kept bool
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT content IS NOT NULL FROM studio_cv WHERE id = $1`, run.Id).Scan(&kept))
	assert.False(t, kept, "what it said is not kept once the CV it made is gone")
}
