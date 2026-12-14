package graphlimit_test

import (
	"context"
	"errors"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
)

// Requests for one mailbox, by its mail token and its calendar token, never
// have more than the limiter's share in flight; another mailbox's do not wait.
func TestOneMailboxNeverHasMoreThanItsShareAtOnce(t *testing.T) {
	t.Parallel()
	l := graphlimit.New(2)
	l.Name("mail-token", "Recruiter@Example.test")
	l.Name("calendar-token", "recruiter@example.test")
	var inFlight, most atomic.Int32
	var wg sync.WaitGroup
	for i := range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			token := "mail-token"
			if i%2 == 1 {
				token = "calendar-token"
			}
			release, err := l.Take(context.Background(), token)
			if !assert.NoError(t, err) {
				return
			}
			defer release()
			now := inFlight.Add(1)
			for {
				seen := most.Load()
				if now <= seen || most.CompareAndSwap(seen, now) {
					break
				}
			}
			time.Sleep(5 * time.Millisecond)
			inFlight.Add(-1)
		}()
	}
	// Another mailbox takes a turn at once meanwhile.
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	release, err := l.Take(ctx, "someone-else")
	require.NoError(t, err)
	release()
	wg.Wait()
	assert.Equal(t, int32(2), most.Load(), "two at once, never more")
}

func TestATurnGivenBackTwiceCountsOnce(t *testing.T) {
	t.Parallel()
	l := graphlimit.New(1)
	release, err := l.Take(context.Background(), "token")
	require.NoError(t, err)
	release()
	release()
	first, err := l.Take(context.Background(), "token")
	require.NoError(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	_, err = l.Take(ctx, "token")
	require.ErrorIs(t, err, context.DeadlineExceeded, "the one turn is taken: the second waits")
	first()
	again, err := l.Take(context.Background(), "token")
	require.NoError(t, err, "a request that gave up waiting holds no turn")
	again()
}

func TestAWaitMicrosoftAskedHoldsTheWholeMailbox(t *testing.T) {
	t.Parallel()
	l := graphlimit.New(2)
	l.Name("mail-token", "recruiter@example.test")
	l.Name("calendar-token", "recruiter@example.test")
	header := http.Header{"Retry-After": {"60"}}
	until := l.Heed("mail-token", http.StatusTooManyRequests, header)
	assert.WithinDuration(t, time.Now().Add(time.Minute), until, 2*time.Second)
	_, err := l.Take(context.Background(), "calendar-token")
	var paused *graphlimit.Paused
	require.ErrorAs(t, err, &paused, "a long wait is refused at once, for the calendar too")
	assert.Equal(t, until, paused.Until)
	release, err := l.Take(context.Background(), "another-mailbox")
	require.NoError(t, err)
	release()
}

func TestAShortWaitIsWaitedOut(t *testing.T) {
	t.Parallel()
	l := graphlimit.New(2)
	until := l.Heed("token", http.StatusTooManyRequests, http.Header{})
	assert.WithinDuration(t, time.Now().Add(graphlimit.DefaultPause), until, time.Second, "a 429 naming no wait: the default")
	start := time.Now()
	release, err := l.Take(context.Background(), "token")
	require.NoError(t, err)
	release()
	assert.GreaterOrEqual(t, time.Since(start), graphlimit.DefaultPause-100*time.Millisecond)

	// One that would end after the request's own time is up is refused at once.
	l.Heed("token", http.StatusTooManyRequests, http.Header{"Retry-After": {"3"}})
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	_, err = l.Take(ctx, "token")
	var paused *graphlimit.Paused
	require.True(t, errors.As(err, &paused), "%v", err)
}

func TestOnlyBusyAnswersHoldTheMailbox(t *testing.T) {
	t.Parallel()
	l := graphlimit.New(1)
	assert.True(t, l.Heed("token", http.StatusServiceUnavailable, http.Header{}).IsZero(), "a 503 naming no wait holds nothing")
	assert.False(t, l.Heed("token", http.StatusNotFound, http.Header{"Retry-After": {"120"}}).IsZero(), "the wait is said")
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	release, err := l.Take(ctx, "token")
	require.NoError(t, err, "only a 429, or a 503 asking for a wait, holds it")
	release()
	l.Heed("token", http.StatusServiceUnavailable, http.Header{"Retry-After": {"120"}})
	_, err = l.Take(ctx, "token")
	var paused *graphlimit.Paused
	require.ErrorAs(t, err, &paused)
	assert.WithinDuration(t, time.Now().Add(2*time.Minute), paused.Until, 2*time.Second)
}

func TestAPauseIsHeldAtMostMaxPause(t *testing.T) {
	t.Parallel()
	l := graphlimit.New(1)
	l.Pause("token", time.Now().Add(time.Hour))
	_, err := l.Take(context.Background(), "token")
	var paused *graphlimit.Paused
	require.ErrorAs(t, err, &paused)
	assert.WithinDuration(t, time.Now().Add(graphlimit.MaxPause), paused.Until, 2*time.Second)
}

func TestRetryAfter(t *testing.T) {
	t.Parallel()
	at := func(v string) time.Time { return graphlimit.RetryAfter(http.Header{"Retry-After": {v}}) }
	assert.WithinDuration(t, time.Now().Add(30*time.Second), at("30"), time.Second)
	assert.True(t, at("0").IsZero())
	assert.True(t, at("-5").IsZero())
	assert.True(t, at("90000").IsZero(), "more than a day")
	assert.True(t, at("soon").IsZero())
	date := time.Now().Add(2 * time.Minute).UTC().Truncate(time.Second)
	assert.Equal(t, date, at(date.Format(http.TimeFormat)).UTC())
	assert.True(t, graphlimit.RetryAfter(http.Header{}).IsZero())
}

func TestANilLimiterLimitsNothing(t *testing.T) {
	t.Parallel()
	var l *graphlimit.Limiter
	l.Name("token", "recruiter@example.test")
	l.Pause("token", time.Now().Add(time.Minute))
	release, err := l.Take(context.Background(), "token")
	require.NoError(t, err)
	release()
	assert.False(t, l.Heed("token", http.StatusTooManyRequests, http.Header{}).IsZero())
}
