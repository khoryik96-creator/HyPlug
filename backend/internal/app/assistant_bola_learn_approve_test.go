package app_test

import (
	"context"
	"net/http"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola learns (1.244.0): the owner's approval goes to exactly what they
// read. Approving a correction that changed since (even only its thumbs) is
// a conflict; a changed thumbs asks for approval again; and only who may
// manage lessons sets who approved one, the database checking it too.
func TestApprovalFollowsWhatTheOwnerRead(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, map[string]string{"HP_AI_PROVIDER": "openai_compatible", "HP_AI_MONTHLY_TOKENS": "1000000"})
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter]
	owner := tenant.Users[api.RoleOwner].Token
	c := &bolaChat{t: t, a: a, aiConn: aiConnFor(t), token: rec.Token}
	asked := c.ask(map[string]any{"question": "Where is her notice period?"}, "Not recorded.")
	require.Equal(t, http.StatusOK, c.rate(asked.answer.Id, map[string]any{"rating": "down", "correction": "Look in the CV under Availability."}).Status)
	read := a.lessons(owner)
	require.Len(t, read, 1)

	// Changed after the owner read it: their approval does not go to the new words.
	require.Equal(t, http.StatusOK, c.rate(asked.answer.Id, map[string]any{"rating": "down", "correction": "Say it shorter."}).Status)
	res := a.request(http.MethodPost, "/v1/assistant/lessons/"+read[0].Id+"/approve", owner, map[string]any{"updatedAt": read[0].UpdatedAt})
	assert.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), string(api.ErrorCodeCONFLICTSTALEVERSION))
	assert.True(t, a.lessons(owner)[0].ApprovedAt.IsNull(), "not approved")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPost, "/v1/assistant/lessons/"+read[0].Id+"/approve", owner, map[string]any{}).Status,
		"what the owner read is required")

	// Read again, approved; the thumbs turned over, it waits again.
	read = a.lessons(owner)
	require.Equal(t, http.StatusNoContent, a.approveLesson(owner, read[0]))
	require.False(t, a.lessons(owner)[0].ApprovedAt.IsNull())
	require.Equal(t, http.StatusOK, c.rate(asked.answer.Id, map[string]any{"rating": "up", "correction": "Say it shorter."}).Status)
	assert.True(t, a.lessons(owner)[0].ApprovedAt.IsNull(), "a thumbs up is not the thumbs down the owner approved")

	// Approved again, its giver cannot make it theirs in the database.
	read = a.lessons(owner)
	require.Equal(t, http.StatusNoContent, a.approveLesson(owner, read[0]))
	tx, err := testutil.Current.App.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(ctx) }()
	_, err = tx.Exec(ctx, `SELECT set_config('app.tenant_id', $1, true), set_config('app.user_id', $2, true),
		set_config('app.permissions', 'assistant:use', true)`, tenant.ID, rec.ID)
	require.NoError(t, err)
	_, err = tx.Exec(ctx, `UPDATE assistant_lesson SET approved_by = $1 WHERE id = $2`, rec.ID, read[0].Id)
	require.Error(t, err, "only the owner says who approved it")
	assert.Contains(t, err.Error(), "only the agency owner approves")
}
