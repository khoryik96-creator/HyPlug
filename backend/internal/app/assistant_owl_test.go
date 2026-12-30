package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Owl (1.162.0): a recruiter's own chat in the LinkedIn companion. The page in
// front reaches the AI without emails, links, phone numbers, amounts or the
// page's person; the last turns go with each question; and the chat is only
// ever its asker's own.
func TestOwlChatsAboutThePageAndKeepsItsOwnChat(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	token := tenant.Users[api.RoleRecruiter].Token
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	page := map[string]any{"url": "https://www.linkedin.com/in/ravi-kumar-123/", "title": "Ravi Kumar | LinkedIn", "person": "Ravi Kumar",
		"text": "Ravi Kumar\nHead of Finance at Maju Bhd\nravi.kumar@maju.example · +60 12-345 6789 · https://maju.example/ravi\nEarns RM 25,000 a month."}
	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What does Ravi Kumar do?", "page": page})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var first api.AssistantAnswer
	res.JSON(&first)
	asked := aiAnswers(t, a, aiConn, first.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("They head finance at Maju."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	assert.Equal(t, api.AssistantSubjectTypeChat, *asked.SubjectType)
	require.Len(t, withTheQuestion(asked), 1, "no earlier turns yet")
	assert.Equal(t, "What you can look up in HyPlug", asked.Sections[1].Title, "beside a page too")
	seen := asked.Sections[0].Text
	assert.Contains(t, seen, "Head of Finance at Maju Bhd")
	assert.Contains(t, seen, "Address: www.linkedin.com/in/…", "the site, never the profile's address")
	for _, gone := range []string{"Ravi", "ravi.kumar@maju.example", "12-345 6789", "maju.example/ravi", "25,000", "ravi-kumar-123"} {
		assert.NotContains(t, seen, gone)
	}
	assert.NotContains(t, asked.Question.MustGet(), "Ravi Kumar", "the page's person is out of the question too")

	// A follow-up on the same page carries the turn before it, the page's person out of that turn too.
	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "Is that senior?", "page": page})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var second api.AssistantAnswer
	res.JSON(&second)
	asked = aiAnswers(t, a, aiConn, second.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Yes."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
	require.Len(t, withTheQuestion(asked), 2)
	assert.Equal(t, "Earlier in this chat", asked.Sections[0].Title)
	assert.Contains(t, asked.Sections[0].Text, "You: They head finance at Maju.")
	assert.Contains(t, asked.Sections[0].Text, "Recruiter: What does the person do?")
	assert.NotContains(t, asked.Sections[0].Text, "Ravi", "a name kept as typed never reaches the AI in the history either")

	// The chat is the asker's own: listed newest first, whatever subjectId is sent; another sees none of it.
	mine := a.answers(token, "chat", "me")
	require.Len(t, mine, 2)
	assert.Equal(t, second.Id, mine[0].Id)
	assert.Equal(t, "What does Ravi Kumar do?", mine[1].Question.MustGet(), "kept as they typed it, for them")
	assert.Len(t, a.answers(token, "chat", tenant.Users[api.RoleSourcer].ID), 2, "a subjectId names no one else's chat")
	assert.Empty(t, a.answers(tenant.Users[api.RoleSourcer].Token, "chat", "me"))
	assert.Empty(t, a.answers(tenant.Users[api.RoleSourcer].Token, "chat", tenant.Users[api.RoleRecruiter].ID))

	// A page only with a chat; a chat only with questions.
	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "summary"})
	assert.Equal(t, []string{"kind"}, fieldNames(t, res.Error()))
	c := a.createCandidate(token, map[string]any{"firstName": "Siti", "lastName": "Aisyah"})
	res = a.ask(token, map[string]any{"subjectType": "candidate", "subjectId": c.Id, "kind": "question", "question": "Who?", "page": page})
	assert.Equal(t, []string{"page"}, fieldNames(t, res.Error()))
}
