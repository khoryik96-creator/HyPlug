package app_test

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func webResultIDs(run api.LeadRun) []string {
	out := []string{}
	for _, r := range *run.WebResults {
		out = append(out, r.CompanyName)
	}
	return out
}

// With internet search on, Lead finder also searches the internet for the
// candidate's kind of work: its own leads still show, the internet's ads
// that suit come after them, and only those picked become leads, found for
// the candidate.
func TestLeadFinderSearchesTheInternetToo(t *testing.T) {
	t.Parallel()
	a, fake, _ := searchApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleSourcer)
	owner, sourcer := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleSourcer].Token
	own := a.finderLeads(sourcer)
	a.turnOnSearch(owner, 100)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)

	run := a.startRun(sourcer, map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"},
		"portals": []string{"linkedin", "jobstreet", "company_careers"}, "titles": []string{"Senior Data Engineer"}})
	res := a.request(http.MethodPost, "/v1/lead-searches", sourcer, map[string]any{"query": "Data Engineer"})
	require.Equal(t, http.StatusConflict, res.Status, "one search of the internet at a time: %s", res.Body)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.leadRun(sourcer, run.Id)
	require.Equal(t, api.LeadRunStatus("done"), run.Status, "%v", run.Error)
	assert.Equal(t, api.LeadSearchProvider("tavily"), run.Provider.MustGet())
	assert.Positive(t, run.SearchCalls)
	assert.Equal(t, len(fake.searches()), run.SearchCalls)
	assert.Contains(t, run.Titles, "Senior Data Engineer", "the titles picked are searched")
	assert.Contains(t, resultIDs(run), own["seniorDE"], "the company's own leads still show")
	require.NotNil(t, run.WebResults)
	assert.Equal(t, []string{"Axiata"}, webResultIDs(run), "only the data job suits her")
	axiata := (*run.WebResults)[0]
	assert.Equal(t, api.LeadPortal("company_site"), axiata.Portal)
	assert.False(t, axiata.Saved)

	run = a.runResults(sourcer, run.Id, "web-saves", map[string]any{"resultIds": []string{axiata.Id}})
	axiata = (*run.WebResults)[0]
	assert.True(t, axiata.Saved)
	leadID := axiata.LeadId.MustGet()
	saved := (*run.Results)[slicesIndex(resultIDs(run), leadID)]
	assert.True(t, saved.Saved)
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(saved.Lead))
	lead := a.jobLead(owner, leadID)
	assert.Equal(t, api.LeadOrigin("web"), lead.Origin)
	assert.Equal(t, "Senior Data Engineer", lead.Title)
	assert.Equal(t, []string{"Aisha Tan"}, foundForNames(lead))
	assert.Len(t, a.jobLeads(owner, "?origin=web"), 1)
}

// Lead finder's own leads are searched as before while internet search is
// off; the run says so, and makes no search.
func TestLeadFinderWithSearchOffSearchesOnlyItsLeads(t *testing.T) {
	t.Parallel()
	a, fake, _ := searchApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token
	a.finderLeads(sourcer)
	aisha := a.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan"})
	cv := a.readCV(sourcer, aisha.Id, finderDataCV)
	run := a.startRun(sourcer, map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"},
		"portals": []string{"jobstreet", "company_careers"}})
	runCoreJobsUntilIdle(t, a, tenant.ID)
	run = a.leadRun(sourcer, run.Id)
	require.Equal(t, api.LeadRunStatus("done"), run.Status, "%v", run.Error)
	assert.Zero(t, run.SearchCalls)
	assert.False(t, run.Provider.IsSpecified() && !run.Provider.IsNull())
	assert.Empty(t, fake.searches())
	assert.NotEmpty(t, *run.Results)
}

// The AI suggests job titles for Lead finder from the CV's titles, skills
// and years only: never the candidate's name, contacts, employers or pay.
func TestTheAISuggestsTitlesForLeadFinder(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleSourcer)
	sourcer := tenant.Users[api.RoleSourcer].Token

	off := newTestApp(t)
	aisha := off.createCandidate(sourcer, map[string]any{"firstName": "Aisha", "lastName": "Tan", "email": "aisha.tan@mail.example"})
	cv := off.readCV(sourcer, aisha.Id, "Aisha Tan\naisha.tan@mail.example\n"+finderDataCV+"\nSKILLS\nPython, SQL, Airflow\n10 years in data work")
	ask := map[string]any{"candidateId": aisha.Id, "documentId": cv, "countries": []string{"Malaysia"}}
	res := off.request(http.MethodPost, "/v1/lead-finder/title-suggestions", sourcer, ask)
	require.Equal(t, http.StatusUnprocessableEntity, res.Status, "no AI: %s", res.Body)
	assert.Equal(t, api.ErrorCodeLEADAIOFF, res.Error().Error.Code)

	a := newTestApp(t, assistantOn)
	res = a.request(http.MethodPost, "/v1/lead-finder/title-suggestions", sourcer, ask)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var s api.LeadTitleSuggestion
	res.JSON(&s)
	assert.Equal(t, api.LeadTitleSuggestionStatus("asking"), s.Status)

	// A CV with no skills list is asked about too (its empty list was null,
	// which the job refused: a 500).
	wei := a.createCandidate(sourcer, map[string]any{"firstName": "Wei", "lastName": "Ling"})
	plain := a.readCV(sourcer, wei.Id, "Wei Ling\nData Engineer\nBuilt pipelines for a bank.")
	res = a.request(http.MethodPost, "/v1/lead-finder/title-suggestions", sourcer, map[string]any{"candidateId": wei.Id, "documentId": plain})
	require.Equal(t, http.StatusAccepted, res.Status, "a CV with no skills: %s", res.Body)

	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()
	job := claimAIJobWhere(t, aiConn, "suggestionId", s.Id)
	require.Equal(t, string(api.JobKindLeadTitlesSuggest), job.Kind)
	for _, never := range []string{"Aisha", "aisha.tan", "Maju", "15,500", "15500", "RM"} {
		assert.NotContains(t, string(job.Payload), never, "the AI is told titles, skills and years only")
	}
	var asked api.LeadTitlesSuggestJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	assert.Equal(t, []string{"Data Engineer"}, asked.Titles, "the CV's kind of work; never a line naming the employer")
	assert.Contains(t, asked.Skills, "Airflow")
	assert.Equal(t, 10, asked.Years.MustGet())
	assert.Equal(t, []string{"Malaysia"}, asked.Places)

	answerAIJob(t, a, aiConn, job, api.JobKindLeadTitlesSuggested, api.LeadTitlesSuggestedJob{
		SuggestionId: s.Id, Titles: []string{"Data Engineer", "Analytics Engineer", "data engineer", "Call +60 12 345 6789"},
		Keywords: []string{"Airflow"}, Error: nullable.NewNullNullable[string](), Model: nullable.NewNullableWithValue("deepseek-chat"),
		InputTokens: 120, OutputTokens: 30,
	})
	res = a.request(http.MethodGet, "/v1/lead-finder/title-suggestions/"+s.Id, sourcer, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&s)
	assert.Equal(t, api.LeadTitleSuggestionStatus("done"), s.Status)
	assert.Equal(t, []string{"Data Engineer", "Analytics Engineer"}, s.Titles, "each once; never contact details")
	assert.Equal(t, []string{"Airflow"}, s.Keywords)
	var feature string
	var tokens int64
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT feature, input_tokens + output_tokens FROM ai_use WHERE tenant_id = $1 AND source_id = $2`, tenant.ID, s.Id).Scan(&feature, &tokens))
	assert.Equal(t, "lead_finder", feature)
	assert.Equal(t, int64(150), tokens)
}
