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

// Bola reads a candidate (1.220.0): a candidate the question names by their
// whole name (in small letters too) or by their label, or the one whose page
// is open, is read in full as "Candidate n": profile, work history and CV
// text, with the open job the question names; never their name, contact
// details or pay. Without documents:read, profiles only.
func TestBolaReadsTheCandidateAskedAbout(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token

	client := a.createCompany(token, map[string]any{"name": "Bluewater Logistics"})
	a.createJob(token, map[string]any{"companyId": client.Id, "title": "DevOps Engineer", "description": "Run our AWS platform with Terraform and Kubernetes."})
	cara := a.createCandidate(token, map[string]any{"firstName": "Cara", "lastName": "Tan", "currentTitle": "Site Reliability Engineer", "email": "cara.tan@example.com"})
	withCV(t, a, aiConn, token, cara.Id, "Cara Tan, cara.tan@example.com, 012-345 6789. Site reliability engineer: Kubernetes clusters on AWS, Terraform modules. Expected salary RM 12,000.")
	bea := a.createCandidate(token, map[string]any{"firstName": "Bea", "lastName": "Lim", "currentTitle": "Accounts Executive"})
	withCV(t, a, aiConn, token, bea.Id, "Bea Lim. Accounts executive: month-end closing and bank reconciliations in SQL Accounting.")

	type seen struct {
		answer   api.AssistantAnswer
		all      string
		question string
	}
	ask := func(body map[string]any) seen {
		t.Helper()
		body["subjectType"], body["subjectId"], body["kind"] = "chat", "me", "question"
		res := a.ask(token, body)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var s seen
		res.JSON(&s.answer)
		asked := aiAnswers(t, a, aiConn, s.answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		var all strings.Builder
		for _, sec := range asked.Sections {
			all.WriteString(sec.Title + "\n" + sec.Text + "\n")
		}
		s.all, s.question = all.String(), asked.Question.MustGet()
		return s
	}
	label := func(s seen, id string) string {
		for _, p := range s.answer.People {
			if p.CandidateId == id {
				return p.Label
			}
		}
		return ""
	}
	noOneNamed := func(s seen) {
		t.Helper()
		for _, gone := range []string{"Cara", "Bea", "cara.tan@example.com", "345 6789", "12,000"} {
			assert.NotContains(t, s.all, gone, "no names, contact details or pay reach the AI")
			assert.NotContains(t, s.question, gone)
		}
	}

	byName := ask(map[string]any{"question": "Is cara tan a fit for the DevOps Engineer role?"})
	caraLabel := label(byName, cara.Id)
	require.NotEmpty(t, caraLabel, "the reader gets her name back")
	assert.Contains(t, byName.all, "Candidates the recruiter asks about, from HyPlug\nRead for this question: "+caraLabel)
	assert.Contains(t, byName.all, caraLabel+": Candidate profile\nCurrent title: Site Reliability Engineer")
	assert.Contains(t, byName.all, "Kubernetes clusters on AWS, Terraform modules", "her CV's text")
	assert.Contains(t, byName.all, "The job asked about: Job description\nRun our AWS platform", "the job named, to weigh her against")
	assert.Equal(t, "Is "+caraLabel+" a fit for the DevOps Engineer role?", byName.question)
	assert.NotContains(t, byName.all, "SQL Accounting", "nobody else is read")
	assert.NotContains(t, byName.all, "Possible candidates from HyPlug's own database", "a fit question about her is no search for others")
	noOneNamed(byName)

	onPage := ask(map[string]any{"question": "Is this candidate any good?", "candidateId": bea.Id})
	beaLabel := label(onPage, bea.Id)
	require.NotEmpty(t, beaLabel)
	assert.Contains(t, onPage.all, beaLabel+" is the candidate open on the recruiter's screen")
	assert.Contains(t, onPage.all, "bank reconciliations in SQL Accounting")
	assert.NotContains(t, onPage.all, "The job asked about", "no job named")
	noOneNamed(onPage)

	// On her page, a question about something else reads nobody, and a search for others still searches.
	other := ask(map[string]any{"question": "How many jobs are open?", "candidateId": bea.Id})
	assert.NotContains(t, other.all, "Candidates the recruiter asks about", "a question not about her reads nobody")
	search := ask(map[string]any{"question": "Who fits the DevOps Engineer job?", "candidateId": bea.Id})
	assert.Contains(t, search.all, "Possible candidates from HyPlug's own database", "a search for others, asked on her page")
	assert.NotContains(t, search.all, "bank reconciliations", "not about her")
	pointed := ask(map[string]any{"question": "Is she a fit for the DevOps Engineer job?", "candidateId": bea.Id})
	assert.Contains(t, pointed.all, "bank reconciliations", "she is the one on screen")
	assert.NotContains(t, pointed.all, "Possible candidates from HyPlug's own database", "about her, no search")

	surnameFirst := ask(map[string]any{"question": "Is Tan Cara a fit for the DevOps Engineer role?"})
	assert.Contains(t, surnameFirst.all, "Kubernetes clusters on AWS", "her name said surname first")

	byLabel := ask(map[string]any{"question": "And what are " + caraLabel + "'s gaps?"})
	assert.Contains(t, byLabel.all, "Read for this question: "+caraLabel, "a label of the chat reads them again")
	assert.Contains(t, byLabel.all, "Kubernetes clusters on AWS")

	nobody := ask(map[string]any{"question": "What should I do today?"})
	assert.NotContains(t, nobody.all, "Candidates the recruiter asks about", "nobody asked about: nobody read")

	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionDocumentsRead)
	a.setRole(tenant.Users[api.RoleOwner].Token, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	noCV := ask(map[string]any{"question": "Tell me about Cara Tan"})
	assert.Contains(t, noCV.all, "not their CVs: the recruiter may not read CVs")
	assert.Contains(t, noCV.all, "Current title: Site Reliability Engineer")
	assert.NotContains(t, noCV.all, "Kubernetes clusters", "no CV without documents:read")
	noOneNamed(noCV)

	res := a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": cara.Id, "kind": "summary", "candidateId": cara.Id})
	assert.Equal(t, http.StatusBadRequest, res.Status, "the open candidate goes with a chat only: %s", res.Body)

	// Someone who sees only their own candidates reads nobody else's, by name or as the one "on screen".
	owner := tenant.Users[api.RoleOwner].Token
	mei := a.createCandidate(owner, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Payroll Executive"})
	a.setRole(owner, "recruiter", map[string]any{"version": 1, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	notTheirs := ask(map[string]any{"question": "Tell me about Mei Tan, is she good?", "candidateId": mei.Id})
	assert.NotContains(t, notTheirs.all, "Payroll Executive", "another recruiter's candidate is not read")
	assert.Contains(t, ask(map[string]any{"question": "Tell me about Cara Tan"}).all, "Site Reliability Engineer", "their own still are")
}
