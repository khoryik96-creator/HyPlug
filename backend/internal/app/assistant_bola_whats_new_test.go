package app_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/assistant"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// "What's new on Bola?" (1.235.0): HyPlug's own chat sends its What's new,
// and Bola reads it, newest first, the version they run marked. Not sent: not
// there; beside a page in the companion: never.
func TestBolaReadsWhatsNewWhenAsked(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	aiConn := aiConnFor(t)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	notes := []map[string]any{
		{"version": "1.234.0", "lines": []string{"Ask Bola to remind you on Thursday: it goes on your Today list."}},
		{"version": "1.233.0", "lines": []string{"Bola nudges you when something needs you now.", "Check the red dot on the ball."}},
	}

	asked := bolaAsk(t, a, aiConn, token, map[string]any{"question": "What's new on Bola?", "whatsNew": notes})
	assert.Contains(t, asked.all, assistant.WhatsNewTitle)
	assert.Contains(t, asked.all, "- 1.234.0 (the version they run): Ask Bola to remind you on Thursday: it goes on your Today list.")
	assert.Contains(t, asked.all, "- 1.233.0: Bola nudges you when something needs you now. Check the red dot on the ball.")

	assert.NotContains(t, bolaAsk(t, a, aiConn, token, map[string]any{"question": "Who needs a call today?"}).all, assistant.WhatsNewTitle)
	beside := bolaAsk(t, a, aiConn, token, map[string]any{"question": "What's new?", "whatsNew": notes,
		"page": map[string]any{"url": "https://example.com/jobs/1", "text": "A job ad for a Finance Manager."}})
	assert.NotContains(t, beside.all, assistant.WhatsNewTitle, "beside a page: the companion's chat")

	many := make([]map[string]any, 13)
	for i := range many {
		many[i] = map[string]any{"version": fmt.Sprintf("1.%d.0", 200+i), "lines": []string{"A change."}}
	}
	for _, bad := range [][]map[string]any{
		{{"version": "1.234", "lines": []string{"A change."}}},
		{{"version": "1.234.0", "lines": []string{}}},
		{{"version": "1.234.0", "lines": []string{"One.", "Two.", "Three."}}},
		many,
	} {
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What's new?", "whatsNew": bad})
		assert.Equal(t, http.StatusBadRequest, res.Status, "%v: %s", bad, res.Body)
	}
}
