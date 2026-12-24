package app_test

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/integrations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// While the database is away (it restarts), no way of signing in is refused:
// the answer is to try again, so nobody is signed out of a sign-in that is
// still good. A token that is no good is refused all the same.
func TestWhileTheDatabaseIsAwayNobodyIsSignedOut(t *testing.T) {
	t.Parallel()
	a := newLoggedTestApp(t, io.Discard)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	noKey, noCode := integrations.KeyPrefix+strings.Repeat("0a", 32), jobadder.TransferCodePrefix+strings.Repeat("0a", 32)
	me := func(with string) *response { return a.request(http.MethodGet, "/v1/me", with, nil) }
	require.Equal(t, http.StatusOK, me(token).Status)
	for _, unknown := range []string{noKey, noCode, "not-a-token"} {
		require.Equal(t, http.StatusUnauthorized, me(unknown).Status, unknown)
	}

	a.deps.Pool.Close() // no connection to be had, as with PostgreSQL gone
	for name, with := range map[string]string{"a session": token, "an API key": noKey, "a Send to HyPlug code": noCode} {
		res := me(with)
		require.Equal(t, http.StatusServiceUnavailable, res.Status, "%s: %s", name, res.Body)
		assert.Equal(t, api.ErrorCodeSERVICEUNAVAILABLE, res.Error().Error.Code, name)
	}
	assert.Equal(t, http.StatusUnauthorized, me("not-a-token").Status, "nothing to look up: refused as ever")
}
