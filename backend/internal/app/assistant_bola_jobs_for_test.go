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

// The questions the web sends when a record is dropped on Bola (1.225.0):
// what Bola reads hangs on their wording, so they are locked here.
const (
	dropCandidate = "Summarise this candidate and match them to my open jobs"
	dropCV        = "Summarise this CV and match this candidate to my open jobs"
	dropJob       = "Find candidates for this job"
	dropCompany   = "How are we doing with this client?"
	dropContact   = "What roles is this contact hiring for?"
)

const jobsToMatchTitle = "Open jobs to match "

// bolaSeen is what one chat question sent to the AI.
type bolaSeen struct {
	answer   api.AssistantAnswer
	all      string // every section's title and text
	question string
}

func (s bolaSeen) label(id string) string {
	for _, p := range s.answer.People {
		if p.CandidateId == id {
			return p.Label
		}
	}
	return ""
}

// bolaAsk sends a chat question and plays the AI worker answering it.
func bolaAsk(t *testing.T, a *testApp, aiConn *pgx.Conn, token string, body map[string]any) bolaSeen {
	t.Helper()
	body["subjectType"], body["subjectId"], body["kind"] = "chat", "me", "question"
	res := a.ask(token, body)
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var s bolaSeen
	res.JSON(&s.answer)
	asked := aiAnswers(t, a, aiConn, s.answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	var all strings.Builder
	for _, sec := range withTheQuestion(asked) {
		all.WriteString(sec.Title + "\n" + sec.Text + "\n")
	}
	s.all, s.question = all.String(), asked.Question.MustGet()
	return s
}

// A candidate dropped on Bola (1.225.0): read in full as "Candidate n", with
// the jobs they are on (and their stage) and the open jobs to match them
// against: the ones the hourly check noted for them first, never a closed
// one, one gone, or one they were marked not for. No search for others, even
// with a job open on screen; no names, contact details or pay anywhere.
func TestBolaMatchesADroppedCandidateToOpenJobs(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token

	client := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	auditor := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Senior Auditor",
		"description": "Lead statutory audits under MFRS.\nSalary: RM 9,500 a month. Send CVs to hr@northwind.test or +60 3-2161 0000."})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/jobs/"+auditor.Id+"/salary", token, map[string]any{
		"expectedVersion": 0, "range": map[string]any{"min": "13579", "currency": "MYR", "period": "month"},
	}).Status)
	finance := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Finance Manager", "description": "Own month-end closing."})
	tax := a.createJob(owner, map[string]any{"companyId": client.Id, "title": "Tax Consultant", "description": "Corporate tax filings for SMEs."})
	payroll := a.createJob(owner, map[string]any{"companyId": client.Id, "title": "Payroll Lead", "description": "Run payroll."})
	associate := a.createJob(owner, map[string]any{"companyId": client.Id, "title": "Audit Associate", "description": "Fieldwork."})

	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Audit Senior", "email": "dana.lim@example.com", "phone": "+60 12-987 6543"})
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/candidates/"+dana.Id+"/compensation", token, map[string]any{
		"expectedVersion": 0, "currentSalary": map[string]any{"amount": "8765", "currency": "MYR", "period": "month"}, "expectedSalary": nil,
	}).Status)
	withCV(t, a, aiConn, token, dana.Id, "Dana Lim, dana.lim@example.com, 012-987 6543. Audit senior at Contoh PLT: statutory audits of manufacturing groups. Expected salary RM 11,000.")
	a.addToJob(token, finance.Id, dana.Id)

	note := func(jobID, ago string) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `INSERT INTO match_alert (tenant_id, job_id, candidate_id, found_at)
			VALUES ($1, $2, $3, now() - $4::interval)`, tenant.ID, jobID, dana.Id, ago)
		require.NoError(t, err)
	}
	note(tax.Id, "1 hour")
	note(payroll.Id, "2 hours")
	note(associate.Id, "3 hours")
	note("jo_0000000000000000000000000", "4 hours") // a job gone (or one the user may not see)
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job_order SET status = 'closed' WHERE id = $1`, payroll.Id)
	require.NoError(t, err)
	res := a.request(http.MethodPut, "/v1/matches/dismissals", token, map[string]any{"jobId": associate.Id, "candidateId": dana.Id})
	require.Less(t, res.Status, 300, "%s", res.Body)
	// Two of the recruiter's own open jobs, never noted by the hourly check: one she was marked not for, one she was rejected from.
	internal := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Internal Auditor", "description": "Review internal controls."})
	res = a.request(http.MethodPut, "/v1/matches/dismissals", token, map[string]any{"jobId": internal.Id, "candidateId": dana.Id})
	require.Less(t, res.Status, 300, "%s", res.Body)
	accountant := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Group Accountant", "description": "Consolidation."})
	require.Equal(t, http.StatusOK, a.move(token, a.addToJob(token, accountant.Id, dana.Id), map[string]any{"stage": "rejected", "reason": "client_rejected"}).Status)

	noOneNamed := func(s bolaSeen) {
		t.Helper()
		for _, gone := range []string{"Dana", "Lim", "dana.lim@example.com", "987 6543", "hr@northwind.test", "2161 0000", "9,500", "13579", "8765", "11,000", "RM"} {
			assert.NotContains(t, s.all, gone, "no names, contact details or pay reach the AI")
			assert.NotContains(t, s.question, gone)
		}
	}

	got := bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCandidate, "candidateId": dana.Id, "onScreen": map[string]any{"type": "job", "id": auditor.Id}})
	danaLabel := got.label(dana.Id)
	require.NotEmpty(t, danaLabel, "the reader gets her name back")
	assert.Equal(t, dropCandidate, got.question)
	assert.Contains(t, got.all, "Read for this question: "+danaLabel)
	assert.Contains(t, got.all, "statutory audits of manufacturing groups", "her CV")
	at := strings.Index(got.all, jobsToMatchTitle+danaLabel+" against\n")
	require.GreaterOrEqual(t, at, 0, "%s", got.all)
	section := got.all[at:]
	assert.Contains(t, section, danaLabel+" is already on these jobs")
	assert.Contains(t, section, "- Finance Manager at Northwind Trading Sdn Bhd: Applied")
	assert.Contains(t, section, "1. Tax Consultant at Northwind Trading Sdn Bhd (status open; openings 1); noted as a strong or good match by the hourly check")
	assert.Contains(t, section, "Corporate tax filings for SMEs.")
	assert.Contains(t, section, "Senior Auditor at Northwind Trading Sdn Bhd (status open; openings 1)\n   Description: Lead statutory audits under MFRS.")
	assert.NotContains(t, section, ". Finance Manager", "a job she is on is not one to match")
	assert.NotContains(t, section, "Payroll Lead", "a closed job is left out")
	assert.NotContains(t, section, "Audit Associate", "a job she was marked not for is left out")
	assert.NotContains(t, section, ". Internal Auditor at", "one of the recruiter's own she was marked not for is left out too")
	assert.NotContains(t, section, "Group Accountant at", "and one she was rejected from")
	assert.NotContains(t, got.all, "Possible candidates from HyPlug's own database", "matching her to jobs is no search for others, even with a job open")
	noOneNamed(got)

	typed := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Which of my jobs suit her?", "candidateId": dana.Id})
	assert.Contains(t, typed.all, jobsToMatchTitle+danaLabel+" against", "typed with her page open: the same")
	named := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Match her to the Audit Associate job", "candidateId": dana.Id})
	assert.Contains(t, named.all, jobsToMatchTitle+danaLabel+" against\n", "%s", named.all)
	assert.Contains(t, named.all, "1. Audit Associate at Northwind Trading Sdn Bhd", "the job the question names is weighed, first, though never noted or hers")
	plain := bolaAsk(t, a, aiConn, token, map[string]any{"question": "Is this candidate any good?", "candidateId": dana.Id})
	assert.NotContains(t, plain.all, jobsToMatchTitle, "only when asked which jobs suit her")
}

// A CV dropped on Bola (1.225.0) is read instead of the candidate's newest
// one, until the candidate is dropped again (1.241.0: drops are marked
// dropped, as the web sends them); a file of anyone else reads no CV text at all. The CV goes only with
// its candidate, in a chat.
func TestBolaReadsTheCVDroppedOnIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token

	mei := a.createCandidate(token, map[string]any{"firstName": "Mei", "lastName": "Tan", "currentTitle": "Payroll Executive"})
	older := withCV(t, a, aiConn, token, mei.Id, "Payroll executive: EPF, SOCSO and PCB submissions for 400 staff.")
	res := a.upload("/v1/candidates/"+mei.Id+"/documents", token, "original", "cv-2026.pdf", pdfWith("newest"))
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var newer api.Document
	res.JSON(&newer)
	answerAIJob(t, a, aiConn, claimAIJobFor(t, aiConn, newer.Id), api.JobKindDocumentTextExtracted, extractedText(newer.Id, "Payroll executive: newest CV, HR systems migration."))
	arif := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Data Engineer"})
	his := withCV(t, a, aiConn, token, arif.Id, "Data engineer: Spark pipelines on Databricks.")

	dropped := bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCV, "candidateId": mei.Id, "documentId": older, "dropped": true})
	assert.Equal(t, dropCV, dropped.question)
	assert.Contains(t, dropped.all, "EPF, SOCSO and PCB submissions", "the CV dropped")
	assert.NotContains(t, dropped.all, "HR systems migration", "not her newest")
	assert.Contains(t, dropped.all, jobsToMatchTitle+dropped.label(mei.Id)+" against")

	newest := bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCandidate, "candidateId": mei.Id, "dropped": true})
	assert.Contains(t, newest.all, "HR systems migration", "a candidate dropped: their newest CV")

	someoneElse := bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCV, "candidateId": mei.Id, "documentId": his, "dropped": true})
	assert.Contains(t, someoneElse.all, "Current title: Payroll Executive", "she is still read")
	assert.NotContains(t, someoneElse.all, "Spark pipelines", "never another candidate's file")
	assert.NotContains(t, someoneElse.all, "HR systems migration", "nor her own newest in its place")

	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": dropCV, "documentId": older})
	require.Equal(t, http.StatusBadRequest, res.Status, "a CV goes with its candidate: %s", res.Body)
	assert.Equal(t, api.ErrorCodeVALIDATIONFAILED, res.Error().Error.Code)
	res = a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": mei.Id, "kind": "summary", "documentId": older})
	assert.Equal(t, http.StatusBadRequest, res.Status, "a dropped CV goes with a chat only: %s", res.Body)
}

// Without jobs:read, Bola says it could not read the jobs; a candidate the
// user may not see is not read, matched or searched for.
func TestBolaMatchesOnlyWhatTheUserMaySee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	token, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token

	client := a.createCompany(token, map[string]any{"name": "Bluewater Logistics"})
	job := a.createJob(token, map[string]any{"companyId": client.Id, "title": "Warehouse Supervisor", "description": "Run a 40-person warehouse shift."})
	farah := a.createCandidate(token, map[string]any{"firstName": "Farah", "lastName": "Aziz", "currentTitle": "Shift Lead"})
	arif := a.createCandidate(owner, map[string]any{"firstName": "Arif", "lastName": "Rahman", "currentTitle": "Forklift Trainer"})

	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionJobsRead)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	noJobs := bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCandidate, "candidateId": farah.Id})
	label := noJobs.label(farah.Id)
	require.NotEmpty(t, label)
	assert.Contains(t, noJobs.all, jobsToMatchTitle+label+" against\nNot read: the recruiter may not see jobs.")
	assert.NotContains(t, noJobs.all, "Warehouse Supervisor at", "no job is listed")

	a.setRole(owner, "recruiter", map[string]any{"version": 1, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	notTheirs := bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCandidate, "candidateId": arif.Id, "onScreen": map[string]any{"type": "job", "id": job.Id}})
	assert.NotContains(t, notTheirs.all, "Forklift Trainer", "another recruiter's candidate is not read")
	assert.NotContains(t, notTheirs.all, jobsToMatchTitle, "nor matched to jobs")
	assert.NotContains(t, notTheirs.all, "Possible candidates from HyPlug's own database", "nor turned into a search for the job open")
	assert.Contains(t, bolaAsk(t, a, aiConn, token, map[string]any{"question": dropCandidate, "candidateId": farah.Id}).all,
		"Warehouse Supervisor at Bluewater Logistics", "their own candidate still is")
}

// A job dropped on Bola (1.225.0) finds its possible candidates though it is
// on hold, or older than the newest open jobs a question may name; a job of
// another company finds none. A dropped company or contact reads it as the
// one open on screen.
func TestBolaFindsCandidatesForADroppedJob(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter]

	client := a.createCompany(rec.Token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	held := a.createJob(rec.Token, map[string]any{"companyId": client.Id, "title": "Senior Auditor", "description": "Lead statutory audits."})
	res := a.request(http.MethodPatch, "/v1/jobs/"+held.Id, rec.Token, map[string]any{"version": held.Version, "status": "on_hold"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	older := a.createJob(rec.Token, map[string]any{"companyId": client.Id, "title": "Tax Consultant", "description": "Corporate tax filings."})
	contact := a.createContact(rec.Token, map[string]any{"companyId": client.Id, "firstName": "Farah", "lastName": "Aziz", "title": "Head of Finance"})
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO job_order (tenant_id, company_id, title, owner_id, created_by)
		SELECT $1, $2, 'Clerk ' || n, $3, $3 FROM generate_series(1, 300) n`, tenant.ID, client.Id, rec.ID)
	require.NoError(t, err)

	elsewhere := testutil.Current.NewTenant(t, api.RoleRecruiter)
	theirToken := elsewhere.Users[api.RoleRecruiter].Token
	theirJob := a.createJob(theirToken, map[string]any{"companyId": a.createCompany(theirToken, map[string]any{"name": "Bluewater Logistics"}).Id, "title": "Fleet Manager"})

	find := func(jobID string) string {
		t.Helper()
		return bolaAsk(t, a, aiConn, rec.Token, map[string]any{"question": dropJob, "onScreen": map[string]any{"type": "job", "id": jobID}}).all
	}
	onHold := find(held.Id)
	require.Contains(t, onHold, "Possible candidates from HyPlug's own database")
	assert.Contains(t, onHold, "For Senior Auditor at Northwind Trading Sdn Bhd", "an on-hold job dropped")
	assert.NotContains(t, onHold, "names none of the open jobs")
	assert.Contains(t, find(older.Id), "For Tax Consultant at Northwind Trading Sdn Bhd", "a job older than the newest 300 open")
	notTheirs := find(theirJob.Id)
	assert.NotContains(t, notTheirs, "Fleet Manager", "another company's job finds none")

	company := bolaAsk(t, a, aiConn, rec.Token, map[string]any{"question": dropCompany, "onScreen": map[string]any{"type": "company", "id": client.Id}})
	assert.Contains(t, company.all, "The recruiter has the client Northwind Trading Sdn Bhd open: \"this client\"")
	who := bolaAsk(t, a, aiConn, rec.Token, map[string]any{"question": dropContact, "onScreen": map[string]any{"type": "contact", "id": contact.Id}})
	assert.Contains(t, who.all, "Their job title: Head of Finance.")
	assert.NotContains(t, who.all, "Farah")
}
