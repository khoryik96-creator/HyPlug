package app_test

// JobAdder's job applications (1.285.0): each is on its live job once its
// person is in HyPlug, under JobAdder's own steps and dates, by whichever
// comes last; it moves on as it does there until someone here moves it, and
// nothing is sent, scored or chased for it. Made-up people and jobs only.

import (
	"fmt"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder/jobaddertest"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Statuses as JobAdder sends them.
const (
	jaApplied   = `"name":"Applied","active":true,"default":true`
	jaInterview = `"name":"Client Interview 1","active":true,"workflow":{"stage":"Client Interview"}`
	jaOffered   = `"name":"Offered","active":true,"workflow":{"stage":"Offer"}`
	jaPlaced    = `"name":"Placed PERM","active":false,"workflow":{"stage":"Filled by Us"}`
	jaSkills    = `"name":"Unsuccessful - Skills","active":false,"rejected":true`
	jaWithdrew  = `"name":"Withdrew application","active":false`
)

// jobsThere adds a client and some jobs to e: open ones, and one closed (72).
func jobsThere(e *jobaddertest.Export) *jobaddertest.Export {
	e.Detail("companies", "/companies/{companyId}", "/companies/5", "5", `{"companyId":5,"name":"Contoh Foods Sdn Bhd"}`)
	for id, more := range map[string]string{"70": `"jobTitle":"Finance Manager","status":{"name":"Open","active":true}`,
		"71": `"jobTitle":"Accountant","status":{"name":"Open","active":true}`, "72": `"jobTitle":"Clerk","status":{"name":"Closed - Filled","active":false}`} {
		e.Detail("jobs", "/jobs/{jobId}", "/jobs/"+id, id, `{"jobId":`+id+`,"company":{"companyId":5},"createdAt":"2024-01-02T00:00:00Z",`+more+`}`)
	}
	return e
}

// applied adds an application: person on job ("" for none, only a job ad) at
// status, added and last changed on these days; more: other members.
func applied(e *jobaddertest.Export, id, person, job, status, added, changed, more string) {
	on := `"jobAd":{"adId":9,"title":"Finance people"}`
	if job != "" {
		on = `"job":{"jobId":` + job + `,"company":{"companyId":5,"name":"Contoh Foods Sdn Bhd"}}`
	}
	e.Detail("applications", "/applications/{applicationId}", "/applications/"+id, id, fmt.Sprintf(
		`{"applicationId":%s,"jobTitle":"As advertised","candidate":{"candidateId":%s},%s,"status":{%s},"createdAt":"%sT03:00:00Z","updatedAt":"%sT03:00:00Z"%s}`,
		id, person, on, status, added, changed, more))
}

// applicationsOf imports e and says what of it were applications.
func (a *testApp) applicationsOf(tenantID string, e *jobaddertest.Export) jobadder.ApplicationCounts {
	a.t.Helper()
	counts, err := a.importJobAdder(tenantID, e, false)
	require.NoError(a.t, err)
	return counts.Applications
}

// board is who is on a job, by name: their stage, the job's name of their step and the days they were added and got there.
func (a *testApp) board(token, jobID string) map[string]string {
	a.t.Helper()
	names := map[string]string{}
	for _, s := range a.jobStages(token, jobID).Steps {
		names[s.Key] = s.Label
	}
	res := a.request(http.MethodGet, "/v1/jobs/"+jobID+"/applications", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.ApplicationList
	res.JSON(&list)
	out := map[string]string{}
	for _, x := range list.Items {
		at := names[given(x.Step)]
		if at == "" {
			at = given(x.ReasonNote)
		}
		out[x.CandidateName] = fmt.Sprintf("%s: %s, %s to %s", x.Stage, at, x.CreatedAt.UTC().Format(time.DateOnly), x.StageChangedAt.UTC().Format(time.DateOnly))
	}
	return out
}

func TestJobAddersApplicationsGoOnTheirJobsAsPeopleAreBroughtIn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	ai := newCountingAI(t, a, tenant.ID)
	res := a.request(http.MethodPost, "/v1/webhooks", owner, map[string]any{"url": "https://hooks.example.test/hyplug", "events": []string{"application.created", "application.moved"}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	e := jobsThere(people(dana, arif))
	resume(e, "1", "10", "Dana 2024.pdf", "Resume", "2024-05-01")
	e.Detail("jobs", "/jobs/{jobId}", "/jobs/79", "79", `{"jobId":79,"jobTitle":"No one's","status":{"name":"Open","active":true}}`)
	applied(e, "1", "1", "70", jaInterview, "2024-02-01", "2024-03-05", `,"manual":false,"source":"LinkedIn- applicants"`)
	applied(e, "2", "1", "72", jaPlaced, "2023-02-01", "2023-06-05", `,"manual":true,"source":"Database"`)
	applied(e, "3", "2", "70", jaSkills, "2024-02-02", "2024-02-20", "")
	applied(e, "4", "2", "71", jaWithdrew, "2024-02-03", "2024-02-21", "")
	applied(e, "5", "2", "", jaApplied, "2024-02-04", "2024-02-04", "")
	applied(e, "6", "1", "79", jaApplied, "2024-02-05", "2024-02-05", "")
	applied(e, "7", "99", "70", jaApplied, "2024-02-06", "2024-02-06", "")

	dry, err := a.importJobAdder(tenant.ID, e, true)
	require.NoError(t, err)
	got := a.applicationsOf(tenant.ID, e)
	assert.Equal(t, jobadder.ApplicationCounts{Added: 6, NoPerson: 1, NoJob: 1}, got, "kept for everyone the archive has; no one is in HyPlug yet")
	assert.Equal(t, got, dry.Applications, "a dry run counts what the run does")
	manager, clerk := recordTarget(t, tenant.ID, "jobs", "70"), recordTarget(t, tenant.ID, "jobs", "72")
	assert.Empty(t, a.board(owner, manager))
	page, _ := a.archivePage(owner, archivePerson(t, tenant.ID, "1"))
	require.Len(t, page.Applications, 3)
	last := page.Applications[1]
	assert.Equal(t, [5]string{"As advertised", "Contoh Foods Sdn Bhd", "Client Interview 1", "LinkedIn- applicants", manager},
		[5]string{given(last.JobTitle), given(last.Company), given(last.Status), given(last.Source), given(last.JobId)}, "the one added last first")
	assert.False(t, last.OnJob)

	b := a.bringIn(owner, archivePerson(t, tenant.ID, "1"))
	assert.Equal(t, 2, b.Applications, "both live jobs she was on; the third is not in HyPlug")
	assert.Equal(t, map[string]string{"Dana Lim": "interview: Client Interview 1, 2024-02-01 to 2024-03-05"}, a.board(owner, manager))
	assert.Equal(t, map[string]string{"Dana Lim": "placed: Placed PERM, 2023-02-01 to 2023-06-05"}, a.board(owner, clerk))
	assert.Equal(t, []string{"Applied", "Sourced", "A Possibility", "Left message to call", "Internal Interview", "Resume Submitted", "Client Interview 1",
		"Client Interview 2/3/4", "Final Interview", "Reference Checking", "Offered", "Placed PERM", "Placed CONTRACT"}, labels(a.jobStages(owner, manager).Steps),
		"the job has JobAdder's own steps")
	assert.Equal(t, "1", adminText(t, `SELECT count(*)::text FROM stage_template WHERE tenant_id = $1 AND name = 'JobAdder' AND NOT is_default`, tenant.ID),
		"kept once, as a template")

	assert.Equal(t, 2, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).Applications)
	assert.Equal(t, "rejected: Unsuccessful - Skills, 2024-02-02 to 2024-02-20", a.board(owner, manager)["Arif Rahman"], "closed, in JobAdder's words")
	assert.Equal(t, "withdrawn: Withdrew application, 2024-02-03 to 2024-02-21", a.board(owner, recordTarget(t, tenant.ID, "jobs", "71"))["Arif Rahman"])
	page, _ = a.archivePage(owner, archivePerson(t, tenant.ID, "1"))
	assert.True(t, page.Applications[1].OnJob)

	// Their history reads as JobAdder's, done by no one here; and nothing was told or paid for.
	var moves api.StageMoveList
	a.request(http.MethodGet, "/v1/pipeline/moves?candidateId="+b.CandidateId, owner, nil).JSON(&moves)
	story := []string{}
	for _, m := range moves.Items {
		story = append(story, fmt.Sprintf("%s %s>%s %s", m.JobTitle, given(m.FromStage), m.ToStage, m.ChangedAt.UTC().Format(time.DateOnly)))
		assert.Empty(t, given(m.ChangedByName))
	}
	assert.Equal(t, []string{"Finance Manager applied>interview 2024-03-05", "Finance Manager >applied 2024-02-01",
		"Clerk applied>placed 2023-06-05", "Clerk >applied 2023-02-01"}, story)
	ai.work()
	assert.Empty(t, ai.paid, "her CV is read, and no job is scored")
	assert.Equal(t, "0|0|0", adminText(t, `SELECT (SELECT count(*) FROM webhook_delivery WHERE tenant_id = $1) || '|' || (SELECT count(*) FROM automation_run WHERE tenant_id = $1) ||
		'|' || (SELECT count(*) FROM email WHERE tenant_id = $1)`, tenant.ID))
	assert.Equal(t, "linkedin", adminText(t, `SELECT string_agg(channel, ',') FROM application WHERE tenant_id = $1`, tenant.ID))
	assert.Equal(t, jobadder.ApplicationCounts{Unchanged: 6, NoPerson: 1}, a.applicationsOf(tenant.ID, e), "the same export again does nothing")
}

func TestAnApplicationMovesOnWithJobAdderUntilSomeoneHereMovesIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	require.Zero(t, a.applicationsOf(tenant.ID, e).Added)
	for _, id := range []string{"1", "2"} {
		a.bringIn(owner, archivePerson(t, tenant.ID, id))
	}
	manager := recordTarget(t, tenant.ID, "jobs", "70")

	// Extracted after they were brought in: the import itself puts them on.
	applied(e, "1", "1", "70", jaApplied, "2024-02-01", "2024-02-01", "")
	applied(e, "2", "2", "70", jaInterview, "2024-02-02", "2024-03-01", "")
	assert.Equal(t, jobadder.ApplicationCounts{Added: 2, Put: 2}, a.applicationsOf(tenant.ID, e))
	assert.Equal(t, map[string]string{"Dana Lim": "applied: Applied, 2024-02-01 to 2024-02-01", "Arif Rahman": "interview: Client Interview 1, 2024-02-02 to 2024-03-01"},
		a.board(owner, manager))

	arif := a.applicationOn(owner, manager, recordTarget(t, tenant.ID, "applications", "2"))
	assert.True(t, given(arif.AsInJobadder), "the board shows no one waiting on him")
	res := a.move(owner, arif, map[string]any{"stage": "submitted", "step": a.jobStages(owner, manager).Steps[5].Key})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Nil(t, a.applicationOn(owner, manager, arif.Id).AsInJobadder)
	applied(e, "1", "1", "70", jaOffered, "2024-02-01", "2024-04-01", "")
	applied(e, "2", "2", "70", jaSkills, "2024-02-02", "2999-04-01", "")
	assert.Equal(t, jobadder.ApplicationCounts{Updated: 2, Moved: 1}, a.applicationsOf(tenant.ID, e))
	now := a.board(owner, manager)
	assert.Equal(t, "offer: Offered, 2024-02-01 to 2024-04-01", now["Dana Lim"], "as in JobAdder")
	assert.Contains(t, now["Arif Rahman"], "submitted: Resume Submitted, 2024-02-02", "as a recruiter left him")
	assert.Equal(t, "applied>offer 2024-04-01", adminText(t, `SELECT from_stage || '>' || to_stage || ' ' || changed_at::date FROM application_stage_change
		WHERE application_id = $1 ORDER BY changed_at DESC LIMIT 1`, recordTarget(t, tenant.ID, "applications", "1")))

	// Taken off the job here: a later import does not put them back.
	dana := a.applicationOn(owner, manager, recordTarget(t, tenant.ID, "applications", "1"))
	res = a.request(http.MethodDelete, "/v1/applications/"+dana.Id+"?version="+strconv.Itoa(dana.Version), owner, nil)
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	applied(e, "1", "1", "70", jaPlaced, "2024-02-01", "2024-05-01", "")
	assert.Equal(t, jobadder.ApplicationCounts{Updated: 1, Unchanged: 1}, a.applicationsOf(tenant.ID, e))
	assert.NotContains(t, a.board(owner, manager), "Dana Lim")
}

func TestSomeoneOnTheJobHereAlreadyStaysAsTheyAre(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	a.applicationsOf(tenant.ID, e)
	manager := recordTarget(t, tenant.ID, "jobs", "70")
	here := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	mine := a.addToJob(owner, manager, here)
	own := labels(a.jobStages(owner, manager).Steps)

	// She is on it twice there, and Arif once: the job keeps the steps it was used with.
	applied(e, "1", "1", "70", jaOffered, "2024-02-01", "2024-04-01", "")
	applied(e, "2", "1", "70", jaSkills, "2024-05-01", "2024-05-02", "")
	applied(e, "3", "2", "70", jaInterview, "2024-05-01", "2024-05-02", "")
	assert.Equal(t, jobadder.ApplicationCounts{Added: 3, Put: 1}, a.applicationsOf(tenant.ID, e), "one job, one place on it")
	assert.Equal(t, api.StageApplied, a.applicationOn(owner, manager, mine.Id).Stage)
	assert.Equal(t, [2]string{mine.Id, mine.Id}, [2]string{recordTarget(t, tenant.ID, "applications", "1"), recordTarget(t, tenant.ID, "applications", "2")})
	applied(e, "1", "1", "70", jaPlaced, "2024-02-01", "2025-04-01", "")
	assert.Zero(t, a.applicationsOf(tenant.ID, e).Moved, "hers is this company's own")

	assert.Equal(t, 1, a.bringIn(owner, archivePerson(t, tenant.ID, "2")).Applications)
	assert.Equal(t, own, labels(a.jobStages(owner, manager).Steps), "someone was on it: its stages are not replaced")
	arif := a.applicationOn(owner, manager, recordTarget(t, tenant.ID, "applications", "3"))
	assert.Equal(t, api.StageInterview, arif.Stage, "at the kind of step it was there")
}

func TestApplicationsWaitForTheReleaseAndTheBin(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	applied(e, "1", "1", "70", jaApplied, "2024-02-01", "2024-02-01", "")
	applied(e, "2", "2", "71", jaOffered, "2024-02-02", "2024-03-01", "")
	held, err := a.holdJobAdder(tenant.ID, e, false)
	require.NoError(t, err)
	assert.Equal(t, jobadder.ApplicationCounts{Added: 2}, held.Applications)
	assert.Zero(t, a.bringIn(owner, archivePerson(t, tenant.ID, "1")).Applications, "the job is not live")
	arif := a.bringIn(owner, archivePerson(t, tenant.ID, "2")).CandidateId
	res := a.bin(owner, map[string]any{"kind": "candidate", "id": arif})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var entry api.BinEntry
	res.JSON(&entry)

	dry := a.releaseJobAdder(tenant.ID, true)
	assert.Equal(t, 1, dry.Counts.Applications.Put)
	assert.Equal(t, dry.Counts.Applications, a.releaseJobAdder(tenant.ID, false).Counts.Applications)
	assert.Len(t, a.board(owner, recordTarget(t, tenant.ID, "jobs", "70")), 1, "live now, with who was on it")
	accountant := recordTarget(t, tenant.ID, "jobs", "71")
	assert.Empty(t, recordTarget(t, tenant.ID, "applications", "2"), "he is in the Bin")
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", owner, nil).Status)
	assert.Equal(t, 1, a.applicationsOf(tenant.ID, e).Put, "restored: the next import puts him on")
	assert.Equal(t, map[string]string{"Arif Rahman": "offer: Offered, 2024-02-02 to 2024-03-01"}, a.board(owner, accountant))
}

// What stands as JobAdder had it is history: no one is chased for it.
func TestApplicationsAsJobAdderHadThemWaitForNoOne(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	applied(e, "1", "1", "70", jaInterview, "2024-02-01", "2024-03-01", "")
	applied(e, "2", "2", "72", jaOffered, "2024-02-02", "2024-03-01", "")
	a.applicationsOf(tenant.ID, e)
	for _, id := range []string{"1", "2"} {
		a.bringIn(owner, archivePerson(t, tenant.ID, id))
	}
	summary := func() (s api.PipelineSummary) {
		a.request(http.MethodGet, "/v1/pipeline/summary", owner, nil).JSON(&s)
		return s
	}
	gaps := func() []string {
		names := []string{}
		for _, g := range a.forecast(owner).Gaps {
			names = append(names, g.CandidateName)
		}
		return names
	}
	before := summary()
	assert.Empty(t, before.Stuck, "months in one stage, in JobAdder")
	assert.Equal(t, 1, before.StageCounts.Interview, "and still counted where they are")
	assert.Equal(t, []string{"Dana Lim"}, gaps(), "the forecast leaves out the job closed in JobAdder")

	dana := a.applicationOn(owner, recordTarget(t, tenant.ID, "jobs", "70"), recordTarget(t, tenant.ID, "applications", "1"))
	res := a.move(owner, dana, map[string]any{"stage": "offer"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, "", adminText(t, `SELECT coalesce(as_in_jobadder::text, '') FROM application WHERE id = $1`, dana.Id))
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE application SET stage_changed_at = now() - interval '20 days' WHERE id = $1`, dana.Id)
	require.NoError(t, err)
	assert.Len(t, summary().Stuck, 1, "moved here, she is this company's to chase")
}

// A placement made in JobAdder is the application's: none is recorded twice.
func TestAnApplicationsPlacementFromJobAdderIsItsOwn(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif))
	applied(e, "1", "1", "72", jaPlaced, "2024-02-01", "2024-03-01", "")
	applied(e, "2", "2", "71", jaOffered, "2024-02-01", "2024-03-01", "")
	for id, status := range map[string]string{"1": "Approved", "2": "Cancelled"} {
		e.Detail("placements", "/placements/{placementId}", "/placements/8"+id, "8"+id, fmt.Sprintf(`{"placementId":8%s,"job":{"jobId":%s},"candidate":{"candidateId":%s},
			"status":{"name":%q},"type":"Permanent","startDate":"2024-04-01","salary":{"ratePer":"Year","rate":90000,"currency":"MYR"},"fee":{"amount":9000,"currency":"MYR"}}`,
			id, map[string]string{"1": "72", "2": "71"}[id], id, status))
	}
	a.applicationsOf(tenant.ID, e)
	for _, id := range []string{"1", "2"} {
		a.bringIn(owner, archivePerson(t, tenant.ID, id))
	}
	of := func(app, query string) (l api.PlacementList) {
		res := a.request(http.MethodGet, "/v1/placements?applicationId="+app+query, owner, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&l)
		return l
	}
	record := func(app string) *response {
		return a.request(http.MethodPost, "/v1/applications/"+app+"/placement", owner, map[string]any{"startDate": "2024-04-01"})
	}
	dana, arif := recordTarget(t, tenant.ID, "applications", "1"), recordTarget(t, tenant.ID, "applications", "2")
	hers := of(dana, "")
	require.Len(t, hers.Items, 1)
	assert.Equal(t, recordTarget(t, tenant.ID, "placements", "81"), hers.Items[0].Id)
	assert.Equal(t, 1, hers.Total)
	assert.Equal(t, "9000.00", given(hers.Items[0].Money).FeeAmount.MustGet())
	require.Len(t, *hers.FeeTotals, 1)
	assert.Equal(t, "9000.00", *(*hers.FeeTotals)[0].InJobAdder)
	assert.Empty(t, of(dana, "&status=cancelled").Items)
	res := record(dana)
	assert.Equal(t, http.StatusUnprocessableEntity, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "came over from JobAdder already")

	assert.Empty(t, of(arif, "").Items, "cancelled there: another can be recorded")
	assert.Equal(t, http.StatusCreated, record(arif).Status)

	// Reopened and placed again here, hers is not a fee still to come.
	placed := a.applicationOn(owner, recordTarget(t, tenant.ID, "jobs", "72"), dana)
	for _, stage := range []string{"offer", "placed"} {
		res := a.move(owner, placed, map[string]any{"stage": stage})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&placed)
	}
	for _, g := range a.forecast(owner).Gaps {
		assert.NotEqual(t, dana, g.ApplicationId)
	}
}

func TestApplicationsGoWithTheirPerson(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana, arif, `"firstName":"Som","lastName":"Chai","email":"som@example.test"`))
	for _, id := range []string{"1", "2", "3"} {
		applied(e, id, id, "70", jaApplied, "2024-02-01", "2024-02-01", "")
	}
	applied(e, "4", "2", "", jaApplied, "2024-02-01", "2024-02-01", "")
	a.applicationsOf(tenant.ID, e)
	dana := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	a.bringIn(owner, archivePerson(t, tenant.ID, "2"))
	kept := func() string {
		return adminText(t, `SELECT coalesce(string_agg(jobadder_id, ',' ORDER BY jobadder_id), '') FROM jobadder_record WHERE tenant_id = $1 AND entity = 'applications'`, tenant.ID)
	}
	res := a.bin(owner, map[string]any{"kind": "candidate", "id": dana})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	purgeNow(t, a, tenant.ID)
	assert.Equal(t, "2,3,4", kept(), "deleted for good: hers are gone from the archive")
	assert.Equal(t, jobadder.ApplicationCounts{Unchanged: 3, NoPerson: 1}, a.applicationsOf(tenant.ID, e), "and stay out")

	cleared, err := a.modules.Jobadder.Clear(t.Context(), jobadder.ClearOptions{Tenant: tenant.ID})
	require.NoError(t, err)
	assert.Equal(t, [2]int{1, 0}, [2]int{cleared.Applications, cleared.Others})
	assert.Equal(t, "2,4", kept(), "a trial cleared keeps those of whoever was brought in")
}

// Merged with a duplicate and undone, each has theirs back as JobAdder had it.
func TestAMergeUndoneLeavesAnApplicationAsInJobAdder(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	e := jobsThere(people(dana))
	applied(e, "1", "1", "70", jaInterview, "2024-02-01", "2024-03-01", "")
	a.applicationsOf(tenant.ID, e)
	from := a.bringIn(owner, archivePerson(t, tenant.ID, "1")).CandidateId
	manager := recordTarget(t, tenant.ID, "jobs", "70")
	into := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim Mei"})
	a.addToJob(owner, manager, into.Id)
	still := func() string {
		return adminText(t, `SELECT coalesce(string_agg(candidate_id || ' ' || stage || ' ' || coalesce(as_in_jobadder::text, 'here'), ',' ORDER BY as_in_jobadder), '')
			FROM application WHERE tenant_id = $1`, tenant.ID)
	}
	before := still()
	a.undone(owner, a.mergeAway(owner, into.Id, from))
	assert.Equal(t, before, still())
	applied(e, "1", "1", "70", jaOffered, "2024-02-01", "2024-04-01", "")
	assert.Equal(t, 1, a.applicationsOf(tenant.ID, e).Moved)
}
