package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func suggestionsFor(t *testing.T, a *testApp, token, jobID string) api.MatchSuggestionList {
	t.Helper()
	res := a.request(http.MethodGet, "/v1/matches/suggestions?jobId="+jobID, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.MatchSuggestionList
	res.JSON(&list)
	return list
}

func suggested(list api.MatchSuggestionList) map[string]api.MatchSuggestion {
	out := map[string]api.MatchSuggestion{}
	for _, s := range list.Items {
		out[s.CandidateId] = s
	}
	return out
}

// Someone marked not for a job leaves its possible candidates (with who
// marked them and why) until undone; a client's past rejection is shown.
func TestNotForThisJobIsRememberedAndAClientsRejectionsShow(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleViewer)
	token := tenant.Users[api.RoleRecruiter].Token
	client := a.createCompany(token, map[string]any{"name": "Contoh Fintech"})
	other := a.createCompany(token, map[string]any{"name": "Sampel Bank"})
	text := "Statutory audit of listed groups, SAP FICO and MFRS reporting."
	job := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": text})
	earlier := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Audit Manager", "description": text})
	elsewhere := a.createJob(token, map[string]any{"companyId": other.Id, "title": "Auditor", "description": text})
	cv := func(first string) api.Candidate {
		c := a.createCandidate(token, map[string]any{"firstName": first, "currentTitle": "Auditor"})
		withCV(t, a, aiConn, token, c.Id, "Senior auditor: statutory audit of listed groups, MFRS reporting, SAP FICO")
		return c
	}
	aina, ben, chris := cv("Aina"), cv("Ben"), cv("Chris")
	turned := a.addToJob(token, earlier.Id, ben.Id)
	res := a.move(token, turned, map[string]any{"stage": "rejected", "reason": "client_rejected", "reasonNote": "not enough cloud"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	elsewhereApp := a.addToJob(token, elsewhere.Id, chris.Id)
	require.Equal(t, http.StatusOK, a.move(token, elsewhereApp, map[string]any{"stage": "rejected", "reason": "client_rejected"}).Status)

	list := suggestionsFor(t, a, token, job.Id)
	found := suggested(list)
	require.Contains(t, found, aina.Id)
	require.Contains(t, found, ben.Id)
	tag := found[ben.Id].TurnedDown.MustGet()
	assert.Equal(t, "Audit Manager", tag.JobTitle, "turned down by this client, for another of its jobs")
	assert.Equal(t, "not enough cloud", tag.Note.MustGet())
	assert.False(t, found[chris.Id].TurnedDown.IsSpecified() && !found[chris.Id].TurnedDown.IsNull(), "another client's rejection is not this client's")
	assert.Empty(t, list.Dismissed)
	assert.Equal(t, api.ScopeCheckProgress{}, list.ScopeCheck)

	viewer := tenant.Users[api.RoleViewer].Token
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodPut, "/v1/matches/dismissals", viewer,
		map[string]any{"jobId": job.Id, "candidateId": aina.Id}).Status, "marking needs matching:create")
	res = a.request(http.MethodPut, "/v1/matches/dismissals", token, map[string]any{"jobId": job.Id, "candidateId": aina.Id, "reason": " wants Penang only "})
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)

	list = suggestionsFor(t, a, token, job.Id)
	assert.NotContains(t, suggested(list), aina.Id, "not for this job: left out")
	require.Len(t, list.Dismissed, 1)
	d := list.Dismissed[0]
	assert.Equal(t, aina.Id, d.CandidateId)
	assert.Equal(t, "wants Penang only", d.Reason.MustGet())
	assert.NotEqual(t, "Someone", d.ByName, "who marked them, by name")
	assert.Contains(t, suggested(suggestionsFor(t, a, token, earlier.Id)), aina.Id, "only for that job")

	outsider := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodPut, "/v1/matches/dismissals", outsider,
		map[string]any{"jobId": job.Id, "candidateId": aina.Id}).Status)
	assert.Equal(t, http.StatusNoContent, a.request(http.MethodDelete,
		"/v1/matches/dismissals?jobId="+job.Id+"&candidateId="+aina.Id, token, nil).Status)
	assert.Contains(t, suggested(suggestionsFor(t, a, token, job.Id)), aina.Id, "undone: back")
	assert.Equal(t, http.StatusNotFound, a.request(http.MethodDelete,
		"/v1/matches/dismissals?jobId="+job.Id+"&candidateId="+aina.Id, token, nil).Status, "nothing to undo")
}

// The AI scope check reads a job's next unchecked possible candidates
// against the job (as an AI candidate search tied to the job), and its
// readings show on the possible candidates, best first.
func TestTheAIChecksTheScopeOfAJobsPossibleCandidates(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Contoh Fintech"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "DevSecOps Engineer",
		"description": "Security checks in CI/CD pipelines, SAST and container scanning, HashiCorp Vault, Kubernetes. Salary: RM 15,000"})
	cv := func(first, title, text string) api.Candidate {
		c := a.createCandidate(token, map[string]any{"firstName": first, "currentTitle": title})
		withCV(t, a, aiConn, token, c.Id, text)
		return c
	}
	lead := cv("Nurul", "Platform Reliability Lead", "CI/CD security gates: SAST and container scanning in pipelines; HashiCorp Vault; Kubernetes.")
	title := cv("Daniel", "DevSecOps Engineer", "Patches Windows servers; Jenkins on premise; some container scanning.")
	away := cv("Siti", "Kubernetes Engineer", "Kubernetes clusters and HashiCorp Vault; CI/CD pipelines.")
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPut, "/v1/matches/dismissals", token,
		map[string]any{"jobId": job.Id, "candidateId": away.Id}).Status)

	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/matches/scope-checks", token,
		map[string]any{"jobId": job.Id, "count": 50}).Status, "30, 100, 300 or 1,000")
	res := a.request(http.MethodPost, "/v1/matches/scope-checks", token, map[string]any{"jobId": job.Id, "count": 30})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.ScopeCheckStarted
	res.JSON(&started)
	assert.Equal(t, api.ScopeCheckStarted{Sent: 2, Batches: 1}, started, "everyone left, not who is marked not for the job")
	assert.Equal(t, api.ScopeCheckProgress{Waiting: 2}, suggestionsFor(t, a, token, job.Id).ScopeCheck)

	var searchID string
	var sentIDs []string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT id, sent FROM talent_search WHERE job_id = $1`, job.Id).Scan(&searchID, &sentIDs))
	claimed := claimAIJobWhere(t, aiConn, "searchId", searchID)
	require.Equal(t, string(api.JobKindTalentRank), claimed.Kind)
	var asked api.TalentRankJob
	require.NoError(t, json.Unmarshal(claimed.Payload, &asked))
	require.Len(t, asked.Candidates, 2)
	sent, _ := json.Marshal(asked)
	for _, secret := range []string{"Nurul", "Daniel", "15,000"} {
		assert.NotContains(t, string(sent), secret, "no names or salary go to the AI")
	}
	assert.Contains(t, asked.Requirements, "HashiCorp Vault")
	leadRef, titleRef := "C1", "C2" // C1 is the first sent
	if sentIDs[0] != lead.Id {
		leadRef, titleRef = "C2", "C1"
	}
	answerAIJob(t, a, aiConn, claimed, api.JobKindTalentRanked, api.TalentRankedJob{
		SearchId: searchID, Summary: nullable.NewNullableWithValue("One fits."),
		MustHaves: []string{"SAST"}, NiceToHaves: []string{}, SuggestedBoolean: nullable.NewNullNullable[string](),
		Results: []api.TalentRanked{
			{Ref: titleRef, Fit: 40, Verdict: "weak", Reasons: []string{"Some container scanning"}, Gaps: []string{"No cloud"}},
			{Ref: leadRef, Fit: 88, Verdict: "strong", Reasons: []string{"Runs pipeline security gates"}, Gaps: []string{}},
		},
		Error: nullable.NewNullNullable[string](), Model: nullable.NewNullableWithValue("test-model"), InputTokens: 2000, OutputTokens: 300,
	})

	list := suggestionsFor(t, a, token, job.Id)
	assert.Equal(t, api.ScopeCheckProgress{Checked: 2}, list.ScopeCheck)
	require.GreaterOrEqual(t, len(list.Items), 2)
	assert.Equal(t, lead.Id, list.Items[0].CandidateId, "the AI's best reading first, whatever the title")
	scope := list.Items[0].Scope.MustGet()
	assert.Equal(t, 88, scope.Fit)
	assert.Equal(t, api.TalentVerdictStrong, scope.Verdict)
	assert.Equal(t, []string{"Runs pipeline security gates"}, scope.Reasons)
	assert.Equal(t, title.Id, list.Items[1].CandidateId)
	assert.Equal(t, []string{"No cloud"}, list.Items[1].Scope.MustGet().Gaps)

	res = a.request(http.MethodPost, "/v1/matches/scope-checks", token, map[string]any{"jobId": job.Id, "count": 30})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	res.JSON(&started)
	assert.Equal(t, api.ScopeCheckStarted{}, started, "nobody is checked twice")

	var mine api.TalentSearchList
	a.request(http.MethodGet, "/v1/talent-searches", token, nil).JSON(&mine)
	assert.Empty(t, mine.Items, "a job's scope check is not one of your own AI searches")
}

// A scope check sends no more batches of 20 than the AI limits leave room
// for (each held until answered): near a limit, what fits.
func TestAScopeCheckSendsWhatTheAILimitHasRoomFor(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, bigAllowance)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Contoh Fintech"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Statutory Auditor",
		"description": "Statutory audit of listed groups, MFRS reporting, SAP FICO."})
	for i := range 21 {
		c := a.createCandidate(token, map[string]any{"firstName": fmt.Sprintf("Auditor %d", i), "currentTitle": "Auditor"})
		withCV(t, a, aiConn, token, c.Id, "Senior auditor: statutory audit of listed groups, MFRS reporting, SAP FICO")
	}
	body := tokenLimit(nil, 0)
	body["featureTokens"] = map[string]any{"talent_search": 1000} // room for one batch
	res := a.request(http.MethodPut, "/v1/ai-usage/settings", tenant.Users[api.RoleOwner].Token, body)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	res = a.request(http.MethodPost, "/v1/matches/scope-checks", token, map[string]any{"jobId": job.Id, "count": 30})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.ScopeCheckStarted
	res.JSON(&started)
	assert.Equal(t, api.ScopeCheckStarted{Sent: 20, Batches: 1}, started, "one batch fits the limit")
	assert.Equal(t, http.StatusTooManyRequests, a.request(http.MethodPost, "/v1/matches/scope-checks", token,
		map[string]any{"jobId": job.Id, "count": 30}).Status, "the limit is held by the batch in progress")
}
