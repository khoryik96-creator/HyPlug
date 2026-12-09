package app_test

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// fakeBNM stands in for Bank Negara Malaysia's exchange rates API: it
// answers what the test sets, and remembers how it was asked.
type fakeBNM struct {
	mu            sync.Mutex
	status        int
	body          string
	accept, query string
	asked         int
}

func (f *fakeBNM) answer(status int, body string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.status, f.body = status, body
}

func (f *fakeBNM) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.asked++
	f.accept, f.query = r.Header.Get("Accept"), r.URL.RawQuery
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(f.status)
	_, _ = w.Write([]byte(f.body))
}

const bnmDay1 = `{"data": [
	{"currency_code": "USD", "unit": 1, "rate": {"date": "2026-12-09", "buying_rate": 4.40, "selling_rate": 4.44, "middle_rate": 4.4215}},
	{"currency_code": "JPY", "unit": 100, "rate": {"date": "2026-12-09", "buying_rate": 2.93, "selling_rate": 2.97, "middle_rate": 2.95}},
	{"currency_code": "INR", "unit": 100, "rate": {"date": "2026-12-09", "buying_rate": 5.01, "selling_rate": 5.05, "middle_rate": 5.03}},
	{"currency_code": "SGD", "unit": 1, "rate": {"date": "2026-12-09", "buying_rate": 3.29, "selling_rate": 3.31, "middle_rate": 3.3}}
], "meta": {"quote": "rm", "session": "1200", "last_updated": "2026-12-09 12:20:00", "total_result": 4}}`

const bnmDay2 = `{"data": [
	{"currency_code": "USD", "unit": 1, "rate": {"date": "2026-12-10", "middle_rate": 4.43}},
	{"currency_code": "SGD", "unit": 1, "rate": {"date": "2026-12-10", "middle_rate": 3.31}}
], "meta": {"quote": "rm", "session": "1200"}}`

// The rates and their fetch are the server's, not a company's: this test
// alone touches them, its steps in order. It does not run in parallel: the
// upkeep round it runs sets right every company's documents left being read
// (which TestTheUpkeepEndsReadingsWithNoJobLeft counts), and queues the fetch
// in the first company's queue, which another test's worker could take.
// Top-level tests that are not parallel finish before the parallel ones start.
func TestExchangeRatesFromBankNegara(t *testing.T) {
	ctx := context.Background()
	bnm := &fakeBNM{status: http.StatusOK, body: bnmDay1}
	srv := httptest.NewServer(bnm)
	t.Cleanup(srv.Close)
	a := newTestApp(t, map[string]string{"HP_FX_RATES_URL": srv.URL + "/public/exchange-rate"})
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token
	admin := testutil.Current.Admin
	_, err := admin.Exec(ctx, `DELETE FROM exchange_rate`)
	require.NoError(t, err)
	_, err = admin.Exec(ctx, `DELETE FROM job WHERE kind = 'exchange_rates.fetch'`)
	require.NoError(t, err)

	rates := func() map[string]api.ExchangeRate {
		t.Helper()
		res := a.request(http.MethodGet, "/v1/exchange-rates", recruiter, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var list api.ExchangeRateList
		res.JSON(&list)
		assert.Equal(t, "Bank Negara Malaysia", list.Source)
		out := map[string]api.ExchangeRate{}
		for _, r := range list.Items {
			out[r.Currency] = r
		}
		return out
	}
	waiting := func() (n int, runAfter time.Time) {
		t.Helper()
		require.NoError(t, admin.QueryRow(ctx, `SELECT count(*), coalesce(max(run_after), 'epoch') FROM job
			WHERE kind = 'exchange_rates.fetch' AND status = 'pending'`).Scan(&n, &runAfter))
		return n, runAfter
	}
	dueNow := func() {
		t.Helper()
		_, err := admin.Exec(ctx, `UPDATE job SET run_after = now() WHERE kind = 'exchange_rates.fetch' AND status = 'pending'`)
		require.NoError(t, err)
	}

	t.Run("only roles that see salaries read them", func(t *testing.T) {
		assert.Empty(t, rates(), "none fetched yet")
		res := a.request(http.MethodGet, "/v1/exchange-rates", sourcer, nil)
		assert.Equal(t, http.StatusForbidden, res.Status, "sourcers do not see salaries")
		assert.Equal(t, http.StatusUnauthorized, a.request(http.MethodGet, "/v1/exchange-rates", "", nil).Status)
	})

	t.Run("the worker's upkeep queues the first fetch, in the first company's queue", func(t *testing.T) {
		// On a new server the upkeep is the only thing that queues a fetch,
		// and the only way back once a fetch has been given up.
		app.UpkeepOnce(ctx, a.deps, a.modules)
		var n int
		var tenantID, firstTenant string
		var runAfter time.Time
		require.NoError(t, admin.QueryRow(ctx, `SELECT count(*), coalesce(min(tenant_id), ''), coalesce(min(run_after), 'epoch'),
			exchange_rate_fetch_tenant() FROM job WHERE kind = 'exchange_rates.fetch' AND status = 'pending'`).Scan(&n, &tenantID, &runAfter, &firstTenant))
		require.Equal(t, 1, n, "one fetch queued")
		assert.NotEmpty(t, firstTenant)
		assert.Equal(t, firstTenant, tenantID)
		assert.WithinDuration(t, time.Now(), runAfter, time.Minute, "due now: none stored")
		app.UpkeepOnce(ctx, a.deps, a.modules)
		n, _ = waiting()
		assert.Equal(t, 1, n, "the next round queues none while one waits")
		_, err := admin.Exec(ctx, `DELETE FROM job WHERE kind = 'exchange_rates.fetch'`)
		require.NoError(t, err)
	})

	t.Run("none stored: fetched at once, then a day later", func(t *testing.T) {
		queued, err := a.modules.Rates.ScheduleIn(ctx, tenant.ID)
		require.NoError(t, err)
		assert.True(t, queued)
		n, runAfter := waiting()
		assert.Equal(t, 1, n)
		assert.WithinDuration(t, time.Now(), runAfter, time.Minute, "due now: none stored")
		queued, err = a.modules.Rates.ScheduleIn(ctx, tenant.ID)
		require.NoError(t, err)
		assert.False(t, queued, "one fetch for the server")
		queued, err = a.modules.Rates.Schedule(ctx)
		require.NoError(t, err)
		assert.False(t, queued, "the worker's upkeep queues none while one waits")

		runCoreJobsUntilIdle(t, a, tenant.ID)
		got := rates()
		require.Len(t, got, 4)
		assert.Equal(t, api.ExchangeRate{Currency: "USD", Unit: 1, Rate: "4.4215", Date: got["USD"].Date, FetchedAt: got["USD"].FetchedAt}, got["USD"])
		assert.Equal(t, "2026-12-09", got["USD"].Date.String())
		assert.Equal(t, 100, got["JPY"].Unit, "yen are quoted per 100")
		assert.Equal(t, "2.95", got["JPY"].Rate)
		assert.Equal(t, 100, got["INR"].Unit)
		assert.Equal(t, "5.03", got["INR"].Rate)
		assert.NotContains(t, got, "AED", "a currency Bank Negara did not quote is not guessed")
		bnm.mu.Lock()
		assert.Equal(t, "application/vnd.BNM.API.v1+json", bnm.accept)
		assert.Equal(t, "quote=rm", bnm.query, "rates in ringgit")
		bnm.mu.Unlock()

		n, runAfter = waiting()
		assert.Equal(t, 1, n, "the next fetch is queued")
		assert.WithinDuration(t, time.Now().Add(24*time.Hour), runAfter, time.Minute, "a day later")
	})

	t.Run("queued by the upkeep a day after the last fetch", func(t *testing.T) {
		_, err := admin.Exec(ctx, `DELETE FROM job WHERE kind = 'exchange_rates.fetch'`)
		require.NoError(t, err)
		queued, err := a.modules.Rates.ScheduleIn(ctx, tenant.ID)
		require.NoError(t, err)
		assert.True(t, queued)
		_, runAfter := waiting()
		assert.WithinDuration(t, time.Now().Add(24*time.Hour), runAfter, time.Minute, "rates fetched today: tomorrow")
	})

	t.Run("a failed fetch keeps the rates and logs no figure", func(t *testing.T) {
		var logs bytes.Buffer
		w, err := app.NewWorker(a.deps, a.modules)
		require.NoError(t, err)
		w.Tenant = tenant.ID
		w.Logger = slog.New(slog.NewJSONHandler(&logs, nil))
		for _, answer := range []struct {
			status int
			body   string
		}{
			{http.StatusServiceUnavailable, `{"message": "USD 4.9999 unavailable"}`},
			{http.StatusOK, `{"data": "USD 4.9999"}`},
			{http.StatusOK, `<html>USD 4.9999</html>`},
		} {
			bnm.answer(answer.status, answer.body)
			dueNow()
			found, err := w.RunOnce(ctx)
			require.NoError(t, err)
			require.True(t, found)
			assert.Equal(t, "4.4215", rates()["USD"].Rate, "the last rates stay")
		}
		var lastError string
		var attempts int
		require.NoError(t, admin.QueryRow(ctx, `SELECT last_error, attempts FROM job WHERE kind = 'exchange_rates.fetch' AND status = 'pending'`).Scan(&lastError, &attempts))
		assert.Equal(t, 3, attempts, "tried again by the queue")
		assert.Contains(t, lastError, "Bank Negara Malaysia")
		assert.Contains(t, logs.String(), "job failed")
		assert.Contains(t, logs.String(), "HTTP 503")
		assert.NotContains(t, logs.String(), "4.9999")
		assert.NotContains(t, lastError, "4.9999")
		n, _ := waiting()
		assert.Equal(t, 1, n, "still one fetch")

		bnm.answer(http.StatusOK, bnmDay2)
		dueNow()
		runCoreJobsUntilIdle(t, a, tenant.ID)
		got := rates()
		assert.Equal(t, "4.43", got["USD"].Rate)
		assert.Equal(t, "2026-12-10", got["USD"].Date.String())
		assert.Equal(t, "2026-12-09", got["JPY"].Date.String(), "one not quoted today keeps its day's rate")
		n, _ = waiting()
		assert.Equal(t, 1, n, "one next fetch, a day later")
	})
}
