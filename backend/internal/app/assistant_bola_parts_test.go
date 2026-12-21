package app_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// aiTells plays the AI worker queueing a job for Go on its own, while the
// job it works on goes on (queue.enqueue), then runs Go's jobs.
func aiTells(t *testing.T, a *testApp, conn *pgx.Conn, job claimedJob, kind api.JobKind, payload any) {
	t.Helper()
	body, err := json.Marshal(payload)
	require.NoError(t, err)
	_, err = conn.Exec(context.Background(), `SELECT job_enqueue($1, 'core', $2, $3::jsonb, $4, p_priority => 1::smallint)`,
		job.TenantID, string(kind), string(body), job.RequestID)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, job.TenantID)
}

func part(answerID, text string, records *[]api.AssistantRecordName) api.AssistantAnswerPartJob {
	return api.AssistantAnswerPartJob{AnswerId: answerID, Answer: text, Records: records}
}

// Bola replies faster (1.243.0): while the AI still writes, the first
// sentences of a chat answer show (and are read aloud) as they come, the
// answer still waiting. An earlier part saved late never takes words away,
// a retry's parts replace a lost attempt's, the whole answer takes their
// place and nothing comes after it. A part the no-export guard would cut
// never shows. Owl's other answers (a candidate's sidebar) get no parts.
func TestBolaShowsTheFirstSentencesWhileTheAIWrites(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	c := &bolaChat{t: t, a: a, aiConn: aiConn, token: tenant.Users[api.RoleRecruiter].Token}
	dana := a.createCandidate(c.token, map[string]any{"firstName": "Dana", "lastName": "Lim", "currentTitle": "Finance Manager"})

	queued := c.send(map[string]any{"question": "Who is furthest along on the Finance Manager job?"})
	job := claimAIJobWhere(t, aiConn, "answerId", queued.Id)
	var asked api.AssistantAskJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	mine := func() api.AssistantAnswer {
		for _, m := range a.answers(c.token, "chat", "me") {
			if m.Id == queued.Id {
				return m
			}
		}
		t.Fatalf("answer %s not listed", queued.Id)
		return api.AssistantAnswer{}
	}

	first := "Dana Lim is furthest along: her second interview is on Friday."
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, first, asked.Records))
	got := mine()
	assert.Equal(t, api.AssistantAnswerStatusQueued, got.Status, "still being written")
	assert.Equal(t, first, got.Answer.MustGet(), "its first sentence shows at once")

	both := first + " Arif Rahman waits for the client's feedback."
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, both, asked.Records))
	assert.Equal(t, both, mine().Answer.MustGet(), "the next sentence follows")
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, first, asked.Records))
	assert.Equal(t, both, mine().Answer.MustGet(), "a part saved late never takes words away")

	// The AI worker stopped and the question is asked again: the new
	// attempt's words take the place of the lost one's.
	retried := "Dana Lim and Arif Rahman both fit."
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, retried, asked.Records))
	assert.Equal(t, retried, mine().Answer.MustGet(), "a retry writes the answer anew, shorter or not")
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, both, asked.Records))
	assert.Equal(t, both, mine().Answer.MustGet())

	var long strings.Builder
	long.WriteString(both + "\n")
	for i := 1; i <= 14; i++ {
		fmt.Fprintf(&long, "- Candidate %d: accountant, applied this week.\n", i)
	}
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, long.String(), asked.Records))
	assert.Equal(t, both, mine().Answer.MustGet(), "a part the no-export guard would cut never shows")

	// Rows the guard keeps whole up to 25 (it cuts a longer run to 10): a part
	// never shows more than 10, as the whole answer may be cut to 10.
	rows := func(n int) string {
		var b strings.Builder
		b.WriteString(both + "\n")
		for i := 1; i <= n; i++ {
			fmt.Fprintf(&b, "Contoh Person %d, 012-000 00%02d, person%d@example.test\n", i, i, i)
		}
		return strings.TrimSpace(b.String())
	}
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, rows(10), asked.Records))
	assert.Equal(t, rows(10), mine().Answer.MustGet(), "ten rows show, as the whole answer would keep them")
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, rows(15), asked.Records))
	assert.Equal(t, rows(10), mine().Answer.MustGet(), "never an 11th row while more may come")
	begun := rows(10) + "\n[\n  {\"name\": \"Contoh Person 11\", \"phone\": \"012-000 0011\"},"
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, begun, asked.Records))
	assert.Equal(t, rows(10), mine().Answer.MustGet(), "JSON begun never shows: the guard reads it whole")

	whole := rows(10) + "\nMei Tan was sent on Monday."
	answerAIJob(t, a, aiConn, job, api.JobKindAssistantAnswered, api.AssistantAnsweredJob{AnswerId: queued.Id,
		Answer: aiSays(whole).Answer, Model: aiSays(whole).Model, InputTokens: 10, OutputTokens: 5, Records: asked.Records})
	got = mine()
	assert.Equal(t, api.AssistantAnswerStatusDone, got.Status)
	assert.Equal(t, whole, got.Answer.MustGet(), "the whole answer takes the parts' place")
	aiTells(t, a, aiConn, job, api.JobKindAssistantAnswerPart, part(queued.Id, whole+" And one more thing that came too late.", asked.Records))
	assert.Equal(t, whole, mine().Answer.MustGet(), "nothing changes a done answer")

	// A candidate's sidebar question is no chat: a part for it is never shown.
	res := a.ask(c.token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "summary"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var side api.AssistantAnswer
	res.JSON(&side)
	sideJob := claimAIJobWhere(t, aiConn, "answerId", side.Id)
	aiTells(t, a, aiConn, sideJob, api.JobKindAssistantAnswerPart, part(side.Id, "The candidate is a finance manager.", nil))
	list := a.answers(c.token, "candidate", dana.Id)
	require.Len(t, list, 1)
	assert.Equal(t, api.AssistantAnswerStatusQueued, list[0].Status)
	assert.True(t, list[0].Answer.IsNull(), "no part shows outside Bola's chat")
}
