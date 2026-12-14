package app_test

import (
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// stepKey is the key of a job's stage by its name.
func stepKey(t *testing.T, js api.JobStages, label string) string {
	t.Helper()
	for _, s := range js.Steps {
		if s.Label == label {
			return s.Key
		}
	}
	t.Fatalf("no stage %q in %v", label, labels(js.Steps))
	return ""
}

func (a *testApp) chooseTemplate(token, jobID, templateID string) api.JobStages {
	a.t.Helper()
	res := a.request(http.MethodPut, "/v1/jobs/"+jobID+"/stages", token, map[string]any{"version": 0, "templateId": templateID})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var js api.JobStages
	res.JSON(&js)
	return js
}

func (a *testApp) createTemplate(token, name string, steps []map[string]any) api.StageTemplate {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/stage-templates", token, map[string]any{"name": name, "steps": steps})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var out api.StageTemplate
	res.JSON(&out)
	return out
}

// A candidate on two jobs with different templates is moved, from the
// candidate's page (the same move endpoint), to each job's own stages: to
// Shortlisted, a second Screening stage, too. The stage history records the
// job's own stage of each move and names it as that job does, a move
// between two stages under the same category included.
func TestStageHistoryNamesEachJobsOwnStages(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	shortlist := a.createTemplate(admin, "Shortlist first", []map[string]any{
		{"label": "Applied", "stage": "applied"}, {"label": "Screening", "stage": "screening"}, {"label": "Shortlisted", "stage": "screening"},
		{"label": "Sent to client", "stage": "submitted"}, {"label": "Interview", "stage": "interview"}, {"label": "Offer", "stage": "offer"}, {"label": "Placed", "stage": "placed"},
	})
	tech := a.createTemplate(admin, "Tech hiring", techSteps)
	company := a.createCompany(recruiter, map[string]any{"name": "Maju"})
	auditor := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Auditor"})
	developer := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Developer"})
	onAuditor := a.chooseTemplate(recruiter, auditor.Id, shortlist.Id)
	onDeveloper := a.chooseTemplate(recruiter, developer.Id, tech.Id)

	siti := a.createCandidate(recruiter, map[string]any{"firstName": "Siti"})
	app := a.addToJob(recruiter, auditor.Id, siti.Id)
	for _, label := range []string{"Screening", "Shortlisted"} {
		res := a.move(recruiter, app, map[string]any{"stage": "screening", "step": stepKey(t, onAuditor, label)})
		require.Equal(t, http.StatusOK, res.Status, "%s: %s", label, res.Body)
		res.JSON(&app)
	}
	assert.Equal(t, stepKey(t, onAuditor, "Shortlisted"), app.Step.MustGet(), "at the template's own stage")
	other := a.addToJob(recruiter, developer.Id, siti.Id)
	res := a.move(recruiter, other, map[string]any{"stage": "screening", "step": stepKey(t, onDeveloper, "Phone screen")})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.move(recruiter, app, map[string]any{"stage": "screening", "step": stepKey(t, onDeveloper, "Phone screen")})
	assert.Equal(t, http.StatusBadRequest, res.Status, "another job's stage")

	standard := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": "Clerk"}) // no template: one stage per category
	onStandard := a.jobStages(recruiter, standard.Id)
	clerk := a.addToJob(recruiter, standard.Id, siti.Id)
	res = a.move(recruiter, clerk, map[string]any{"stage": "interview", "step": stepKey(t, onStandard, "2nd Interview")})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	var moves api.StageMoveList
	a.request(http.MethodGet, "/v1/pipeline/moves?candidateId="+siti.Id, recruiter, nil).JSON(&moves)
	type named struct{ job, from, to string }
	var got []named
	for _, m := range moves.Items {
		if m.FromStage.IsNull() {
			continue // added
		}
		got = append(got, named{m.JobTitle, m.FromStepName.GetOrEmpty(), m.ToStepName.GetOrEmpty()})
	}
	assert.Equal(t, []named{
		{"Clerk", "", "2nd Interview"},
		{"Developer", "", "Phone screen"},
		{"Auditor", "Screening", "Shortlisted"}, // the same category (Screening): recorded all the same
		{"Auditor", "", "Screening"},
	}, got)
}

// Jobs without a plan of their own have the company's default template's
// stages, and the stage history names them so: several such jobs, read at once.
func TestStageHistoryNamesTheDefaultTemplatesStages(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleAdmin, api.RoleRecruiter)
	admin, recruiter := tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPost, "/v1/stage-templates", admin, map[string]any{"name": "House way", "isDefault": true, "steps": []map[string]any{
		{"label": "Applied", "stage": "applied"}, {"label": "Called", "stage": "screening"}, {"label": "Vetted", "stage": "screening"},
		{"label": "Sent", "stage": "submitted"}, {"label": "Interview", "stage": "interview"}, {"label": "Offer", "stage": "offer"}, {"label": "Placed", "stage": "placed"},
	}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	company := a.createCompany(recruiter, map[string]any{"name": "Maju"})
	siti := a.createCandidate(recruiter, map[string]any{"firstName": "Siti"})
	for _, title := range []string{"Clerk", "Cashier"} {
		job := a.createJob(recruiter, map[string]any{"companyId": company.Id, "title": title})
		stages := a.jobStages(recruiter, job.Id)
		app := a.addToJob(recruiter, job.Id, siti.Id)
		for _, label := range []string{"Called", "Vetted"} {
			res := a.move(recruiter, app, map[string]any{"stage": "screening", "step": stepKey(t, stages, label)})
			require.Equal(t, http.StatusOK, res.Status, "%s: %s", label, res.Body)
			res.JSON(&app)
		}
	}
	var moves api.StageMoveList
	a.request(http.MethodGet, "/v1/pipeline/moves?candidateId="+siti.Id, recruiter, nil).JSON(&moves)
	var got []string
	for _, m := range moves.Items {
		if !m.FromStage.IsNull() {
			got = append(got, m.JobTitle+": "+m.FromStepName.GetOrEmpty()+" > "+m.ToStepName.GetOrEmpty())
		}
	}
	assert.Equal(t, []string{"Cashier: Called > Vetted", "Cashier:  > Called", "Clerk: Called > Vetted", "Clerk:  > Called"}, got)
}
