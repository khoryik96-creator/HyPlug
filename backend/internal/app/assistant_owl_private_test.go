package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Owl's chats are each person's own (1.163.0), in the database too: no one
// else in the agency reads or changes one, whatever their role or query. A
// chat message is deleted 30 days after it was asked, and not shown before then
// once it is older.
func TestOwlChatsArePrivateAndKeptThirtyDays(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	token := tenant.Users[api.RoleRecruiter].Token
	res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "What is SAP FICO?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var asked api.AssistantAnswer
	res.JSON(&asked)

	// In the database: the owner, who may do everything, sees and changes none of it; its asker sees it.
	count := func(p authz.Principal, sql string) int64 {
		var n int64
		require.NoError(t, database.InTx(ctx, testutil.Current.App, p, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, sql)
			n = tag.RowsAffected()
			return err
		}))
		return n
	}
	owner := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleOwner].ID, "", "", api.RoleOwner)
	recruiter := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleRecruiter].ID, "", "", api.RoleRecruiter)
	assert.Zero(t, count(owner, `SELECT id FROM assistant_answer WHERE subject_type = 'chat'`), "the owner reads no one else's chat")
	assert.Zero(t, count(owner, `UPDATE assistant_answer SET question = 'x' WHERE subject_type = 'chat'`), "nor changes it")
	assert.Equal(t, int64(1), count(recruiter, `SELECT id FROM assistant_answer WHERE subject_type = 'chat'`))
	assert.Empty(t, a.answers(tenant.Users[api.RoleOwner].Token, "chat", tenant.Users[api.RoleRecruiter].ID))

	// Deleted 30 days after it was asked.
	var runAfter time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT run_after FROM job WHERE tenant_id = $1 AND kind = 'assistant.chat_expire'
		AND payload->>'answerId' = $2`, tenant.ID, asked.Id).Scan(&runAfter))
	assert.WithinDuration(t, asked.CreatedAt.Add(30*24*time.Hour), runAfter, time.Minute)
	require.Len(t, a.answers(token, "chat", "me"), 1)
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND kind = 'assistant.chat_expire'`, tenant.ID)
	require.NoError(t, err)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	assert.Empty(t, a.answers(token, "chat", "me"))
	var left int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM assistant_answer WHERE id = $1`, asked.Id).Scan(&left))
	assert.Zero(t, left, "question and answer deleted")

	// Older than 30 days (its deletion not run yet): not shown, nor sent to the AI as history.
	res = a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": "And SAP MM?"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE assistant_answer SET created_at = now() - interval '31 days' WHERE tenant_id = $1`, tenant.ID)
	require.NoError(t, err)
	assert.Empty(t, a.answers(token, "chat", "me"))
}
