package app_test

// Two people at the same note at the same moment (1.305.0): a reply never
// ends up under a note that is gone, and nobody's change is written over.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// justAfter sends a request while someone else's change to the same row is
// being saved, and answers once that is done: the request had read the row
// before it.
func justAfter(t *testing.T, change, id string, send func() *response) *response {
	t.Helper()
	ctx, stop := context.WithTimeout(context.Background(), 30*time.Second)
	defer stop()
	other, err := testutil.Current.Admin.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = other.Rollback(context.Background()) }()
	var pid int
	require.NoError(t, other.QueryRow(ctx, `SELECT pg_backend_pid()`).Scan(&pid))
	tag, err := other.Exec(ctx, change, id)
	require.NoError(t, err)
	require.EqualValues(t, 1, tag.RowsAffected())

	answered := make(chan *response, 1)
	go func() { answered <- send() }()
	require.Eventually(t, func() bool {
		var waiting int
		_ = testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))`, pid).Scan(&waiting)
		return waiting > 0
	}, 10*time.Second, 10*time.Millisecond, "the request waits for the other's change")
	require.NoError(t, other.Commit(ctx))
	return <-answered
}

func TestAReplyAndAnothersChangeAtTheSameMoment(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	r := a.mustReply(token, n.Id, "I will ring her.")

	res := justAfter(t, `UPDATE note_reply SET body = 'Ring her on Friday.', version = version + 1 WHERE id = $1`, r.Id, func() *response {
		return a.editReply(token, n.Id, r.Id, map[string]any{"version": 1, "body": "I rang her."})
	})
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCONFLICTSTALEVERSION, res.Error().Error.Code)
	assert.Equal(t, []string{"Test recruiter: Ring her on Friday."}, saidIn(a.repliesOn(token, "candidate", dana.Id, n.Id)))

	res = justAfter(t, `DELETE FROM note_reply WHERE id = $1`, r.Id, func() *response { return a.deleteReply(token, n.Id, r.Id) })
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	assert.Empty(t, auditChanges(t, dana.Id, "note.reply_deleted"), "whoever deleted it is named, not both")

	res = justAfter(t, `DELETE FROM note WHERE id = $1`, n.Id, func() *response { return a.replyTo(token, n.Id, map[string]any{"body": "Good."}) })
	require.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	assert.Equal(t, "That note does not exist or you cannot see it.", res.Error().Error.Message)
	assert.Zero(t, todayCount(t, `SELECT count(*) FROM note_reply WHERE tenant_id = $1`, tenant.ID))
	assert.Len(t, auditChanges(t, dana.Id, "note.reply_created"), 1, "only the first")
}

// Two colleagues who reply to the same note at the same moment: the second is
// told to the first, though their reply was not there yet when it was sent.
func TestTwoRepliesAtTheSameMoment(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleAdmin)
	recruiter, sourcer, admin := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer], tenant.Users[api.RoleAdmin]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})

	res := justAfter(t, `WITH mine AS MATERIALIZED (SELECT id, tenant_id, pg_advisory_xact_lock(hashtextextended('note replies ' || tenant_id || ' ' || id, 0)) FROM note WHERE id = $1)
		INSERT INTO note_reply (tenant_id, note_id, body, author_id, author_name)
		SELECT m.tenant_id, m.id, 'I can ring her.', u.id, 'Test sourcer' FROM mine m JOIN app_user u ON u.tenant_id = m.tenant_id AND u.role = 'sourcer'`,
		n.Id, func() *response { return a.replyTo(admin.Token, n.Id, map[string]any{"body": "So can I."}) })
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"Test admin replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))
	assert.Equal(t, []string{"Test admin replied to your note on Dana Lim"}, toldOf(a, recruiter.Token))
}

// A colleague's reply is saved first, though another's request began before
// it: it stands first, and they are still told of the other's and of its tag.
func TestAReplyThatWaitedForAnotherComesAfterIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleAdmin)
	recruiter, sourcer, admin := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer], tenant.Users[api.RoleAdmin]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})

	run := func(sql string, args ...any) func(tx pgx.Tx) {
		return func(tx pgx.Tx) {
			_, err := tx.Exec(context.Background(), sql, args...)
			require.NoError(t, err)
		}
	}
	// says has the admin reply while the sourcer is saving theirs.
	says := func(theirs, admins string, tagged ...string) {
		whileWaiting(t, run(`SELECT pg_advisory_xact_lock(hashtextextended('note replies ' || $1::text || ' ' || $2::text, 0))`, tenant.ID, n.Id),
			func() { a.mustReply(admin.Token, n.Id, admins, tagged...) },
			run(`INSERT INTO note_reply (tenant_id, note_id, body, author_id, author_name, created_at) VALUES ($1, $2, $3, $4, 'Test sourcer', clock_timestamp())`, tenant.ID, n.Id, theirs, sourcer.ID))
	}
	says("I can ring her.", "So can I.")
	assert.Equal(t, []string{"Test admin replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))
	says("I will, then.", "@Test sourcer today please.", sourcer.ID)
	assert.Equal(t, "Test admin tagged you in a reply on Dana Lim", words(todayItem(t, a.today(sourcer.Token, ""), api.TodayKindMention).Title))
	assert.Equal(t, []string{"Test sourcer: I can ring her.", "Test admin: So can I.", "Test sourcer: I will, then.", "Test admin: @Test sourcer today please."},
		saidIn(a.repliesOn(recruiter.Token, "candidate", dana.Id, n.Id)))
}
