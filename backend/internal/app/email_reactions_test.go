package app_test

import (
	"context"
	"net/http"
	"net/url"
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

// Reactions to emails (1.182.0), as Outlook has: kept by the email's
// Message-ID, so whoever at the company got the same email sees who reacted
// and how; each person adds and takes back only their own; another company
// never sees them.
func TestEmailReactionsAreSharedByWhoeverGotTheEmail(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	other := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter, sourcer, viewer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleViewer].Token
	key := "<CAB1x9Q@mail.hyppies.test>" // the Message-ID the fake Outlook gives (richOutlookMail)
	// Each reads their copy of the same email in HyPlug, which keeps its Message-ID.
	f := &outlookMailFixture{folder: "inbox"}
	read := func(token string) {
		t.Helper()
		connectTestOutlook(t, a, token, richOutlookMail(t, f))
		require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
		runCoreJobsUntilIdle(t, a, tenant.ID)
		var mail api.OutlookMailPage
		a.request("GET", "/v1/outlook/mail", token, nil).JSON(&mail)
		require.Len(t, mail.Items, 1)
		var body api.OutlookMessageBody
		res := a.request("GET", "/v1/outlook/messages/"+mail.Items[0].Id, token, nil)
		require.Equal(t, 200, res.Status, "%s", res.Body)
		res.JSON(&body)
		require.Equal(t, "cab1x9q@mail.hyppies.test", body.MessageKey.MustGet())
	}
	// Someone who never got it sees nothing, and cannot react (only knowing its Message-ID is not enough).
	res := a.request(http.MethodGet, "/v1/email-reactions?key="+url.QueryEscape(key), recruiter, nil)
	assert.Equal(t, http.StatusNotFound, res.Status, "not got yet: %s", res.Body)
	res = a.request(http.MethodPut, "/v1/email-reactions", recruiter, map[string]any{"key": key, "reaction": "like", "on": true})
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	read(recruiter)
	read(sourcer)
	react := func(token, reaction string, on bool) api.EmailReactions {
		t.Helper()
		res := a.request(http.MethodPut, "/v1/email-reactions", token, map[string]any{"key": key, "reaction": reaction, "on": on})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var out api.EmailReactions
		res.JSON(&out)
		return out
	}
	get := func(token string) api.EmailReactions {
		t.Helper()
		res := a.request(http.MethodGet, "/v1/email-reactions?key="+url.QueryEscape("cab1x9q@MAIL.hyppies.test"), token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var out api.EmailReactions
		res.JSON(&out)
		return out
	}

	assert.Empty(t, get(recruiter).Reactions)
	react(recruiter, "like", true)
	react(recruiter, "like", true) // again: still one
	react(sourcer, "like", true)
	got := react(sourcer, "celebrate", true)
	assert.Equal(t, "cab1x9q@mail.hyppies.test", got.Key, "one email however its Message-ID is written")
	require.Len(t, got.Reactions, 2)
	assert.Equal(t, api.EmailReaction("like"), got.Reactions[0].Reaction, "the first made first")
	assert.Equal(t, 2, got.Reactions[0].Count)
	assert.True(t, got.Reactions[0].Mine)
	assert.Len(t, got.Reactions[0].People, 2)
	assert.Equal(t, a.me(sourcer).User.Name, got.Reactions[0].People[0], "the caller first (the page says You)")
	seen := get(recruiter)
	assert.True(t, seen.Reactions[0].Mine)
	assert.False(t, seen.Reactions[1].Mine, "the celebration is the sourcer's")

	after := react(recruiter, "like", false)
	assert.Equal(t, 1, after.Reactions[0].Count, "only their own is taken back")
	assert.False(t, after.Reactions[0].Mine)

	res = a.request(http.MethodGet, "/v1/email-reactions?key="+url.QueryEscape(key), other.Users[api.RoleRecruiter].Token, nil)
	assert.Equal(t, http.StatusNotFound, res.Status, "another company never sees them")
	res = a.request(http.MethodPut, "/v1/email-reactions", recruiter, map[string]any{"key": "x", "reaction": "like", "on": true})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPut, "/v1/email-reactions", recruiter, map[string]any{"key": key, "reaction": "angry", "on": true})
	assert.Equal(t, http.StatusBadRequest, res.Status, "only Outlook's reactions")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/email-reactions?key=abc%40x", viewer, nil).Status, "emails:send")

	// The database too lets each take back only their own, whatever the query (1.182.1).
	recruiterP := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleRecruiter].ID, "", "", api.RoleRecruiter)
	var taken int64
	require.NoError(t, database.InTx(context.Background(), testutil.Current.App, recruiterP, func(tx pgx.Tx) error {
		tag, err := tx.Exec(context.Background(), `DELETE FROM email_reaction WHERE message_key = $1 AND user_id <> app_current_user()`, "cab1x9q@mail.hyppies.test")
		taken = tag.RowsAffected()
		return err
	}))
	assert.Zero(t, taken, "not the sourcer's two")
	assert.Equal(t, 2, get(recruiter).Reactions[0].Count+get(recruiter).Reactions[1].Count)
}

// Reading an email never waits on a sync holding its row (it may for up to
// 45 s), nor fails over keeping its Message-ID (1.182.2): its reactions are
// left out that time, and the next read keeps it.
func TestReadingAnEmailNeverWaitsToKeepItsMessageID(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	connectTestOutlook(t, a, token, richOutlookMail(t, &outlookMailFixture{folder: "inbox"}))
	require.Equal(t, 204, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	var mail api.OutlookMailPage
	a.request("GET", "/v1/outlook/mail", token, nil).JSON(&mail)
	require.Len(t, mail.Items, 1)
	id := mail.Items[0].Id

	held, err := testutil.Current.Admin.Begin(ctx) // as a sync saving it holds it, here for 8 s
	require.NoError(t, err)
	_, err = held.Exec(ctx, `SELECT 1 FROM email_outlook_message WHERE id = $1 FOR UPDATE`, id)
	require.NoError(t, err)
	released := make(chan struct{})
	go func() {
		time.Sleep(8 * time.Second)
		_ = held.Rollback(context.Background())
		close(released)
	}()
	started := time.Now()
	res := a.request("GET", "/v1/outlook/messages/"+id, token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Less(t, time.Since(started), 6*time.Second, "opens without waiting for the sync")
	var body api.OutlookMessageBody
	res.JSON(&body)
	assert.True(t, body.MessageKey.IsNull(), "no reactions this time: the key was not kept")
	<-released

	a.request("GET", "/v1/outlook/messages/"+id, token, nil).JSON(&body)
	assert.Equal(t, "cab1x9q@mail.hyppies.test", body.MessageKey.MustGet(), "kept on the next read")
	assert.Equal(t, http.StatusOK, a.request(http.MethodGet, "/v1/email-reactions?key=cab1x9q%40mail.hyppies.test", token, nil).Status)
}
