package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola offers to do things for candidates in its answer (1.232.0): only
// offers for a candidate of that answer are kept, with the candidate's id,
// and nothing is done until the recruiter confirms one in the app.
func TestBolaOffersActionsForItsOwnCandidatesAndDoesNothingItself(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	company := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	arif := a.createCandidate(token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	a.addToJob(token, job.Id, dana.Id)
	a.addToJob(token, job.Id, arif.Id)

	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Dana Lim passed the first interview, note it and move her on"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)
	require.GreaterOrEqual(t, len(asked.People), 2)
	danaLabel, arifLabel := "", ""
	for _, p := range asked.People {
		switch p.CandidateId {
		case dana.Id:
			danaLabel = p.Label
		case arif.Id:
			arifLabel = p.Label
		}
	}
	require.NotEmpty(t, danaLabel)
	require.NotEmpty(t, arifLabel)

	due := openapi_types.Date{Time: time.Date(2026, 12, 24, 0, 0, 0, 0, time.UTC)}
	offer, title := "Offer", "Finance Manager"
	at := "15:00"
	aiAnswers(t, a, aiConn, asked.Id, api.AssistantAnsweredJob{
		Answer: nullable.NewNullableWithValue("Noted: " + danaLabel + " can go to Offer."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5,
		Actions: &[]api.AssistantProposal{
			{Kind: api.AssistantActionKindNote, Label: danaLabel, Text: "  Passed the first interview.  "},
			{Kind: api.AssistantActionKindMove, Label: danaLabel, Text: "", Stage: &offer, Job: &title},
			{Kind: api.AssistantActionKindRemind, Label: arifLabel, Text: "Chase for documents.", Due: &due, At: &at},
			{Kind: api.AssistantActionKindNote, Label: "Candidate 99", Text: "Not one of this answer's candidates."},
			{Kind: api.AssistantActionKindNote, Label: danaLabel, Text: "   "},
			{Kind: api.AssistantActionKindRemind, Label: arifLabel, Text: "No day given."},
			// The recruiter's own reminders (1.234.0): about no candidate, with a time or for the whole day.
			{Kind: api.AssistantActionKindRemindMe, Label: "Candidate 99", Text: " Talk to the team about the Q1 plan ", Due: &due, At: &at},
			{Kind: api.AssistantActionKindRemindMe, Text: "  ", Due: &due},
		},
	})

	mine := a.answers(token, "chat", "me")
	require.Len(t, mine, 1)
	got := mine[0].Actions
	require.Len(t, got, 4, "only offers for this answer's candidates (or the recruiter's own reminders), each saying what to do")
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindNote, Label: danaLabel, CandidateId: dana.Id, Text: "Passed the first interview."}, got[0])
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindMove, Label: danaLabel, CandidateId: dana.Id, Text: "", Stage: &offer, Job: &title}, got[1])
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindRemind, Label: arifLabel, CandidateId: arif.Id, Text: "Chase for documents.", Due: &due, At: &at}, got[2],
		"with the time of day said (1.253.13)")
	assert.Equal(t, api.AssistantAction{Kind: api.AssistantActionKindRemindMe, Text: "Talk to the team about the Q1 plan", Due: &due, At: &at}, got[3],
		"on no candidate, whatever label")

	// Offered, not done: no note was added.
	var notes api.NoteList
	res = a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+dana.Id, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&notes)
	assert.Empty(t, notes.Items)

	// Pressed and done in the app: marked on the answer, once, so it shows
	// done on every device and cannot be pressed twice.
	done := "/v1/assistant/answers/" + asked.Id + "/actions/0/done"
	res = a.request(http.MethodPost, done, token, map[string]any{"said": "Note added"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var marked api.AssistantAnswer
	res.JSON(&marked)
	require.NotNil(t, marked.Actions[0].Done)
	assert.Equal(t, "Note added", *marked.Actions[0].Done)
	assert.Nil(t, marked.Actions[1].Done, "only the offer pressed")
	assert.Equal(t, "Note added", *a.answers(token, "chat", "me")[0].Actions[0].Done)

	res = a.request(http.MethodPost, done, token, map[string]any{"said": "Note added"})
	assert.Equal(t, http.StatusConflict, res.Status, "done already: %s", res.Body)
	res = a.request(http.MethodPost, "/v1/assistant/answers/"+asked.Id+"/actions/4/done", token, map[string]any{"said": "Moved"})
	assert.Equal(t, http.StatusNotFound, res.Status, "no such offer: %s", res.Body)
	admin := tenant.Users[api.RoleAdmin].Token
	res = a.request(http.MethodPost, "/v1/assistant/answers/"+asked.Id+"/actions/1/done", admin, map[string]any{"said": "Moved"})
	assert.Equal(t, http.StatusNotFound, res.Status, "someone else's answer: %s", res.Body)

	// A reminder set whose calendar placeholder is still to come is done, never
	// offered again (1.253.13; putting it there: calendar_reminders_test.go).
	mark := func(index string, body map[string]any) int {
		t.Helper()
		return a.request(http.MethodPost, "/v1/assistant/answers/"+asked.Id+"/actions/"+index+"/done", token, body).Status
	}
	set := map[string]any{"said": "Reminder set", "onCalendar": false}
	require.Equal(t, http.StatusOK, mark("2", set))
	reminder := a.answers(token, "chat", "me")[0].Actions[2]
	assert.Equal(t, "Reminder set", *reminder.Done)
	assert.False(t, *reminder.OnCalendar)
	assert.Equal(t, http.StatusConflict, mark("2", set), "set already")
	require.Equal(t, http.StatusOK, mark("1", set))
	assert.Nil(t, a.answers(token, "chat", "me")[0].Actions[1].OnCalendar, "a move has no calendar")
	var entries string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx,
		`SELECT string_agg(changes::text, ' ') FROM audit_log WHERE tenant_id = $1 AND action = 'assistant.offer_done'`, tenant.ID).Scan(&entries))
	assert.Contains(t, entries, "onCalendar")
	assert.NotContains(t, entries, "documents", "never the words")

	// Made from what the role no longer shows (1.301.0), it is not given back
	// by its buttons either.
	needs := func(permission string) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE assistant_answer SET needs = $2 WHERE id = $1`, asked.Id, []string{"candidates:read", permission})
		require.NoError(t, err)
	}
	press := func() []int {
		return []int{
			mark("3", map[string]any{"said": "Reminder set"}),
			a.request(http.MethodPost, "/v1/assistant/answers/"+asked.Id+"/actions/3/calendar", token, map[string]any{"event": placeholderOf("Talk to the team")}).Status,
			a.request(http.MethodPut, "/v1/assistant/answers/"+asked.Id+"/feedback", token, map[string]any{"rating": "up"}).Status,
		}
	}
	needs("reports.forecast:read")
	assert.Empty(t, a.answers(token, "chat", "me"))
	assert.Equal(t, []int{http.StatusNotFound, http.StatusNotFound, http.StatusNotFound}, press())
	needs("candidates.compensation:read")
	require.Len(t, a.answers(token, "chat", "me"), 1)
	assert.Equal(t, []int{http.StatusOK, http.StatusOK, http.StatusOK}, press())
}

// Bola's Remind me (1.234.0) adds a task of the recruiter's own, on no
// record: Today lists it on its day; the audit has the day, not the words.
func TestATaskOfYourOwnForADay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	day := time.Now().In(kualaLumpur(t)).Format(time.DateOnly)

	res := a.request(http.MethodPost, "/v1/tasks", token, map[string]any{"title": "  Talk to the team about the Q1 plan ", "dueOn": day})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var task api.Task
	res.JSON(&task)
	assert.Equal(t, "Talk to the team about the Q1 plan", task.Title)
	assert.Equal(t, day, task.DueOn.Format(time.DateOnly))
	assert.True(t, task.SubjectId.IsNull(), "on no record")
	assert.True(t, task.CandidateId.IsNull())

	assert.Contains(t, todayTitles(a.today(token, ""))[api.TodayKindTask], "Talk to the team about the Q1 plan", "on Today, on its day")
	assert.Empty(t, a.today(tenant.Users[api.RoleAdmin].Token, "").Items, "only the recruiter's own")

	var entries string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT coalesce(string_agg(changes::text, ' '), '') FROM audit_log WHERE tenant_id = $1 AND action = 'task.created'`, tenant.ID).Scan(&entries))
	assert.Contains(t, entries, day)
	assert.NotContains(t, entries, "Q1 plan", "never the words")

	for _, bad := range []map[string]any{
		{"title": "   ", "dueOn": day},
		{"title": "Too far", "dueOn": time.Now().AddDate(6, 0, 0).Format(time.DateOnly)},
		{"title": strings.Repeat("x", 201), "dueOn": day},
	} {
		assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/tasks", token, bad).Status, "%v", bad)
	}
}
