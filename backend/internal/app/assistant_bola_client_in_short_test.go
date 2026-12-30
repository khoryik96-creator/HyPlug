package app_test

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// A client's benefits come in short (1.300.0), and in full to who asks for
// it, also in a message of its own. A name is found as most people type it:
// "northwinds benefits".
func TestBolaShowsBenefitsInShortAndInFullWhenAsked(t *testing.T) {
	t.Parallel()
	c := newClientele(t) // no AI is set up
	const nw = "Northwind Trading Sdn Bhd"

	c.answered(t, c.ask(t, "northwinds benefits"), "The benefits at "+nw+", in short:", "benefits "+nw)
	c.answered(t, c.ask(t, "show me the full list"), "Here is all that is saved of the benefits at "+nw+":", "benefits "+nw+" in full")
	c.answered(t, c.ask(t, "and harmonis?"), "The benefits at Harmoni Health, in short:", "benefits Harmoni Health")
	c.answered(t, c.ask(t, "more details please", "company", c.northwind.Id), "Here is all that is saved of the benefits at Harmoni Health:", "benefits Harmoni Health in full")
	c.answered(t, c.ask(t, "northwinds annual leave"), "Annual leave at "+nw+":", "benefits "+nw+" (annual_leave)")
	c.answered(t, c.ask(t, "show me everything"), "Here is all that is saved of the benefits at "+nw+":", "benefits "+nw+" in full")
	c.answered(t, c.ask(t, "full benefits and terms of northwind"), "Here are the terms of business and all the benefits saved for "+nw+":", "terms "+nw+", benefits "+nw+" in full")
	c.answered(t, c.ask(t, "northwinds and harmonis rate"),
		"No terms of business are saved for Harmoni Health yet. Here are the terms of business saved for "+nw+":", "terms "+nw+", terms Harmoni Health")

	res := c.a.ask(c.token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "show me the full list"}) // after the terms: of nothing that came in short
	assert.Equal(t, api.ErrorCodeASSISTANTOFF, res.Error().Error.Code, "a question for the AI, which is off here")
}

// "Tell me about northwinds jobs and benefits": the AI is given both, and
// told that the benefits are shown under its answer.
func TestBolaTellsAClientsJobsAndBenefitsTogether(t *testing.T) {
	t.Parallel()
	c := newClientele(t, assistantOn)
	ctx := context.Background()
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()
	c.a.createJob(c.token, map[string]any{"companyId": c.northwind.Id, "title": "Warehouse Supervisor"})
	c.a.createJob(c.token, map[string]any{"companyId": c.harmoni.Id, "title": "Ward Clerk"})
	told := func(question string) (api.AssistantAnswer, string) {
		t.Helper()
		a := c.ask(t, question)
		require.Equal(t, api.AssistantAnswerStatusQueued, a.Status, question)
		asked := aiAnswers(t, c.a, aiConn, a.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("One open job …"), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		raw, err := json.Marshal(asked)
		require.NoError(t, err)
		return c.a.answers(c.token, "chat", "me")[0], string(raw)
	}

	for _, question := range []string{
		"tell me about northwinds jobs and benefits",
		"jobs and benefits at Northwind",
		"nothwinds jobs and benefits", // a slip too
		"what are their benefits and their open jobs?",
	} {
		a, sent := told(question)
		assert.Equal(t, "benefits Northwind Trading Sdn Bhd", shows(a), question)
		assert.Contains(t, sent, "Jobs for Northwind Trading Sdn Bhd, newest first", question)
		assert.Contains(t, sent, "Warehouse Supervisor: open", question)
		assert.Contains(t, sent, "- Annual leave: 18 days", question)
		assert.Contains(t, sent, "never say that they are not shown", question)
		assert.NotContains(t, sent, "No client in HyPlug is called", question)
		assert.NotContains(t, sent, "Jobs for Harmoni Health", question)
	}
}
