package calendars

import (
	"context"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
)

// The calendar's requests count towards the same Microsoft limits as the
// mailbox's mail: they take the same turns, a wait Microsoft asked of the
// mail holds the calendar, and one it asked of the calendar holds the mail.
func TestCalendarRequestsTakeTheMailboxsTurns(t *testing.T) {
	t.Parallel()
	var inFlight, most, asked atomic.Int32
	var throttle atomic.Bool
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked.Add(1)
		now := inFlight.Add(1)
		defer inFlight.Add(-1)
		for seen := most.Load(); now > seen && !most.CompareAndSwap(seen, now); seen = most.Load() {
		}
		if throttle.Load() {
			w.Header().Set("Retry-After", "60")
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		time.Sleep(10 * time.Millisecond)
		_, _ = w.Write([]byte(`{"id":"calendar"}`))
	}))
	defer server.Close()
	turns := graphlimit.New(2)
	m := New(nil)
	m.ConnectOutlookWith(Deps{}, Config{HTTP: server.Client(), Provider: Provider{AuthorizeURL: server.URL, TokenURL: server.URL, GraphURL: server.URL}})
	m.LimitGraphWith(turns)
	turns.Name("calendar-token", "recruiter@example.test")
	turns.Name("mail-token", "Recruiter@example.test")
	ctx := context.Background()

	release, err := turns.Take(ctx, "mail-token") // the mail's request, all along
	require.NoError(t, err)
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() {
			_, err := m.service.request(ctx, http.MethodGet, server.URL+"/me/calendar", "calendar-token", nil, "")
			assert.NoError(t, err)
		})
	}
	wg.Wait()
	release()
	assert.Equal(t, int32(1), most.Load(), "the mail holds one of the two turns: the calendar has the other")

	turns.Heed("mail-token", http.StatusTooManyRequests, http.Header{"Retry-After": {"60"}})
	before := asked.Load()
	_, err = m.service.request(ctx, http.MethodGet, server.URL+"/me/calendar", "calendar-token", nil, "")
	var provider *providerError
	require.ErrorAs(t, err, &provider)
	assert.Equal(t, http.StatusTooManyRequests, provider.Status)
	assert.InDelta(t, time.Minute.Seconds(), provider.Retry.Seconds(), 2, "the wait the mail was asked")
	assert.Equal(t, before, asked.Load(), "Microsoft is not asked while it asked HyPlug to wait")

	other := graphlimit.New(2) // the calendar asked to slow down holds the mail
	m.LimitGraphWith(other)
	other.Name("calendar-token", "recruiter@example.test")
	other.Name("mail-token", "recruiter@example.test")
	throttle.Store(true)
	_, err = m.service.request(ctx, http.MethodGet, server.URL+"/me/calendar", "calendar-token", nil, "")
	require.ErrorAs(t, err, &provider)
	_, err = other.Take(ctx, "mail-token")
	var paused *graphlimit.Paused
	require.ErrorAs(t, err, &paused)
}
