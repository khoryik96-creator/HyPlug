package app_test

// Microsoft lets an app have at most four requests in flight at once for one
// Outlook mailbox, and answers more with 429 ApplicationThrottled (the
// mailbox said "Outlook could not sync (Microsoft said ApplicationThrottled)"
// and a mark read "did not confirm" while Outlook itself worked). Every
// request for a mailbox now takes one of its turns (graphlimit): two in the
// API and two in the worker. A wait Microsoft asks for holds the whole
// mailbox; a change it refused is asked once more after a short wait, then
// said plainly.

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/graphlimit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// busyGraph is a fake Microsoft Graph for one mailbox that, like Microsoft,
// answers a fifth request in flight at once with 429 ApplicationThrottled.
// slow (a 429 with Retry-After) answers the next requests whose method and
// path match, as many as it is set to.
type busyGraph struct {
	f                *outlookMailFixture
	inFlight, most   atomic.Int32
	asked, throttled atomic.Int32
	mu               sync.Mutex
	slowMatch        string // "PATCH /me/messages/remote-message"; "" for every request
	slowLeft         int
	slowRetry        string // its Retry-After
}

const busyPictures = 4

func (g *busyGraph) slow(match string, times int, retryAfter string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.slowMatch, g.slowLeft, g.slowRetry = match, times, retryAfter
}

func (g *busyGraph) throttle(w http.ResponseWriter, retryAfter string) {
	g.throttled.Add(1)
	w.Header().Set("Retry-After", retryAfter)
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusTooManyRequests)
	_, _ = w.Write([]byte(`{"error":{"code":"ApplicationThrottled","message":"Application is over its MailboxConcurrency limit."}}`))
}

func (g *busyGraph) serve(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/token" || r.URL.Path == "/profile" { // signing in, not the mailbox
		g.f.serve(w, r)
		return
	}
	g.asked.Add(1)
	now := g.inFlight.Add(1)
	defer g.inFlight.Add(-1)
	for seen := g.most.Load(); now > seen && !g.most.CompareAndSwap(seen, now); seen = g.most.Load() {
	}
	if now > 4 {
		g.throttle(w, "1")
		return
	}
	g.mu.Lock()
	slowed := g.slowLeft > 0 && (g.slowMatch == "" || g.slowMatch == r.Method+" "+r.URL.Path)
	if slowed {
		g.slowLeft--
	}
	retry := g.slowRetry
	g.mu.Unlock()
	if slowed {
		g.throttle(w, retry)
		return
	}
	time.Sleep(15 * time.Millisecond) // Microsoft takes a moment: requests overlap
	write := func(v any) { w.Header().Set("Content-Type", "application/json"); _ = json.NewEncoder(w).Encode(v) }
	switch {
	case r.URL.Path == "/me/messages/remote-message" && r.Method == http.MethodGet:
		html := "<p>See you on Tuesday.</p>"
		for i := range busyPictures {
			html += fmt.Sprintf(`<img src="cid:picture-%d@sig" alt="picture %d">`, i, i)
		}
		write(map[string]any{"body": map[string]string{"contentType": "html", "content": html}})
	case r.URL.Path == "/me/messages/remote-message/attachments":
		list := []any{}
		for i := range busyPictures {
			list = append(list, map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": fmt.Sprintf("picture-%d", i),
				"name": "picture.png", "isInline": true, "size": len(outlookLogo), "contentType": "image/png"})
		}
		write(map[string]any{"value": list})
	case strings.HasPrefix(r.URL.Path, "/me/messages/remote-message/attachments/"):
		id := strings.TrimPrefix(r.URL.Path, "/me/messages/remote-message/attachments/")
		write(map[string]any{"@odata.type": "#microsoft.graph.fileAttachment", "id": id, "contentId": id + "@sig",
			"contentType": "image/png", "contentBytes": base64.StdEncoding.EncodeToString(outlookLogo)})
	case r.URL.Path == "/me/messages/remote-message" && r.Method == http.MethodPatch:
		var body struct {
			IsRead *bool
			Flag   *struct{ FlagStatus string }
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		g.f.mu.Lock()
		if body.IsRead != nil {
			g.f.read = *body.IsRead
		}
		if body.Flag != nil {
			g.f.flag = body.Flag.FlagStatus
		}
		g.f.mu.Unlock()
		write(map[string]any{"lastModifiedDateTime": time.Now().UTC()})
	default:
		g.f.serve(w, r)
	}
}

// busyMailbox is a connected Outlook mailbox, synced, holding one message.
type busyMailbox struct {
	a       *testApp
	tenant  string
	token   string
	g       *busyGraph
	message string // the message's id in HyPlug
}

func newBusyMailbox(t *testing.T) *busyMailbox {
	t.Helper()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	m := &busyMailbox{a: newTestApp(t), tenant: tenant.ID, token: tenant.Users[api.RoleRecruiter].Token,
		g: &busyGraph{f: &outlookMailFixture{folder: "inbox"}}}
	connectTestOutlook(t, m.a, m.token, http.HandlerFunc(m.g.serve))
	require.Equal(t, http.StatusNoContent, m.a.request("POST", "/v1/outlook/mail", m.token, nil).Status)
	runCoreJobsUntilIdle(t, m.a, m.tenant)
	runPostponedCalendarJobs(t, m.a, m.tenant) // six folders: the second run reaches the rest
	page := m.mail(t)
	require.Len(t, page.Items, 1)
	require.True(t, page.Error.IsNull(), "synced without being slowed down")
	m.message = page.Items[0].Id
	return m
}

func (m *busyMailbox) mail(t *testing.T) api.OutlookMailPage {
	t.Helper()
	r := m.a.request("GET", "/v1/outlook/mail", m.token, nil)
	require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
	var page api.OutlookMailPage
	r.JSON(&page)
	return page
}

func (m *busyMailbox) change(change map[string]any) *response {
	return m.a.request("PATCH", "/v1/outlook/messages/"+m.message, m.token, change)
}

// nextSync is when the mailbox's next sync is queued for.
func (m *busyMailbox) nextSync(t *testing.T) time.Time {
	t.Helper()
	var at time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT run_after FROM job
		WHERE tenant_id = $1 AND kind = $2 AND status = 'pending' ORDER BY run_after DESC LIMIT 1`,
		m.tenant, string(api.JobKindEmailOutlookSync)).Scan(&at))
	return at
}

// Opening messages quickly (the web loads the next ones ahead of a click),
// changing them meanwhile and the sync running all at once: never more than
// a process's share of requests reaches Microsoft at once, so none is
// refused, and every message opens with its pictures.
func TestOutlookNeverAsksOneMailboxMoreThanItAllowsAtOnce(t *testing.T) {
	t.Parallel()
	m := newBusyMailbox(t)
	m.g.most.Store(0)
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE job SET run_after = now() WHERE tenant_id = $1 AND status = 'pending'`, m.tenant)
	require.NoError(t, err)

	var wg sync.WaitGroup
	statuses := make(chan string, 16)
	for range 6 {
		wg.Go(func() {
			r := m.a.request(http.MethodGet, "/v1/outlook/messages/"+m.message, m.token, nil)
			var body api.OutlookMessageBody
			if r.Status == http.StatusOK {
				r.JSON(&body)
			}
			statuses <- fmt.Sprintf("read %d, %d pictures missing", r.Status, body.MissingPictures)
		})
	}
	for i := range 3 {
		wg.Go(func() {
			r := m.change(map[string]any{"flagged": i%2 == 0})
			statuses <- fmt.Sprintf("change %d %s", r.Status, r.Body)
		})
	}
	runCoreJobsUntilIdle(t, m.a, m.tenant) // the sync's run, meanwhile
	wg.Wait()
	close(statuses)
	for s := range statuses {
		assert.True(t, s == "read 200, 0 pictures missing" || strings.HasPrefix(s, "change 204"), s)
	}
	assert.Zero(t, m.g.throttled.Load(), "Microsoft never had to refuse a request")
	assert.LessOrEqual(t, m.g.most.Load(), int32(graphlimit.Share), "at most the process's share at once (the API and the worker: four together)")
	assert.True(t, m.mail(t).Error.IsNull(), "the mailbox has nothing to say")
}

// A change Microsoft asked to slow down did nothing: it is asked once more
// after the short wait Microsoft asked, and made; refused again, the person
// is told plainly, and it is not asked a third time.
func TestAnOutlookChangeAskedToSlowDownIsAskedOnceMore(t *testing.T) {
	t.Parallel()
	m := newBusyMailbox(t)

	m.g.slow("PATCH /me/messages/remote-message", 1, "1")
	before := m.g.asked.Load()
	r := m.change(map[string]any{"flagged": true})
	require.Equal(t, http.StatusNoContent, r.Status, "%s", r.Body)
	assert.Equal(t, int32(2), m.g.asked.Load()-before, "asked once more")
	assert.True(t, m.mail(t).Items[0].Flagged, "the change was made")

	m.g.slow("PATCH /me/messages/remote-message", 2, "1")
	before = m.g.asked.Load()
	r = m.change(map[string]any{"flagged": false})
	require.Equal(t, http.StatusServiceUnavailable, r.Status, "%s", r.Body)
	assert.Contains(t, string(r.Body), "Outlook is busy right now and did not make the change. Try again in a minute.")
	assert.NotContains(t, string(r.Body), "did not confirm", "Microsoft said it did nothing")
	assert.Equal(t, int32(2), m.g.asked.Load()-before, "not asked a third time")
	assert.True(t, m.mail(t).Items[0].Flagged, "HyPlug's copy kept as Outlook has it")
}

// Microsoft asking HyPlug to wait holds the whole mailbox: the sync's next
// run is queued no sooner, and says so plainly; meanwhile opening or
// changing a message asks Microsoft nothing and says Outlook is busy.
func TestAWaitMicrosoftAsksForHoldsTheWholeMailbox(t *testing.T) {
	t.Parallel()
	m := newBusyMailbox(t)

	m.g.slow("", 1, "300") // the sync's first request: wait five minutes
	asked := time.Now()
	runPostponedCalendarJobs(t, m.a, m.tenant)
	page := m.mail(t)
	require.False(t, page.Error.IsNull())
	assert.Equal(t, "Outlook asked HyPlug to slow down; HyPlug will carry on in 5 minutes.", page.Error.MustGet())
	assert.False(t, m.nextSync(t).Before(asked.Add(300*time.Second)), "the next run waits as Microsoft asked")

	before := m.g.asked.Load()
	r := m.a.request(http.MethodGet, "/v1/outlook/messages/"+m.message, m.token, nil)
	require.Equal(t, http.StatusServiceUnavailable, r.Status, "%s", r.Body)
	assert.Contains(t, string(r.Body), "Outlook is busy right now. Try again in a minute.")
	r = m.change(map[string]any{"isRead": false})
	require.Equal(t, http.StatusServiceUnavailable, r.Status, "%s", r.Body)
	assert.Contains(t, string(r.Body), "Outlook is busy right now and did not make the change. Try again in a minute.")
	assert.Equal(t, before, m.g.asked.Load(), "Microsoft is not asked while it asked HyPlug to wait")
}

// busyAfter is a fake Microsoft that, once it is asked what after names,
// answers the next requests that match with 429 (Retry-After: 1), as many as
// it was armed with.
type busyAfter struct {
	next         http.Handler
	mu           sync.Mutex
	after, match string // "METHOD /path"
	times, left  int
}

func (b *busyAfter) arm(after, match string, times int) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.after, b.match, b.times, b.left = after, match, times, 0
}

func (b *busyAfter) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	key := r.Method + " " + r.URL.Path
	b.mu.Lock()
	busy := b.left > 0 && key == b.match
	if busy {
		b.left--
	}
	if key == b.after {
		b.left, b.after = b.times, ""
	}
	b.mu.Unlock()
	if busy {
		w.Header().Set("Retry-After", "1")
		w.WriteHeader(http.StatusTooManyRequests)
		return
	}
	b.next.ServeHTTP(w, r)
}

// A change Outlook made, then too busy to show it back (or for the step
// after it): the person is told the change is not confirmed, never that
// Outlook did not make it.
func TestAnOutlookChangeMadeThenSlowedDownIsNotSaidAsNotMade(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	user := tenant.Users[api.RoleRecruiter].Token
	f := newDraftFilesProvider()
	busy := &busyAfter{next: http.HandlerFunc(f.serve)}
	connectTestOutlook(t, a, user, busy)
	require.Equal(t, http.StatusNoContent, a.request("POST", "/v1/outlook/mail", user, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	draft := createDraftForTest(t, a, user)
	f.mu.Lock()
	var remote string
	for id := range f.drafts {
		remote = id
	}
	f.mu.Unlock()
	message := "/me/messages/" + remote

	// The file attached; reading the draft back slowed down, and again.
	busy.arm("POST "+message+"/attachments", "GET "+message, 2)
	r := addDraftFileForTest(t, a, user, draft.MessageId, draft.Version)
	require.Equal(t, http.StatusServiceUnavailable, r.Status, "%s", r.Body)
	assert.Contains(t, string(r.Body), "Outlook did not confirm the change. Check Outlook before trying again.")
	assert.NotContains(t, string(r.Body), "did not make the change")
	f.mu.Lock()
	assert.Len(t, f.files[remote], 1, "Outlook has the file")
	f.mu.Unlock()

	// The draft saved as it is scheduled; its pictures' check slowed down, and again.
	r = a.request("GET", "/v1/outlook/drafts/"+draft.MessageId, user, nil)
	require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
	r.JSON(&draft)
	busy.arm("PATCH "+message, "GET "+message+"/attachments", 2)
	r = a.request("PUT", "/v1/outlook/drafts/"+draft.MessageId+"/send", user, map[string]any{
		"draftVersion": draft.Version, "expectedVersion": 0, "sendAt": time.Now().Add(time.Hour),
		"changes": map[string]any{"subject": "Tuesday interview", "bodyHtml": "<p>See you on Tuesday.</p>"},
	})
	require.Equal(t, http.StatusServiceUnavailable, r.Status, "%s", r.Body)
	assert.Contains(t, string(r.Body), "Outlook did not confirm the change. Check Outlook before trying again.")
	assert.NotContains(t, string(r.Body), "did not make the change")
	f.mu.Lock()
	assert.Equal(t, "Tuesday interview", f.drafts[remote]["subject"], "Outlook saved the draft")
	f.mu.Unlock()
}
