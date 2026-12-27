package app_test

import (
	"context"
	"net/url"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// 1.261.2: the Go worker keeps one slot for what someone waits for on
// screen, and has a database connection for each of its slots however few
// processors the server has (pgx allows 4 on a small one), unless the
// address says how many.
func TestTheWorkerKeepsASlotAndConnectionsForWhatSomeoneWaitsFor(t *testing.T) {
	a := newTestApp(t)
	w, err := app.NewWorker(a.deps, a.modules)
	require.NoError(t, err)
	assert.Equal(t, 1, w.Urgent)
	assert.EqualValues(t, 4, w.Pool.Config().MaxConns, "as the address of the test's database says")

	plain, err := url.Parse(testutil.Current.AppURL)
	require.NoError(t, err)
	require.NotContains(t, plain.RawQuery, "pool_max_conns")
	b := newTestApp(t, map[string]string{"HP_DATABASE_URL": plain.String()})
	assert.GreaterOrEqual(t, b.deps.Pool.Config().MaxConns, int32(16))
	var most int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT current_setting('max_connections')::int - current_setting('superuser_reserved_connections')::int`).Scan(&most))
	rest := 2*b.deps.Pool.Config().MaxConns + 5 + 3 // the API's and the Go worker's, Outlook's and a backup's
	assert.Less(t, rest+47, int32(most), "beside the AI worker's most")
	assert.Less(t, rest+31+2*9, int32(most), "beside the AI worker's and two readers' of recorded calls, during an update")
}
