package app_test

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

// Whoever uploads a CV, any way (a drop box, Import, an Outlook attachment,
// a LinkedIn link: all are CV imports), is told in the bell once its profile
// is made, or the CV was added to the candidate it belongs to; whoever makes
// a job from a job description (dropped, or an email's attachment) is told
// too. Nobody else is, and those who turned the kind off are not.
func TestTheBellSaysWhenAProfileOrAJobIsMadeFromAFile(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t)
	conn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = conn.Close(ctx) }()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token, other := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	bala := a.createCandidate(other, map[string]any{"firstName": "Bala", "lastName": "Kumar", "email": "bala@example.com"})
	bell := func(tok string, kind api.NotificationKind) []api.Notification {
		var out api.NotificationList
		res := a.request(http.MethodGet, "/v1/notifications", tok, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&out)
		return kindsOf(out, kind)
	}

	var imp api.CvImport
	a.request(http.MethodPost, "/v1/cv-imports", token, map[string]any{"source": "linkedin"}).JSON(&imp)
	add := func(name string, data []byte) api.CvImportItem {
		res := a.upload("/v1/cv-imports/"+imp.Id+"/files", token, "", name, data)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var it api.CvImportItem
		res.JSON(&it)
		return it
	}
	fresh := add("Profile_Siti-Aisyah.pdf", minimalPDF)
	dup := add("Bala Kumar CV.pdf", pdfWith("Bala"))
	assert.Empty(t, bell(token, api.NotificationKindProfileCreated), "not while the CVs are read")

	text, profile := cvOf("Siti Aisyah binti Ahmad", "siti@example.com", "https://my.linkedin.com/in/siti-aisyah")
	readImported(t, a, conn, fresh.Id, text, profile)
	text, profile = cvOf("Bala Kumar", "BALA@example.com", "linkedin.com/in/bala")
	readImported(t, a, conn, dup.Id, text, profile)

	made := bell(token, api.NotificationKindProfileCreated)
	require.Len(t, made, 2)
	byTitle := map[string]api.Notification{}
	for _, n := range made {
		byTitle[n.Title] = n
		assert.True(t, n.New)
	}
	siti, ok := byTitle["Profile created: Siti Aisyah binti Ahmad"]
	require.True(t, ok, "%v", made)
	assert.Equal(t, "From Profile_Siti-Aisyah.pdf", siti.Detail)
	assert.Equal(t, "#/candidates/"+fresh.CandidateId.MustGet(), siti.Href)
	added, ok := byTitle["CV added to Bala Kumar's profile"]
	require.True(t, ok, "%v", made)
	assert.Equal(t, "#/candidates/"+bala.Id, added.Href)
	assert.Empty(t, bell(other, api.NotificationKindProfileCreated), "only whoever uploaded the CVs")

	// A job made from a job description; one made without is not said.
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Berhad"})
	var f api.JdFile
	a.upload("/v1/jd-files", token, "", "Finance Manager JD.txt", []byte(financeJD)).JSON(&f)
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager", "jdFileId": f.Id})
	a.createJob(token, map[string]any{"companyId": company.Id, "title": "Typed in by hand"})
	jobs := bell(token, api.NotificationKindJobCreated)
	require.Len(t, jobs, 1)
	assert.Equal(t, "Job created: Finance Manager", jobs[0].Title)
	assert.Equal(t, "From Finance Manager JD.txt", jobs[0].Detail)
	assert.Equal(t, "#/jobs/"+job.Id, jobs[0].Href)
	assert.Empty(t, bell(other, api.NotificationKindJobCreated))

	res := a.request(http.MethodPut, "/v1/notifications/settings", token, map[string]any{
		"morningEmail": false, "mutedKinds": []string{"profile_created", "job_created"},
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, bell(token, api.NotificationKindProfileCreated), "turned off")
	assert.Empty(t, bell(token, api.NotificationKindJobCreated), "turned off")
}
