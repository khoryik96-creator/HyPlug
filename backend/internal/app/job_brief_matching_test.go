package app_test

// What a job's brief changes in its possible candidates and its scores
// (1.308.0). How it is chosen and shown: job_brief_test.go.

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// saidOnTheCall is a client meeting as it is written up: what the job asks
// for, and much that is nobody else's to read.
const saidOnTheCall = `Call on 8 Nov 2026 by Test recruiter

Who attended: Mei Tan, Ravi Kumar (CFO)
Hiring needs:
- Must have run an ERP rollout
- Speaks Mandarin with the factory team
Fees and terms: 22% of a year's pay, RM 3,000 retainer
Budget: RM 15,500 a month
Timing: someone by March
Feedback on candidates: Dana Lim was too junior, says Mei Tan (+60 12-345 6789, mei.tan@northwind.test)
Next steps: Test recruiter sends three CVs on Friday`

// notForTheAI is what of it never leaves the company.
var notForTheAI = []string{"Mei", "Tan", "Ravi", "Dana", "Lim", "Test recruiter", "8 Nov", "345 6789", "@northwind", "22%", "3,000", "retainer", "15,500", "three CVs"}

func TestTheAIScoresACVWithTheJobsBrief(t *testing.T) {
	t.Parallel()
	b := newBriefed(t, matchingOn)
	conn := aiConnFor(t)
	b.createCandidate(b.rec, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	wei := b.createCandidate(b.rec, map[string]any{"firstName": "Wei"})
	withCV(t, b.testApp, conn, b.rec, wei.Id, "Finance manager: led an ERP rollout in three plants")
	application := b.addToJob(b.rec, b.job.Id, wei.Id)
	score := func() api.Match {
		t.Helper()
		items := b.matches(b.rec, "applicationId="+application.Id).Items
		require.Len(t, items, 1)
		return items[0]
	}
	leads := claim("Leads the finance team", api.MatchVerdictMet, "Finance manager")
	plain := aiScores(t, b.testApp, conn, score().Id, scoredWith(leads))
	assert.NotContains(t, strings.ToLower(plain.Job), "brief")

	quiet := b.call(b.mei.Id, "client_meeting", "Hiring needs:\n- A quiet replacement", map[string]any{"sensitive": true})
	b.mustUse(b.job.Id, quiet)
	meeting := b.call(b.mei.Id, "client_meeting", saidOnTheCall)
	assert.False(t, score().Outdated, "a call marked sensitive is never read, nor one nobody chose for this job")
	b.mustUse(b.job.Id, meeting)
	assert.True(t, score().Outdated, "the job asks for more now")

	asked := aiScores(t, b.testApp, conn, b.scoreFit(b.rec, application.Id).Id, scoredWith(leads,
		claim("Must have run an ERP rollout", api.MatchVerdictMet, "led an ERP rollout in three plants"),
		claim("A quiet replacement", api.MatchVerdictMet, "Finance manager")))
	for _, read := range []string{"Job brief from calls with the client", "[Client meeting, ", "- Must have run an ERP rollout", "Speaks Mandarin",
		"someone by March", "was too junior", "Job description:\nLeads the finance team."} {
		assert.Contains(t, asked.Job, read)
	}
	for _, leak := range append(notForTheAI, "quiet") {
		assert.NotContains(t, asked.Job, leak)
	}
	m := score()
	assert.Equal(t, api.MatchStatusDone, m.Status)
	assert.False(t, m.Outdated)
	require.Len(t, m.Reasons, 2, "what the client asked for on the call counts as what the description asks for")
	assert.Equal(t, "Must have run an ERP rollout", m.Reasons[1].Requirement)
	assert.Equal(t, 1, m.Dropped, "said on the call the AI was not sent")

	// It goes by what is read of the calls, however they come and go.
	kept := b.mustEdit(b.rec, meeting, map[string]any{"body": strings.Replace(saidOnTheCall, "Friday", "Monday", 1)})
	assert.False(t, score().Outdated, "what comes next is not what the job asks for")
	b.createCandidate(b.rec, map[string]any{"firstName": "Factory", "lastName": "Team"})
	assert.False(t, score().Outdated, "nor does a candidate added since change it")
	b.mustEdit(b.rec, kept, map[string]any{"body": strings.Replace(saidOnTheCall, "ERP", "payroll", 1)})
	assert.True(t, score().Outdated)
	b.mustEdit(b.rec, b.notesOn(b.rec, "contact", b.mei.Id)[0], map[string]any{"body": saidOnTheCall})
	assert.False(t, score().Outdated)

	owner := b.users[api.RoleOwner].Token
	require.Equal(t, http.StatusCreated, b.bin(owner, map[string]any{"kind": "contact", "id": b.mei.Id}).Status)
	assert.True(t, score().Outdated, "their calls are in the Bin with them")
	require.Equal(t, http.StatusNoContent, b.request(http.MethodPost, "/v1/bin/"+b.binEntryOf(owner, b.mei.Id).Id+"/restore", owner, nil).Status)
	assert.False(t, score().Outdated)
	assert.Zero(t, auditSaying(t, b.tenant, "ERP rollout"), "never what was said")
}

// What the AI is sent of a brief is the same whoever asks for it: names go by
// all that HyPlug knows, not by whom the asker may see.
func TestNobodyIsNamedInTheBriefTheAIReads(t *testing.T) {
	t.Parallel()
	b := newBriefed(t, matchingOn)
	conn := aiConnFor(t)
	owner := b.users[api.RoleOwner].Token
	for _, theirs := range [][2]string{{"Dana", "Lim"}, {"Dana", "Lim Mei Ling"}, {"Finance", "Manager"}} { // the last from a CV read badly
		b.createCandidate(owner, map[string]any{"firstName": theirs[0], "lastName": theirs[1]})
	}
	call := b.call(b.mei.Id, "update_call", "New needs: a Finance Manager like Dana Lim Mei Ling, said mei, or like Dana Lim")
	todaySQL(t, `UPDATE note SET created_at = '2026-06-10T17:30:00Z' WHERE id = $1`, call.Id)
	b.mustUse(b.job.Id, call)
	wei := b.createCandidate(b.rec, map[string]any{"firstName": "Wei"})
	withCV(t, b.testApp, conn, b.rec, wei.Id, "Finance manager of three plants")
	application := b.addToJob(b.rec, b.job.Id, wei.Id)

	want := "[Update call, 11 June 2026]\nNew needs: a Finance Manager like [name removed], said [name removed], or like [name removed]\n"
	score := b.matches(b.rec, "applicationId="+application.Id).Items[0]
	asked := aiScores(t, b.testApp, conn, score.Id, scoredWith(claim("Leads the finance team", api.MatchVerdictMet, "Finance manager")))
	assert.Contains(t, asked.Job, want)

	b.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	score = b.scoreFit(b.rec, application.Id)
	assert.False(t, score.Outdated)
	asked = aiScores(t, b.testApp, conn, score.Id, scoredWith(claim("Leads the finance team", api.MatchVerdictMet, "Finance manager")))
	assert.Contains(t, asked.Job, want, "asked by someone who may not see Dana Lim")
}

// Someone nothing but the brief describes is a possible candidate, and a job
// with a brief needs no description to be looked for.
func TestPossibleCandidatesAreLookedForWithTheJobsBrief(t *testing.T) {
	t.Parallel()
	b := newBriefed(t, matchingOn)
	conn := aiConnFor(t)
	aina := b.createCandidate(b.rec, map[string]any{"firstName": "Aina", "currentTitle": "Cost Accountant"})
	withCV(t, b.testApp, conn, b.rec, aina.Id, "Cost accountant: smelter costing, hydrometallurgy plant ledgers")
	found := func(jobID string) bool {
		t.Helper()
		return suggested(suggestionsFor(t, b.testApp, b.rec, jobID))[aina.Id].CandidateId != ""
	}
	require.False(t, found(b.job.Id), "nothing they share")
	asks := b.call(b.mei.Id, "bd_call", "Hiring needs:\n- Smelter costing\n- Hydrometallurgy plant ledgers\nFees and terms: Cost accountants at 18%")
	b.mustUse(b.job.Id, asks)
	list := suggestionsFor(t, b.testApp, b.rec, b.job.Id)
	require.Contains(t, suggested(list), aina.Id)
	require.NotNil(t, list.JobBrief)
	assert.True(t, *list.JobBrief)

	bare := b.createJob(b.rec, map[string]any{"companyId": b.company.Id, "title": "Clerk"})
	check := func() *response {
		return b.request(http.MethodPost, "/v1/matches/scope-checks", b.rec, map[string]any{"jobId": bare.Id, "count": 30})
	}
	empty := suggestionsFor(t, b.testApp, b.rec, bare.Id)
	assert.True(t, empty.NeedsText)
	assert.Nil(t, empty.JobBrief, "left out without one")
	res := check()
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "job brief")
	b.mustUse(bare.Id, asks)
	assert.False(t, suggestionsFor(t, b.testApp, b.rec, bare.Id).NeedsText)
	assert.True(t, found(bare.Id))
	require.Equal(t, http.StatusAccepted, check().Status)
	asked := rankAsked(t, b.tenant, bare.Id)
	require.Len(t, asked, 1)
	assert.Contains(t, asked[0].Requirements, "- Smelter costing")
	assert.NotContains(t, asked[0].Requirements, "18%")
	assert.NotContains(t, asked[0].Requirements, "Job description")

	// The same calls for whoever may read the job, theirs or not.
	b.mustEdit(b.rec, asks, map[string]any{"jobBrief": false})
	assert.True(t, suggestionsFor(t, b.testApp, b.rec, bare.Id).NeedsText, "no longer a brief")
	assert.False(t, found(b.job.Id))
}

// The AI reads nobody twice for a job, until the job's brief is another one
// than it read them with; its description changing has never been that.
func TestPossibleCandidatesAreReadAgainWithAnotherBrief(t *testing.T) {
	t.Parallel()
	b := newBriefed(t, bigAllowance)
	conn := aiConnFor(t)
	var ids []string
	for _, name := range []string{"Aina", "Farah"} {
		c := b.createCandidate(b.rec, map[string]any{"firstName": name, "currentTitle": "Finance Manager"})
		withCV(t, b.testApp, conn, b.rec, c.Id, "Finance manager: leads a finance team, month-end closing. "+name)
		ids = append(ids, c.Id)
	}
	b.createCandidate(b.rec, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	_, err := testutil.Current.Admin.Exec(context.Background(), `DELETE FROM match_auto_profile WHERE tenant_id = $1`, b.tenant) // their own checks aside
	require.NoError(t, err)
	// check presses the button: who is read, what for, and how they rate.
	check := func() (sent int, needs string) {
		t.Helper()
		res := b.request(http.MethodPost, "/v1/matches/scope-checks", b.rec, map[string]any{"jobId": b.job.Id, "count": 30})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var started api.ScopeCheckStarted
		res.JSON(&started)
		for _, one := range rankAsked(t, b.tenant, b.job.Id) {
			needs = one.Requirements
			answerScope(t, b.testApp, b.tenant, b.job.Id, map[string]int{ids[0]: 80, ids[1]: 60})
		}
		return started.Sent, needs
	}
	outdated := func() (n int) {
		t.Helper()
		for _, s := range suggestionsFor(t, b.testApp, b.rec, b.job.Id).Items {
			if r, err := s.Scope.Get(); err == nil && r.Outdated != nil && *r.Outdated {
				n++
			}
		}
		return n
	}
	sent, needs := check()
	assert.Equal(t, 2, sent)
	assert.NotContains(t, needs, "Job brief")
	job := b.request(http.MethodPatch, "/v1/jobs/"+b.job.Id, b.rec, map[string]any{"version": b.job.Version, "description": "Leads the finance team of a trading group."})
	require.Equal(t, http.StatusOK, job.Status, "%s", job.Body)
	sent, _ = check()
	assert.Zero(t, sent, "read once, whatever its description says since")
	assert.Zero(t, outdated())

	meeting := b.call(b.mei.Id, "client_meeting", saidOnTheCall)
	b.mustUse(b.job.Id, meeting)
	assert.Equal(t, 2, outdated(), "read before the client said what they want")
	sent, needs = check()
	assert.Equal(t, 2, sent)
	assert.Contains(t, needs, "- Must have run an ERP rollout")
	for _, leak := range notForTheAI {
		assert.NotContains(t, needs, leak)
	}
	assert.Zero(t, outdated())
	sent, _ = check()
	assert.Zero(t, sent)

	require.Equal(t, http.StatusNoContent, b.request(http.MethodDelete, "/v1/jobs/"+b.job.Id+"/briefs/"+meeting.Id, b.rec, nil).Status)
	assert.Equal(t, 2, outdated(), "without it, the job is another again")
	sent, needs = check()
	assert.Equal(t, 2, sent)
	assert.NotContains(t, needs, "Job brief")
}

// Whom the AI found to fit stands at the top of the list. Once the brief is
// another one a check reads them again first, also when nothing of the job finds
// them any more: else they would stand there with a score of another brief.
func TestWhoFittedWithAnotherBriefIsReadAgainFirst(t *testing.T) {
	t.Parallel()
	b := newBriefed(t, bigAllowance)
	conn := aiConnFor(t)
	owner, fits, ids := b.users[api.RoleOwner].Token, map[string]int{}, map[string]string{}
	person := func(token, cv string, fit int) string {
		t.Helper()
		c := b.createCandidate(token, map[string]any{"firstName": "Wei", "currentTitle": "Finance Manager"})
		withCV(t, b.testApp, conn, token, c.Id, cv)
		fits[c.Id], ids[cv] = fit, c.Id
		return cv
	}
	describe := func(text string) {
		t.Helper()
		res := b.request(http.MethodPatch, "/v1/jobs/"+b.job.Id, b.rec, map[string]any{"version": b.job.Version, "description": text})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&b.job)
	}
	press := func(token string) int {
		t.Helper()
		res := b.request(http.MethodPost, "/v1/matches/scope-checks", token, map[string]any{"jobId": b.job.Id, "count": 30})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var started api.ScopeCheckStarted
		res.JSON(&started)
		return started.Sent
	}
	check := func(token string) (read []string) { // whose CVs are read, in this order
		t.Helper()
		press(token)
		assert.Zero(t, press(token), "nobody twice while the answer is awaited")
		for _, one := range rankAsked(t, b.tenant, b.job.Id) {
			for _, c := range one.Candidates {
				read = append(read, c.Cv)
				assert.Equal(t, "Current title: Finance Manager", c.Profile)
			}
			answerScope(t, b.testApp, b.tenant, b.job.Id, fits)
		}
		return read
	}
	describe("Runs the harbour pilots.")
	planner := person(b.rec, "Planned the harbour pilots", 60)
	mate := person(b.rec, "Mate of the harbour pilots", 70)
	cook := person(b.rec, "Cooked for the harbour pilots", 20)
	chief := person(owner, "Chief of the harbour pilots", 90)
	assert.ElementsMatch(t, []string{planner, mate, cook, chief}, check(owner))
	var list []string
	for _, s := range suggestionsFor(t, b.testApp, owner, b.job.Id).Items {
		list = append(list, s.CandidateId)
	}
	assert.Equal(t, []string{ids[chief], ids[mate], ids[planner], ids[cook]}, list, "the best at the top")

	describe("Closes the books.")
	clerk := person(b.rec, "Closes the books every month", 40)
	brief := b.call(b.mei.Id, "bd_call", "Hiring needs: closes the books of a group")
	b.mustUse(b.job.Id, brief)
	b.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	assert.Equal(t, []string{mate, planner, clerk}, check(b.rec), "whom this recruiter may see, those read before first")
	assert.Equal(t, []string{chief}, check(owner), "the weak one is not found any more, and not read for it")
	assert.Empty(t, check(owner), "each once")

	// Without the brief the job is another again: not for those on it, nor marked not for it.
	require.Equal(t, http.StatusNoContent, b.request(http.MethodDelete, "/v1/jobs/"+b.job.Id+"/briefs/"+brief.Id, owner, nil).Status)
	b.addToJob(owner, b.job.Id, ids[chief])
	res := b.request(http.MethodPut, "/v1/matches/dismissals", owner, map[string]any{"jobId": b.job.Id, "candidateId": ids[planner]})
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	assert.Equal(t, []string{mate, clerk}, check(owner))
}

// The meaning of a job is read from its brief too, under the heading the AI
// worker looks for: what it asks for, a line each, before its description.
func TestAJobsBriefIsReadByMeaning(t *testing.T) {
	t.Parallel()
	b := newBriefed(t, bigAllowance)
	conn := aiConnFor(t)
	b.createCandidate(b.rec, map[string]any{"firstName": "Aina", "currentTitle": "Finance Manager"})
	meaningStatus(t, b.testApp, b.rec) // starts the read-through
	runSweepNow(t, b.testApp, b.tenant)
	readByMeaning(t, b.testApp, conn, b.tenant)
	read := func() (string, bool) {
		t.Helper()
		suggestionsFor(t, b.testApp, b.rec, b.job.Id)
		asked, ok := readSearch(t, b.testApp, conn, b.tenant, api.MeaningUnderstood{Role: str("finance manager"), Family: str("finance management")})
		return asked.Body, ok
	}
	body, ok := read()
	require.True(t, ok)
	assert.Equal(t, "Leads the finance team.", body)
	again, ok := read()
	assert.False(t, ok, "once: %q", again)
	b.mustUse(b.job.Id, b.call(b.mei.Id, "client_meeting", saidOnTheCall))
	body, ok = read()
	require.True(t, ok, "another job to look for")
	assert.Equal(t, "Job brief from calls with the client:\n- Must have run an ERP rollout\n- Speaks Mandarin with the factory team\n\nJob description:\nLeads the finance team.", body)
}

// Two contacts, or two clients, that turn out to be one keep their calls, and
// a job keeps its brief.
func TestAJobKeepsItsBriefThroughAMerge(t *testing.T) {
	t.Parallel()
	b := newBriefed(t)
	owner := b.users[api.RoleOwner].Token
	twin := b.createContact(b.rec, map[string]any{"companyId": b.company.Id, "firstName": "Mei", "lastName": "Tan Hui"})
	call := b.call(twin.Id, "bd_call", "Hiring needs: Finance Manager")
	b.mustUse(b.job.Id, call)
	res := b.request(http.MethodPost, "/v1/contacts/"+b.mei.Id+"/merge", owner, map[string]any{"duplicateId": twin.Id, "version": b.mei.Version})
	require.Less(t, res.Status, 300, "%s", res.Body)
	list := b.briefs(b.rec, b.job.Id)
	require.Len(t, list, 1)
	assert.True(t, list[0].Used)
	assert.Equal(t, b.mei.Id, list[0].Contact.Id, "whoever they are now")

	again := b.createCompany(b.rec, map[string]any{"name": "Northwind Trading"})
	siti := b.createContact(b.rec, map[string]any{"companyId": again.Id, "firstName": "Siti"})
	other := b.createJob(b.rec, map[string]any{"companyId": again.Id, "title": "Finance Executive"})
	theirs := b.call(siti.Id, "update_call", "Roles update: Finance Executive")
	b.mustUse(other.Id, theirs)
	res = b.request(http.MethodPost, "/v1/companies/"+b.company.Id+"/merge", owner, map[string]any{"duplicateId": again.Id, "version": b.company.Version})
	require.Less(t, res.Status, 300, "%s", res.Body)
	assert.Equal(t, []string{theirs.Id}, b.used(other.Id))
	assert.Equal(t, []string{call.Id}, b.used(b.job.Id))
	assert.Len(t, b.briefs(b.rec, b.job.Id), 2, "one client's calls now, for each of its jobs")
}
