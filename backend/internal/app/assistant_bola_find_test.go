package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola finds candidates for a job (1.217.0): asked to find candidates for an
// open job named by its title, Bola reads the job's possible candidates as
// its page shows them (not those on it already), each as "Candidate n" with
// why; the reader gets the names back. A question naming no job, or a user
// who may not read CVs, gets none.
func TestBolaFindsCandidatesForAJobUnnamed(t *testing.T) {
	t.Parallel()
	// Room for the fit scores putting someone on a job starts, besides the questions.
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token

	client := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	text := "Statutory audit of listed groups, SAP FICO and MFRS reporting."
	job := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": text})
	earlier := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Audit Manager", "description": text})
	a.createJob(token, map[string]any{"companyId": client.Id, "title": "Driver"})
	cv := func(first, last string) api.Candidate {
		c := a.createCandidate(token, map[string]any{"firstName": first, "lastName": last, "currentTitle": "Auditor", "email": strings.ToLower(first) + "@example.com"})
		withCV(t, a, aiConn, token, c.Id, "Senior auditor: statutory audit of listed groups, MFRS reporting, SAP FICO")
		return c
	}
	farah, arif, mei := cv("Farah", "Aziz"), cv("Arif", "Rahman"), cv("Mei", "Tan")
	turned := a.addToJob(token, earlier.Id, arif.Id)
	require.Equal(t, http.StatusOK, a.move(token, turned, map[string]any{"stage": "rejected", "reason": "client_rejected"}).Status)
	a.addToJob(token, job.Id, mei.Id) // on the job already: not suggested

	ask := func(token, question string) (api.AssistantAnswer, string, []string) {
		t.Helper()
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": question})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var answer api.AssistantAnswer
		res.JSON(&answer)
		asked := aiAnswers(t, a, aiConn, answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		var all strings.Builder
		titles := make([]string, len(asked.Sections))
		for i, s := range asked.Sections {
			titles[i] = s.Title
			all.WriteString(s.Title + "\n" + s.Text + "\n")
		}
		return answer, all.String(), titles
	}

	answer, seen, titles := ask(token, "Find me candidates for the Senior Auditor job")
	assert.Contains(t, titles, "Possible candidates from HyPlug's own database")
	assert.Contains(t, seen, "For Senior Auditor at Northwind Trading Sdn Bhd, best first")
	assert.Regexp(t, `- Candidate \d+: Auditor; [^\n]*(the job's words in their CV: |their CV has the job's words)`, seen)
	assert.Contains(t, seen, "this client turned them down before (")
	for _, gone := range []string{"Farah", "Aziz", "Arif", "Rahman", "Mei", "@example.com"} {
		assert.NotContains(t, seen, gone, "no names or contact details reach the AI")
	}
	names := map[string]string{}
	for _, p := range answer.People {
		names[p.CandidateId] = p.Name.MustGet()
	}
	assert.Equal(t, "Farah Aziz", names[farah.Id], "the reader sees who each label is")
	assert.Equal(t, "Arif Rahman", names[arif.Id])
	assert.NotContains(t, seen[strings.Index(seen, "Possible candidates from"):], "Candidate 1:",
		"Mei, on the job (the desk's Candidate 1), is not suggested for it")

	_, seen, _ = ask(token, "Can you find someone good?")
	assert.Contains(t, seen, "None looked for: the question names none of the open jobs by its title.")

	_, _, titles = ask(token, "What do you recommend I do first today?")
	assert.NotContains(t, titles, "Possible candidates from HyPlug's own database", "\"recommend\" with no job named asks no search")
	_, seen, titles = ask(token, "What should I do today?")
	assert.NotContains(t, titles, "Possible candidates from HyPlug's own database", "not asked to find anyone")
	assert.NotContains(t, seen, "None looked for")
	assert.Contains(t, seen, "Recruiter: Find me candidates for the Senior Auditor job", "the chat's earlier turns")

	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionDocumentsRead)
	a.setRole(tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	_, seen, _ = ask(token, "Find candidates for the Senior Auditor job")
	assert.Contains(t, seen, "(not read: the recruiter may not read CVs or the pipeline, so no candidates were looked for)")
	assert.NotContains(t, seen, "Farah")
	assert.NotContains(t, seen, "Find me candidates for the Senior Auditor job",
		"the answer that read candidates' CVs goes with documents:read, as a CV's own answers do")
	assert.Contains(t, seen, "Recruiter: What should I do today?", "the others stay")
}

// Bola says how each candidate was found (1.217.0): one found by meaning
// alone (their title, no CV) is never said to have the job's words in their CV.
func TestBolaSaysWhoWasFoundByMeaningNotByTheJobsWords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Maju Bhd"})
	a.createJob(token, map[string]any{"companyId": company.Id, "title": "Talent Acquisition Lead",
		"description": "Own hiring for our engineering teams: sourcing, interviews and offers."})
	a.createCandidate(token, map[string]any{"firstName": "Aina", "currentTitle": "Senior Recruiter"}) // no CV: by meaning only
	fiona := a.createCandidate(token, map[string]any{"firstName": "Fiona"})                           // no title: by the job's words
	withCV(t, a, aiConn, token, fiona.Id, "Interviews and offers for our engineering teams.")
	a.request(http.MethodGet, "/v1/meaning/status", token, nil)
	readByMeaning(t, a, aiConn, tenant.ID)

	ask := func() string {
		t.Helper()
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Find candidates for the Talent Acquisition Lead job"})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var answer api.AssistantAnswer
		res.JSON(&answer)
		asked := aiAnswers(t, a, aiConn, answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		for _, s := range asked.Sections {
			if s.Title == "Possible candidates from HyPlug's own database" {
				return s.Text
			}
		}
		return ""
	}
	assert.Contains(t, ask(), "HyPlug is still reading the job by meaning: these are found by the job's words only, for now",
		"the job is read by meaning first: not told that nobody else matches")
	_, ok := readSearch(t, a, aiConn, tenant.ID, api.MeaningUnderstood{Role: str("talent acquisition lead"), Family: str("recruitment")})
	require.True(t, ok)
	found := ask()
	assert.Regexp(t, `- Candidate \d+: Senior Recruiter; \w+ match by meaning`, found)
	assert.NotRegexp(t, `Senior Recruiter;[^\n]*their CV has the job's words`, found, "found by meaning, not by the job's words")
	assert.Regexp(t, `- Candidate \d+: no title; [^\n]*(the job's words in their CV|their CV has the job's words)`, found)
}
