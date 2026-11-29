package app_test

import (
	"context"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// appCategory is an application's recorded category ("" for none).
func appCategory(t *testing.T, id string) string {
	t.Helper()
	var c *string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT category FROM application WHERE id = $1`, id).Scan(&c))
	if c == nil {
		return ""
	}
	return *c
}

// An application or stage with no category (from before categories) is in
// its kind's standard category (keyed by the kind), not the kind's first:
// with the interview rounds reordered it still counts at "1st Interview",
// and that category cannot be taken away while it is there.
func TestNoCategoryIsTheKindsStandardOneHoweverTheyAreOrdered(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(recruiter, map[string]any{"name": "Maju"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Developer"})
	app := a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Siti"}).Id)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE application SET stage = 'interview', step = NULL, category = NULL WHERE id = $1`, app.Id)
	require.NoError(t, err) // as before categories

	cats := a.categories(owner)
	items := categoryItems(cats.Items)
	i := slices.IndexFunc(items, func(m map[string]any) bool { return m["key"] == "interview_2" })
	second := items[i]
	items = slices.Insert(slices.Delete(items, i, i+1), 3, second) // 2nd Interview first
	put := func(items []map[string]any) *response {
		return a.request(http.MethodPut, "/v1/stage-categories", owner, map[string]any{"version": cats.Version, "items": items})
	}
	res := put(items)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&cats)
	require.Equal(t, "interview_2", cats.Items[3].Key)

	day := func(d int) string { return time.Now().UTC().AddDate(0, 0, d).Format(time.DateOnly) }
	reached := map[string]int{}
	for _, f := range a.report(owner, "?from="+day(-1)+"&to="+day(1)).Funnel {
		reached[f.Category] = f.Reached
	}
	assert.Equal(t, 1, reached["interview"], "at 1st Interview, its kind's standard one, not the first in order")

	without := slices.DeleteFunc(categoryItems(cats.Items), func(m map[string]any) bool { return m["key"] == "interview" })
	res = put(without)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	e := res.Error()
	assert.Equal(t, api.ErrorCodeCATEGORYINUSE, e.Error.Code, "Siti is in it, with no category recorded")
	assert.EqualValues(t, 1, (*e.Error.Details)["applications"])

	// A job's stage with no category (saved before categories) uses it too.
	res = a.move(recruiter, app, map[string]any{"stage": "offer"}) // its version is unchanged
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	js := a.jobStages(recruiter, job.Id)
	res = a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/stages", recruiter, map[string]any{"version": js.Version,
		"steps": []map[string]any{{"label": "New", "stage": "applied"}, {"label": "Panel", "stage": "interview"}, {"label": "Offer", "stage": "offer"}}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	_, err = testutil.Current.Admin.Exec(context.Background(),
		`UPDATE job_stage_plan SET steps = (SELECT jsonb_agg(s - 'category') FROM jsonb_array_elements(steps) s) WHERE job_order_id = $1`, job.Id)
	require.NoError(t, err)
	res = put(without)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	e = res.Error()
	assert.EqualValues(t, 1, (*e.Error.Details)["stages"], "the Panel stage")
	assert.EqualValues(t, 0, (*e.Error.Details)["applications"])
}

// Editing a job's stages moves its open candidates' tags with them, in the
// same change: everyone's, those the person editing may not see too. It is
// not a move: no stage history.
func TestEditingAJobsStagesUpdatesItsCandidatesCategories(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(recruiter, map[string]any{"name": "Maju"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Developer"})
	js := a.jobStages(recruiter, job.Id)
	res := a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/stages", recruiter, map[string]any{"version": js.Version, "steps": []map[string]any{
		{"label": "New", "stage": "applied"}, {"label": "Tech test", "stage": "interview", "category": "interview"}, {"label": "Offer", "stage": "offer"}}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&js)
	tech := js.Steps[1]

	mine := a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Siti"}).Id)
	theirs := a.addToJob(owner, job.Id, a.createCandidate(owner, map[string]any{"firstName": "Wei"}).Id)
	closed := a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Nur"}).Id)
	for _, app := range []api.Application{mine, theirs} {
		res = a.move(owner, app, map[string]any{"stage": "interview", "step": tech.Key})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	res = a.move(recruiter, closed, map[string]any{"stage": "rejected", "reason": "failed_interview"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	require.Equal(t, "interview", appCategory(t, theirs.Id))
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter),
		"candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	require.Equal(t, http.StatusNotFound, a.request(http.MethodGet, "/v1/candidates/"+theirs.CandidateId, recruiter, nil).Status, "not theirs to see")
	var history int
	count := func() int {
		require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
			`SELECT count(*) FROM application_stage_change c JOIN application a ON a.id = c.application_id WHERE a.job_order_id = $1`, job.Id).Scan(&history))
		return history
	}
	before := count()

	steps := make([]map[string]any, len(js.Steps))
	for i, st := range js.Steps {
		steps[i] = map[string]any{"key": st.Key, "label": st.Label, "stage": st.Stage, "category": st.Category}
	}
	steps[1]["category"] = "interview_2" // the Tech test is the 2nd round now
	res = a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/stages", recruiter, map[string]any{"version": js.Version, "steps": steps})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "interview_2", appCategory(t, mine.Id))
	assert.Equal(t, "interview_2", appCategory(t, theirs.Id), "one they may not see too")
	assert.Empty(t, appCategory(t, closed.Id), "closed: none")
	assert.Equal(t, before, count(), "not a move: no stage history")
	assert.Contains(t, audited(t, tenant.ID, "job.stages_changed"), `{"source": "custom", "stages": 3, "templateId": null, "recategorized": 2}`)
}

// The update gives each open application from before categories the
// category it falls under (its stage's on the job, else its kind's
// standard one), so its first move records no change within one stage.
func TestTheUpdateGivesOldApplicationsTheirCategory(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(recruiter, map[string]any{"name": "Maju"})
	job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Developer"})
	js := a.jobStages(recruiter, job.Id)
	res := a.request(http.MethodPut, "/v1/jobs/"+job.Id+"/stages", recruiter, map[string]any{"version": js.Version, "steps": []map[string]any{
		{"label": "New", "stage": "applied"}, {"label": "Panel", "stage": "interview", "category": "interview_final"}, {"label": "Offer", "stage": "offer"}}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&js)
	panel, plain, closed := a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Siti"}).Id),
		a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Wei"}).Id),
		a.addToJob(recruiter, job.Id, a.createCandidate(recruiter, map[string]any{"firstName": "Nur"}).Id)

	ctx := context.Background()
	tx, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	for id, set := range map[string]string{panel.Id: `stage = 'interview', step = '` + js.Steps[1].Key + `'`, plain.Id: `stage = 'interview', step = NULL`, closed.Id: `stage = 'rejected', reason = 'failed_interview'`} {
		_, err := tx.Exec(ctx, `UPDATE application SET `+set+`, category = NULL WHERE id = $1`, id) // as before categories
		require.NoError(t, err)
	}
	var history, after int
	historyOf := `SELECT count(*) FROM application_stage_change c JOIN application a ON a.id = c.application_id WHERE a.job_order_id = $1`
	require.NoError(t, tx.QueryRow(ctx, historyOf, job.Id).Scan(&history))
	_, err = tx.Exec(ctx, migrationStatement(t, "00217_application_categories.sql", "WITH cats AS"))
	require.NoError(t, err)
	category := func(id string) *string {
		var c *string
		require.NoError(t, tx.QueryRow(ctx, `SELECT category FROM application WHERE id = $1`, id).Scan(&c))
		return c
	}
	require.NotNil(t, category(panel.Id))
	assert.Equal(t, "interview_final", *category(panel.Id), "its stage's on the job")
	require.NotNil(t, category(plain.Id))
	assert.Equal(t, "interview", *category(plain.Id), "its kind's standard one")
	assert.Nil(t, category(closed.Id), "closed: none")
	require.NoError(t, tx.QueryRow(ctx, historyOf, job.Id).Scan(&after))
	assert.Equal(t, history, after, "the update records no moves")

	// Its first move to the same stage and category records nothing.
	_, err = tx.Exec(ctx, `UPDATE application SET stage = 'interview', category = 'interview' WHERE id = $1`, plain.Id)
	require.NoError(t, err)
	require.NoError(t, tx.QueryRow(ctx, historyOf, job.Id).Scan(&after))
	assert.Equal(t, history, after, "no Interview-to-Interview change")
}
