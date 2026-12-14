package emails

import (
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
)

// Only what Microsoft did not do, or what does the same when done twice, is
// asked once more, and only after a short wait.
func TestOutlookAsksAgainOnlyWhatIsSafe(t *testing.T) {
	t.Parallel()
	soon, later := time.Now().Add(2*time.Second), time.Now().Add(time.Minute)
	message := "https://graph.microsoft.com/v1.0/me/messages/AAMk"
	for _, c := range []struct {
		why         string
		err         *outlookGraphError
		method      string
		target      string
		conditional bool
		again       bool
	}{
		{"slowed down: Microsoft did nothing", &outlookGraphError{status: 429, retry: soon}, http.MethodPost, message + "/replyAll", false, true},
		{"slowed down with no wait named", &outlookGraphError{status: 429}, http.MethodPatch, message, false, true},
		{"a long wait: not within the request", &outlookGraphError{status: 429, retry: later}, http.MethodPatch, message, false, false},
		{"refused here while the mailbox waits", &outlookGraphError{status: 429, retry: soon, paused: true}, http.MethodGet, message, false, false},
		{"busy, reading", &outlookGraphError{status: 503}, http.MethodGet, message, false, true},
		{"busy, setting a field", &outlookGraphError{status: 503, retry: soon}, http.MethodPatch, message, false, true},
		{"busy, deleting: it may be gone", &outlookGraphError{status: 503}, http.MethodDelete, message, false, false},
		{"busy, saving a draft only if unchanged", &outlookGraphError{status: 503}, http.MethodPatch, message, true, false},
		{"slowed down, saving a draft only if unchanged", &outlookGraphError{status: 429}, http.MethodPatch, message, true, true},
		{"busy, moving (its id stays)", &outlookGraphError{status: 503}, http.MethodPost, message + "/move", false, true},
		{"busy, a reply: it may have gone", &outlookGraphError{status: 503}, http.MethodPost, message + "/replyAll", false, false},
		{"busy, a send: it may have gone", &outlookGraphError{status: 503}, http.MethodPost, message + "/send", false, false},
		{"busy for long", &outlookGraphError{status: 503, retry: later}, http.MethodGet, message, false, false},
		{"another failure", &outlookGraphError{status: 500}, http.MethodGet, message, false, false},
		{"no answer", &outlookGraphError{}, http.MethodGet, message, false, false},
	} {
		assert.Equal(t, c.again, outlookAgain(c.err, c.method, c.target, c.conditional), c.why)
	}
}

func said(t *testing.T, err error) string {
	t.Helper()
	problem, ok := apperr.As(err)
	if !assert.True(t, ok, "%v", err) {
		return ""
	}
	return problem.Message
}

// Outlook busy is said plainly; a change whose outcome is not known still
// says to check Outlook.
func TestOutlookBusyIsSaidPlainly(t *testing.T) {
	t.Parallel()
	slowed, busy := &outlookGraphError{status: 429}, &outlookGraphError{status: 503}
	assert.Equal(t, "Outlook is busy right now and did not make the change. Try again in a minute.", said(t, outlookFailure(slowed, true)))
	assert.Equal(t, "Outlook is busy right now and did not make the change. Try again in a minute.", said(t, outlookChangeFailure(slowed)))
	assert.Equal(t, "Outlook is busy right now. Try again in a minute.", said(t, outlookFailure(slowed, false)))
	assert.Equal(t, "Outlook is busy right now. Try again in a minute.", said(t, outlookFailure(busy, false)))
	assert.Equal(t, "Outlook is busy right now. Try again in a minute.", said(t, outlookChangeFailure(busy)), "a change safe to make again")
	assert.Equal(t, "Outlook did not confirm the change. Check Outlook before trying again.", said(t, outlookFailure(busy, true)), "a reply may have gone")
	assert.Equal(t, "Outlook did not confirm the change. Check Outlook before trying again.", said(t, outlookChangeFailure(&outlookGraphError{})), "no answer")
}

// A sync Outlook slowed down says what happens next, in plain words.
func TestOutlookSyncSaysASlowDownPlainly(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "Outlook asked HyPlug to slow down; HyPlug will carry on in 2 minutes.",
		outlookSyncFailure(&outlookGraphError{status: 429, code: "ApplicationThrottled"}, 2*time.Minute-time.Second))
	assert.Equal(t, "Outlook is busy right now; HyPlug will carry on in 5 minutes.",
		outlookSyncFailure(&outlookGraphError{status: 503}, 4*time.Minute+10*time.Second))
	assert.Equal(t, "Outlook denied mailbox access. Reconnect in Email connection.", outlookSyncFailure(&outlookGraphError{status: 403}, time.Minute))
	assert.Equal(t, "Outlook could not sync (Microsoft said ErrorItemNotFound). HyPlug will retry.",
		outlookSyncFailure(&outlookGraphError{status: 500, code: "ErrorItemNotFound"}, 2*time.Minute))
	for wait, words := range map[time.Duration]string{
		0: "a minute", 50 * time.Second: "a minute", 61 * time.Second: "2 minutes", 90 * time.Minute: "90 minutes", 3 * time.Hour: "about 3 hours",
	} {
		assert.Equal(t, words, inMinutes(wait), wait.String())
	}
}

// A change Outlook was busy with (503) may have been made then: asked once
// more and refused (429), it is still said as busy, never as a change
// Outlook did not make.
func TestAChangeBusyThenSlowedDownIsNotSaidAsNotMade(t *testing.T) {
	t.Parallel()
	var asked atomic.Int32
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if asked.Add(1) == 1 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Retry-After", "1")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()
	s := &Service{connections: ConnectionSettings{HTTPClient: server.Client()}, graph: graphlimit.New(2)}
	err := s.outlookRequest(t.Context(), "token", http.MethodPatch, server.URL+"/me/messages/AAMk", map[string]bool{"isRead": true}, nil)
	assert.Equal(t, int32(2), asked.Load(), "asked once more")
	assert.Equal(t, outlookBusy, said(t, outlookChangeFailure(err)), "Outlook may have made it the first time")
}
