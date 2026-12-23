package app_test

import (
	"net/http"
	"slices"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) importAIUse(token string, files int) api.CvImportAiUse {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/cv-imports/ai-use?files="+strconv.Itoa(files), token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.CvImportAiUse
	res.JSON(&out)
	return out
}

// Very many CVs dropped on Import profiles at once: HyPlug says about how
// much of the month's AI they take, and asks when that is more than a
// quarter of what is left. Small uploads see no question.
func TestVeryManyCVsAtOnceAreAskedAboutFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	rec := tenant.Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/cv-imports/ai-use?files=5", tenant.Users[api.RoleViewer].Token, nil).Status)

	few := a.importAIUse(rec, 5)
	assert.False(t, few.Ask)
	assert.Positive(t, few.Tokens)
	many := a.importAIUse(rec, 200) // about 680,000 of the 1,000,000 left
	assert.True(t, many.Ask)
	assert.InDelta(t, 68, many.PercentOfLeft, 5)
	assert.InDelta(t, 68, many.PercentOfMonth.MustGet(), 5)
	usedEarlier(t, tenant.ID, "assistant", "ask_made_up", 990_000, 0, time.Now())
	assert.False(t, a.importAIUse(rec, 5).Ask, "small uploads see no question, whatever is left")
	many = a.importAIUse(rec, 30)
	assert.True(t, many.Ask)
	assert.Equal(t, 100, many.PercentOfLeft, "more than all of it")

	off := newTestApp(t)
	assert.False(t, off.importAIUse(rec, 5_000).Ask, "no AI: nothing to ask")
}

// "Read by the free rules": the whole import's CVs are read without the AI,
// and none waits for the new-CV check. Without it they are read with the AI,
// as before.
func TestCVsImportedWithTheFreeRulesAskNoPaidAI(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(rec, map[string]any{"name": "Contoh Logistik"})
	a.createJob(rec, map[string]any{"companyId": company.Id, "title": "SAP FICO Business Analyst", "description": sapJobText})
	ai := newCountingAI(t, a, tenant.ID)
	ai.work()
	clear(ai.paid) // the industry of the company just added
	start := func(body map[string]any, file string) {
		t.Helper()
		res := a.request(http.MethodPost, "/v1/cv-imports", rec, body)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var imp api.CvImport
		res.JSON(&imp)
		res = a.upload("/v1/cv-imports/"+imp.Id+"/files", rec, "", file, append(slices.Clone(minimalPDF), "% "+file...)) // another file each time
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	start(map[string]any{"source": "referral", "freeRules": true}, "dana.pdf")
	ai.work()
	assert.Equal(t, 1, ai.done[api.JobKindDocumentParseCv])
	assert.Empty(t, ai.paid)
	profiles, _ := waitingProfiles(t, tenant.ID)
	assert.Zero(t, profiles)
	start(map[string]any{"source": "referral"}, "arif.pdf")
	ai.work()
	assert.Equal(t, map[api.JobKind]int{api.JobKindDocumentParseCv: 1}, ai.paid)
}

// People brought in by the thousand never make anyone wait: a CV uploaded
// after them is read before them, text, details and search by meaning.
func TestAnUploadIsReadBeforeThoseAnImportQueued(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	_, err := a.importJobAdder(tenant.ID, fivePeople(), false)
	require.NoError(t, err)
	a.readArchiveCVs(owner, map[string]any{})
	a.bringBatch(rec, map[string]any{"matching": map[string]any{"show": "all"}}, http.StatusAccepted)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	own := a.createCandidate(rec, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	res := a.upload("/v1/candidates/"+own.Id+"/documents", rec, "original", "dana.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	assert.Equal(t, "document.extract_text of the upload", adminText(t, `SELECT j.kind || CASE WHEN d.candidate_id = $2 THEN ' of the upload' ELSE ' of an import' END
		FROM job j LEFT JOIN document d ON d.id = j.payload->>'documentId'
		WHERE j.tenant_id = $1 AND j.queue = 'ai' AND j.status = 'pending' ORDER BY j.priority, j.run_after, j.id LIMIT 1`, tenant.ID, own.Id))
	assert.Equal(t, "9|9", adminText(t, `SELECT min(j.priority) || '|' || max(j.priority) FROM job j LEFT JOIN document d ON d.id = j.payload->>'documentId'
		WHERE j.tenant_id = $1 AND j.queue = 'ai' AND j.status = 'pending' AND d.candidate_id IS DISTINCT FROM $2`, tenant.ID, own.Id),
		"everything the import queued comes after")
}
