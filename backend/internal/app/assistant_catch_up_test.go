package app_test

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// catchUpSent asks for Catch me up and plays the AI worker: what it was sent,
// and the answer as the asker then sees it.
func (a *testApp) catchUpSent(token, subjectType, subjectID string) (string, api.AssistantAnswer) {
	a.t.Helper()
	res := a.ask(token, map[string]any{"subjectType": subjectType, "subjectId": subjectID, "kind": "catch_up"})
	require.Equal(a.t, http.StatusAccepted, res.Status, "%s", res.Body)
	var queued api.AssistantAnswer
	res.JSON(&queued)
	asked := aiAnswers(a.t, a, aiConnFor(a.t), queued.Id, api.AssistantAnsweredJob{
		Answer: nullable.NewNullableWithValue("**Where things stand**\n- At interview."), Error: nullable.NewNullNullable[string](),
		Model: nullable.NewNullableWithValue("fixture"), InputTokens: 10, OutputTokens: 5,
	})
	assert.Equal(a.t, api.AssistantKindCatchUp, asked.Kind)
	sent, err := json.Marshal(asked.Sections)
	require.NoError(a.t, err)
	for _, got := range a.answers(token, subjectType, subjectID) {
		if got.Id == queued.Id {
			return string(sent), got
		}
	}
	a.t.Fatalf("the catch-up %s is not in the asker's answers", queued.Id)
	return "", api.AssistantAnswer{}
}

func (a *testApp) plainCatchUp(token, subjectType, subjectID string, want int) api.AssistantCatchUp {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/assistant/catch-up?subjectType="+subjectType+"&subjectId="+subjectID, token, nil)
	require.Equal(a.t, want, res.Status, "%s", res.Body)
	var out api.AssistantCatchUp
	if want == http.StatusOK {
		res.JSON(&out)
	}
	return out
}

// catchUpRecord is a candidate on a job with a history of every kind: a
// salary, notes (one sensitive, one with a reminder), a call, an interview
// with feedback, and the client's answer on a shortlist link.
type catchUpRecord struct {
	sj        shortlistJob
	siti      api.Candidate
	interview api.Interview
}

func (a *testApp) catchUpRecord(token, tenantID, interviewer string) catchUpRecord {
	a.t.Helper()
	sj := a.shortlistJob(token, tenantID, map[string]map[string]any{"Siti": {}, "Wei": {}})
	siti := sj.candidates["Siti"]
	require.Equal(a.t, http.StatusOK, a.request(http.MethodPut, "/v1/candidates/"+siti.Id+"/compensation", token, map[string]any{
		"expectedVersion": 0, "currentSalary": map[string]any{"amount": "8765", "currency": "MYR", "period": "month"}, "expectedSalary": nil,
	}).Status)
	day := time.Now().In(a.deps.Config.TimeZone).AddDate(0, 0, 2).Format(time.DateOnly)
	note := func(body map[string]any) {
		body["subjectType"], body["subjectId"] = "candidate", siti.Id
		a.mustNote(token, body)
	}
	note(map[string]any{"kind": "call", "body": "Called Siti Tan on +60 12-345 6789 (siti.home@mail.test). Keen on the finance role.\n" +
		"Her IC is 900101-14-5678; another agency offered her lapan ribu.\nExpected salary: RM 8,765."})
	note(map[string]any{"body": "Prefers a hybrid arrangement", "reminders": []string{day}})
	note(map[string]any{"body": "Secret: leaving over a pay dispute, package 7,431", "sensitive": true})

	start := time.Now().UTC().Add(48 * time.Hour).Truncate(time.Minute)
	iv := a.interview(http.MethodPost, "/v1/applications/"+sj.apps["Siti"].Id+"/interviews", token, map[string]any{
		"title": "First interview", "startsAt": start, "durationMinutes": 60, "mode": "video", "interviewerIds": []string{interviewer},
	}, http.StatusCreated)

	created, link := a.makeShortlist(token, sj.job.Id, map[string]any{"candidates": []any{
		map[string]any{"applicationId": sj.apps["Wei"].Id, "documentId": sj.cvs["Wei"]},
	}}, http.StatusCreated)
	res := a.clientAnswer(link, created.Shortlist.Candidates[0].Id, map[string]any{"decision": "approved", "comment": "Call me on 019-888 7777 to set up a meeting."})
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	return catchUpRecord{sj: sj, siti: siti, interview: iv}
}

func TestCatchMeUpSendsTheAINoSalarySensitiveNotesOrContactDetails(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleHiringManager)
	token, manager := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleHiringManager]
	r := a.catchUpRecord(token, tenant.ID, manager.ID)
	a.interview(http.MethodPut, "/v1/interviews/"+r.interview.Id+"/feedback", manager.Token,
		map[string]any{"recommendation": "yes", "comments": "Good on month-end close; Siti asked for RM 9,100, call 012-777 8888."}, http.StatusOK)

	sent, answer := a.catchUpSent(token, "candidate", r.siti.Id)
	for _, leak := range []string{
		"Siti", "siti.home@mail.test", string(r.siti.Email.MustGet()), "345 6789", "123456789", "8765", "8,765", "900101", "5678",
		"lapan ribu", "Secret", "pay dispute", "7,431", "9,100", "777 8888",
	} {
		assert.NotContains(t, sent, leak, "never a salary, a sensitive note, contact details or the name")
	}
	for _, kept := range []string{
		"Keen on the finance role", "Prefers a hybrid arrangement", "Call:", "Good on month-end close",
		"the candidate for Finance Manager at Maju Bhd moved from Submitted to the client to Interview",
		"First interview with the candidate for Finance Manager at Maju Bhd (scheduled)",
		"Reminder: Prefers a hybrid arrangement", "Candidate profile", "Today",
	} {
		assert.Contains(t, sent, kept)
	}
	assert.NotContains(t, sent, "Call me on", "the client's answer was about another candidate")
	assert.Equal(t, "1 note, 1 call, 1 interview, 3 stage moves, 1 open task", answer.Read.MustGet(), "what it read, in words")
	assert.Equal(t, "**Where things stand**\n- At interview.", answer.Answer.MustGet())
	assert.Equal(t, api.AssistantKindCatchUp, answer.Kind)

	t.Run("on a job, its candidates are numbered and the client's comment has no number", func(t *testing.T) {
		a.mustNote(token, map[string]any{"subjectType": "job", "subjectId": r.sj.job.Id, "kind": "client_meeting",
			"body": "Aisyah wants Siti Tan and Wei Tan met this week; budget RM 12,000."})
		sent, answer := a.catchUpSent(token, "job", r.sj.job.Id)
		for _, leak := range []string{"Siti", "Wei Tan", "12,000", "019-888", "888 7777"} {
			assert.NotContains(t, sent, leak)
		}
		assert.Regexp(t, `wants Candidate \d and Candidate \d met this week`, sent, "Siti Tan and Wei Tan share a surname, not a number")
		assert.Contains(t, sent, "the client approved Candidate")
		assert.Contains(t, sent, "Their comment: Call me on [phone removed] to set up a meeting.")
		assert.Contains(t, answer.Read.MustGet(), "1 client comment")
	})

	t.Run("not for a candidate's job", func(t *testing.T) {
		res := a.ask(token, map[string]any{"subjectType": "application", "subjectId": r.sj.apps["Siti"].Id, "kind": "catch_up"})
		assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	})
}

func TestCatchMeUpReadsOnlyWhatTheAskerMaySee(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleHiringManager, api.RoleSourcer)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	manager, sourcer := tenant.Users[api.RoleHiringManager], tenant.Users[api.RoleSourcer]
	r := a.catchUpRecord(owner, tenant.ID, manager.ID)
	res := a.request(http.MethodPatch, "/v1/interviews/"+r.interview.Id, owner, map[string]any{
		"version": r.interview.Version, "interviewerIds": []string{manager.ID, sourcer.ID},
	})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	a.interview(http.MethodPut, "/v1/interviews/"+r.interview.Id+"/feedback", manager.Token,
		map[string]any{"recommendation": "strong_yes", "comments": "Manager's view: hire."}, http.StatusOK)

	ownerSent, ownerAnswer := a.catchUpSent(owner, "candidate", r.siti.Id)
	assert.Contains(t, ownerSent, "Manager's view: hire.", "those who schedule see all the feedback")
	assert.NotContains(t, ownerSent, "pay dispute", "sensitive notes stay out even for those who may read them")
	assert.Contains(t, ownerAnswer.Read.MustGet(), "1 open task", "the owner's own reminder")

	t.Run("an interviewer who has not given feedback reads nobody else's", func(t *testing.T) {
		sent, _ := a.catchUpSent(sourcer.Token, "candidate", r.siti.Id)
		assert.NotContains(t, sent, "Manager's view")
		assert.NotContains(t, sent, "Feedback")
		assert.Contains(t, sent, "First interview with the candidate for Finance Manager", "the interview itself is there")
	})

	t.Run("only one's own tasks", func(t *testing.T) {
		sent, answer := a.catchUpSent(recruiter, "candidate", r.siti.Id)
		assert.NotContains(t, sent, "Reminder: Prefers a hybrid arrangement")
		assert.NotContains(t, answer.Read.MustGet(), "open task")
	})

	t.Run("without notes:read, no notes", func(t *testing.T) {
		a.setRole(owner, "recruiter", map[string]any{
			"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesRead),
			"candidateScope": "all", "jobCandidates": true,
		}, http.StatusOK)
		sent, answer := a.catchUpSent(recruiter, "candidate", r.siti.Id)
		assert.NotContains(t, sent, "Keen on the finance role")
		assert.NotContains(t, answer.Read.MustGet(), "note")
		assert.Zero(t, a.plainCatchUp(recruiter, "candidate", r.siti.Id, http.StatusOK).Read.Notes)
	})

	t.Run("a candidate out of their scope is not found", func(t *testing.T) {
		a.setRole(owner, "recruiter", map[string]any{
			"version": 1, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false,
		}, http.StatusOK)
		res := a.ask(recruiter, map[string]any{"subjectType": "candidate", "subjectId": r.siti.Id, "kind": "catch_up"})
		assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
		a.plainCatchUp(recruiter, "candidate", r.siti.Id, http.StatusNotFound)
		job := a.plainCatchUp(recruiter, "job", r.sj.job.Id, http.StatusOK)
		assert.Empty(t, job.Moves, "the job's candidates are not theirs")
		assert.Zero(t, job.Read.Interviews)
	})
}

func TestCatchMeUpWithoutTheAIGivesTheHistoryAsData(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleHiringManager)
	token, manager := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleHiringManager]
	r := a.catchUpRecord(token, tenant.ID, manager.ID)

	res := a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": r.siti.Id, "kind": "catch_up"})
	assert.Equal(t, api.ErrorCodeASSISTANTOFF, res.Error().Error.Code, "the AI is off")

	c := a.plainCatchUp(token, "candidate", r.siti.Id, http.StatusOK)
	assert.Equal(t, "1 note, 1 call, 1 interview, 3 stage moves, 1 open task", c.ReadText)
	assert.Equal(t, api.AssistantCatchUpRead{Notes: 1, Calls: 1, Interviews: 1, StageMoves: 3, Tasks: 1}, c.Read, "the sensitive note is not read")
	require.Len(t, c.Moves, 1, "the latest move of each application")
	assert.Equal(t, api.StageInterview, c.Moves[0].ToStage)
	assert.Equal(t, "Finance Manager", c.Moves[0].JobTitle)
	assert.Equal(t, "Siti Tan", c.Moves[0].CandidateName)
	contact := c.LastContact.MustGet()
	assert.Equal(t, api.NoteKindGeneral, contact.Kind, "the newest note that is not sensitive")
	assert.Equal(t, "First interview", c.NextInterview.MustGet().Title)
	require.Len(t, c.Tasks, 1)
	assert.Equal(t, "Reminder: Prefers a hybrid arrangement", c.Tasks[0].Title)
	assert.False(t, c.Tasks[0].Overdue)
	assert.Empty(t, c.ClientAnswers, "the client answered about another candidate")
	raw, err := json.Marshal(c)
	require.NoError(t, err)
	assert.NotContains(t, string(raw), "Keen on the finance role", "kinds and dates, never what a note says")

	job := a.plainCatchUp(token, "job", r.sj.job.Id, http.StatusOK)
	require.Len(t, job.ClientAnswers, 1)
	assert.Equal(t, api.AssistantCatchUpClientAnswerDecisionApproved, job.ClientAnswers[0].Decision)
	assert.Equal(t, "Wei Tan", job.ClientAnswers[0].CandidateName)
	assert.Len(t, job.Moves, 2, "one for each candidate on the job")
	assert.NotContains(t, job.ReadText, "open task", "the reminder is on the candidate, not the job")
	a.plainCatchUp(token, "application", r.sj.apps["Siti"].Id, http.StatusBadRequest)
}

// A client can ask a question or take an answer back (1.184.0): Catch me up
// says which, and leaves out an answer the client took back.
func TestCatchMeUpSaysTheClientsQuestionAndLeavesOutATakenBackAnswer(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(token, tenant.ID, map[string]map[string]any{"Siti": {}, "Wei": {}})
	created, link := a.makeShortlist(token, sj.job.Id, map[string]any{"candidates": []any{
		map[string]any{"applicationId": sj.apps["Siti"].Id, "documentId": sj.cvs["Siti"]},
		map[string]any{"applicationId": sj.apps["Wei"].Id, "documentId": sj.cvs["Wei"]},
	}}, http.StatusCreated)
	items := map[string]string{}
	for _, c := range created.Shortlist.Candidates {
		items[c.CandidateName] = c.Id
	}
	res := a.clientAnswer(link, items["Siti Tan"], map[string]any{"decision": "question", "comment": "Can she start in March?"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.clientAnswer(link, items["Wei Tan"], map[string]any{"decision": "rejected"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	job := a.plainCatchUp(token, "job", sj.job.Id, http.StatusOK)
	got := map[string]api.AssistantCatchUpClientAnswerDecision{}
	for _, c := range job.ClientAnswers {
		got[c.CandidateName] = c.Decision
	}
	assert.Equal(t, map[string]api.AssistantCatchUpClientAnswerDecision{
		"Siti Tan": api.AssistantCatchUpClientAnswerDecisionQuestion, "Wei Tan": api.AssistantCatchUpClientAnswerDecisionRejected,
	}, got, "a question is not a turn-down")

	require.Equal(t, http.StatusOK, a.clientTakeBack(link, items["Wei Tan"]).Status)
	job = a.plainCatchUp(token, "job", sj.job.Id, http.StatusOK)
	require.Len(t, job.ClientAnswers, 1, "the answer taken back is left out")
	assert.Equal(t, "Siti Tan", job.ClientAnswers[0].CandidateName)
}

// catchUpPart is the text the AI was sent under the section whose title
// starts so.
func catchUpPart(t *testing.T, sent, title string) string {
	t.Helper()
	var sections []api.AssistantSection
	require.NoError(t, json.Unmarshal([]byte(sent), &sections))
	for _, s := range sections {
		if strings.HasPrefix(s.Title, title) {
			return s.Text
		}
	}
	t.Fatalf("no section %q in %s", title, sent)
	return ""
}

func TestCatchMeUpTellsTheAIWhatWasNotReadAndNamesNoCandidateOnAJob(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleHiringManager, api.RoleSourcer)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	r := a.catchUpRecord(owner, tenant.ID, tenant.Users[api.RoleHiringManager].ID)
	a.mustNote(owner, map[string]any{"subjectType": "job", "subjectId": r.sj.job.Id, "kind": "client_meeting",
		"body": "The client liked Siti Tan best."})
	const notRead = "(not read: "

	t.Run("one who may not see the client's answers is not told there were none", func(t *testing.T) {
		sent, _ := a.catchUpSent(tenant.Users[api.RoleSourcer].Token, "job", r.sj.job.Id)
		assert.True(t, strings.HasPrefix(catchUpPart(t, sent, "The client's answers"), notRead), "a sourcer may not see them")
		assert.True(t, strings.HasPrefix(catchUpPart(t, sent, "Stage moves"), "- "), "the stage moves they may see are read")
	})

	t.Run("a job's candidates are never named, even to one who may not see its pipeline", func(t *testing.T) {
		a.setRole(owner, "recruiter", map[string]any{
			"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionPipelineRead, api.PermissionNotesRead),
			"candidateScope": "all", "jobCandidates": true,
		}, http.StatusOK)
		sent, _ := a.catchUpSent(recruiter, "job", r.sj.job.Id)
		for _, title := range []string{"Stage moves", "Notes and calls", "Interviews", "The client's answers"} {
			assert.True(t, strings.HasPrefix(catchUpPart(t, sent, title), notRead), "%s: not read, never none", title)
		}
		a.setRole(owner, "recruiter", map[string]any{
			"version": 1, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionPipelineRead),
			"candidateScope": "all", "jobCandidates": true,
		}, http.StatusOK)
		sent, _ = a.catchUpSent(recruiter, "job", r.sj.job.Id)
		assert.Regexp(t, `^- .*\n  The client liked Candidate \d best\.$`, catchUpPart(t, sent, "Notes and calls"))
		assert.NotContains(t, sent, "Siti")
	})
}
