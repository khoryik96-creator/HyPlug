package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola reads HyPlug (1.215.0): asked in HyPlug (no page), the chat reads the
// recruiter's Today list, open jobs with their stages, the candidates on them
// and the clients. The AI only ever sees "Candidate n", the same n all
// through the chat, also for a name typed in the question; the reader gets
// the names back, as they may see them.
func TestBolaReadsTheRecruitersHyPlugWithCandidatesUnnamed(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "email": "dana.lim@example.com", "phone": "+60 12-345 6789"})
	arif := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	danaApp := a.addToJob(token, job.Id, dana.Id)
	a.addToJob(token, job.Id, arif.Id)
	require.Equal(t, http.StatusOK, a.move(token, danaApp, map[string]any{"stage": "interview"}).Status)

	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Where is Dana Lim at?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var first api.AssistantAnswer
	res.JSON(&first)
	asked := aiAnswers(t, a, aiConn, first.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Candidate 1 is at Interview."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	var all strings.Builder
	withIt := withTheQuestion(asked)
	titles := make([]string, len(withIt))
	for i, s := range withIt {
		titles[i] = s.Title
		all.WriteString(s.Text + "\n")
	}
	seen := all.String()
	assert.Equal(t, []string{"The recruiter's HyPlug: their Today list", "The recruiter's open jobs and their candidates",
		"Candidates the recruiter asks about, from HyPlug", "Candidate 1: Candidate profile", // named, so read too (1.220.0)
		"The clients of those jobs", "The agency's clients: jobs, fill rate and time to fill"}, titles, "no client named: the overview only")
	assert.Contains(t, seen, "Finance Manager at Northwind Trading Sdn Bhd")
	assert.Contains(t, seen, "Applied 1, Interview 1")
	assert.Contains(t, seen, "Candidate 1 (Interview since")
	assert.Contains(t, seen, "Candidate 2 (Applied since")
	assert.NotContains(t, seen, "0001", "each candidate shows the day they reached their stage")
	assert.Contains(t, seen, "- Northwind Trading Sdn Bhd: 1 open (Finance Manager)")
	for _, gone := range []string{"Dana", "Lim", "Arif", "Rahman", "dana.lim@example.com", "12-345 6789"} {
		assert.NotContains(t, seen, gone, "no names or contact details reach the AI")
	}
	assert.Equal(t, "Where is Candidate 1 at?", asked.Question.MustGet(), "a name typed is its label too")

	// The reader sees who each label is.
	mine := a.answers(token, "chat", "me")
	require.Len(t, mine, 1)
	assert.Equal(t, "Where is Dana Lim at?", mine[0].Question.MustGet(), "kept as they typed it, for them")
	require.Len(t, mine[0].People, 2)
	assert.Equal(t, "Candidate 1", mine[0].People[0].Label)
	assert.Equal(t, dana.Id, mine[0].People[0].CandidateId)
	assert.Equal(t, "Dana Lim", mine[0].People[0].Name.MustGet())
	assert.Equal(t, "Arif Rahman", mine[0].People[1].Name.MustGet())

	// A follow-up keeps the labels, in the earlier turn too, whatever order the desk lists them in now.
	b := a.addToJob(token, job.Id, a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan"}).Id)
	require.Equal(t, http.StatusOK, a.move(token, b, map[string]any{"stage": "offer"}).Status)
	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "And Arif?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var second api.AssistantAnswer
	res.JSON(&second)
	require.Len(t, second.People, 3, "the new candidate is added after the earlier ones")
	assert.Equal(t, "Mei Tan", second.People[2].Name.MustGet())
	asked = aiAnswers(t, a, aiConn, second.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Candidate 2 applied."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	assert.Equal(t, "And Candidate 2?", asked.Question.MustGet())
	assert.Equal(t, "Earlier in this chat", asked.Sections[0].Title)
	assert.Contains(t, asked.Sections[0].Text, "Recruiter: Where is Candidate 1 at?\nYou: Candidate 1 is at Interview.")
	assert.NotContains(t, asked.Sections[0].Text, "Dana")

	// Another user's chat has its own labels, and no names reach the AI for them either.
	sourcer := tenant.Users[api.RoleSourcer].Token
	res = a.ask(sourcer, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What is open?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var theirs api.AssistantAnswer
	res.JSON(&theirs)
	asked = aiAnswers(t, a, aiConn, theirs.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("One job."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	all.Reset()
	for _, s := range asked.Sections {
		all.WriteString(s.Text + "\n")
	}
	for _, gone := range []string{"Dana", "Arif", "Mei"} {
		assert.NotContains(t, all.String(), gone)
	}
}

// The names behind the labels go only to who may read candidates: with
// candidates:read taken from their role, each label shows as "a candidate".
func TestBolaNamesCandidatesOnlyToWhoMayReadThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	a.addToJob(token, job.Id, a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"}).Id)
	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Where is Dana Lim at?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var first api.AssistantAnswer
	res.JSON(&first)
	aiAnswers(t, a, aiConn, first.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Candidate 1 applied."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	mine := a.answers(token, "chat", "me")
	require.Len(t, mine, 1)
	require.Len(t, mine[0].People, 1)
	assert.Equal(t, "Dana Lim", mine[0].People[0].Name.MustGet())

	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesRead)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	mine = a.answers(token, "chat", "me")
	require.Len(t, mine, 1)
	require.Len(t, mine[0].People, 1)
	assert.True(t, mine[0].People[0].Name.IsNull(), "no name without candidates:read")

	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "And Dana?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var second api.AssistantAnswer
	res.JSON(&second)
	for _, p := range second.People {
		assert.True(t, p.Name.IsNull(), "nor in the answer asked")
	}
}
