package app_test

import (
	"net/http"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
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
	key := "<CAB1x9Q@mail.hyppies.test>"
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
	seen := get(recruiter)
	assert.True(t, seen.Reactions[0].Mine)
	assert.False(t, seen.Reactions[1].Mine, "the celebration is the sourcer's")

	after := react(recruiter, "like", false)
	assert.Equal(t, 1, after.Reactions[0].Count, "only their own is taken back")
	assert.False(t, after.Reactions[0].Mine)

	assert.Empty(t, get(other.Users[api.RoleRecruiter].Token).Reactions, "another company never sees them")
	res := a.request(http.MethodPut, "/v1/email-reactions", recruiter, map[string]any{"key": "x", "reaction": "like", "on": true})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPut, "/v1/email-reactions", recruiter, map[string]any{"key": key, "reaction": "angry", "on": true})
	assert.Equal(t, http.StatusBadRequest, res.Status, "only Outlook's reactions")
	assert.Equal(t, http.StatusForbidden, a.request(http.MethodGet, "/v1/email-reactions?key=abc%40x", viewer, nil).Status, "emails:send")
}
