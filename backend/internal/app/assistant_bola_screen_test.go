package app_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola sees the page you are on (1.224.0): the job open on screen with its
// details and the candidates in its running (each "Candidate n"); the
// company open, written out job by job with what the agency did for it; the
// contact open, by their job title and company. Never salary, contact
// details, or a candidate's or contact's name. Nothing open, or a record
// gone, reads nothing; the open record goes with a chat only.
func TestBolaSeesTheRecordOnScreen(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token

	client := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd", "industry": "Wholesale trade", "about": "Distributes industrial parts across Malaysia."})
	job := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Senior Auditor",
		"description": "Lead statutory audits. Salary RM 9,500 a month. Send CVs to hr@northwind.test."})
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Audit Senior"})
	a.addToJob(token, job.Id, dana.Id)
	contact := a.createContact(token, map[string]any{"companyId": client.Id, "firstName": "Farah", "lastName": "Aziz", "title": "Head of Finance", "email": "farah@northwind.test"})

	type seen struct {
		answer api.AssistantAnswer
		all    string
	}
	ask := func(question string, onScreen map[string]any) seen {
		t.Helper()
		body := map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": question}
		if onScreen != nil {
			body["onScreen"] = onScreen
		}
		res := a.ask(token, body)
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var s seen
		res.JSON(&s.answer)
		asked := aiAnswers(t, a, aiConn, s.answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		var all strings.Builder
		for _, sec := range withTheQuestion(asked) {
			all.WriteString(sec.Title + "\n" + sec.Text + "\n")
		}
		s.all = all.String()
		for _, gone := range []string{"Dana", "Farah", "Aziz", "farah@northwind.test", "hr@northwind.test", "9,500"} {
			assert.NotContains(t, s.all, gone, "no names, contact details or pay reach the AI")
		}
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

	onJob := ask("Who is furthest along here?", map[string]any{"type": "job", "id": job.Id})
	danaLabel := label(onJob, dana.Id)
	require.NotEmpty(t, danaLabel, "the reader gets her name back")
	assert.Contains(t, onJob.all, "Open on the recruiter's screen now\nThe recruiter has this job open: \"this job\"")
	assert.Contains(t, onJob.all, "Its candidates still in the running: "+danaLabel+" (Applied since")
	assert.Contains(t, onJob.all, "The job open on screen: Job\nTitle: Senior Auditor\nEmployer: Northwind Trading Sdn Bhd")
	assert.Contains(t, onJob.all, "The job open on screen: Job description\nLead statutory audits.")

	findHere := ask("Find me candidates for this job", map[string]any{"type": "job", "id": job.Id})
	at := strings.Index(findHere.all, "Possible candidates from HyPlug's own database")
	require.GreaterOrEqual(t, at, 0, "the open job's possible candidates are looked for: %s", findHere.all)
	assert.Contains(t, findHere.all[at:], "For Senior Auditor", "\"this job\" is the one open")
	assert.NotContains(t, findHere.all, "names none of the open jobs", "not asked which job")

	onCompany := ask("How are we doing with them?", map[string]any{"type": "company", "id": client.Id})
	assert.Contains(t, onCompany.all, "The recruiter has the client Northwind Trading Sdn Bhd open: \"this client\"")
	assert.Contains(t, onCompany.all, "Industry: Wholesale trade\nWhat the client does: Distributes industrial parts across Malaysia.")
	assert.Contains(t, onCompany.all, "Jobs for Northwind Trading Sdn Bhd, newest first\n1 jobs (1 open)", "written out job by job though the question does not name them")
	assert.Contains(t, onCompany.all, "- Senior Auditor: open")

	onContact := ask("What roles is this contact hiring for?", map[string]any{"type": "contact", "id": contact.Id})
	assert.Contains(t, onContact.all, "The recruiter has a contact, Contact 2, open (not named here): \"this contact\"")
	assert.Contains(t, onContact.all, "Their job title: Head of Finance. They work at the client Northwind Trading Sdn Bhd.")
	assert.Contains(t, onContact.all, "Jobs for Northwind Trading Sdn Bhd, newest first")

	gone := ask("Anything on this one?", map[string]any{"type": "job", "id": "jo_0000000000000000000000000"})
	assert.NotContains(t, gone.all, "Open on the recruiter's screen now", "a job that is not there: nothing open")
	nothing := ask("How is my week?", nil)
	assert.NotContains(t, nothing.all, "Open on the recruiter's screen now")
	assert.NotContains(t, nothing.all, "Jobs for Northwind", "the client is written out only when named or open")

	res := a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "summary", "onScreen": map[string]any{"type": "job", "id": job.Id}})
	assert.Equal(t, http.StatusBadRequest, res.Status, "the open record goes with a chat only: %s", res.Body)
}
