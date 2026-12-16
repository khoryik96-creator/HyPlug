package app_test

// New mail reaches HyPlug's Outlook within seconds, as in Outlook: the Inbox
// is checked every run (about every 20 seconds) and ahead of every other
// folder, which are checked every two minutes; a folder with mail HyPlug does
// not have yet (one an Outlook rule moves mail into) is checked in the same
// run; Refresh says when its check is done.

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// pulls counts the folders the fake Outlook was asked for new mail, by folder.
type pulls struct {
	mu sync.Mutex
	by map[string]int
}

func (p *pulls) wrap(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, "/messages/delta") {
			parts := strings.Split(r.URL.Path, "/")
			id := parts[3]
			if parts[2] != "mailFolders" {
				id = strings.TrimSuffix(strings.TrimPrefix(parts[2], "mailfolders('"), "')")
			}
			p.mu.Lock()
			p.by[id]++
			p.mu.Unlock()
		}
		next(w, r)
	}
}

func (p *pulls) take() map[string]int {
	p.mu.Lock()
	defer p.mu.Unlock()
	out := p.by
	p.by = map[string]int{}
	return out
}

func TestNewMailInTheInboxArrivesWithinSeconds(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := &outlookMailFixture{folder: "inbox"}
	asked := &pulls{by: map[string]int{}}
	connectTestOutlook(t, a, token, asked.wrap(f.serve))
	mail := func() api.OutlookMailPage {
		r := a.request("GET", "/v1/outlook/mail", token, nil)
		require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
		var page api.OutlookMailPage
		r.JSON(&page)
		return page
	}
	require.Equal(t, http.StatusNoContent, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	runPostponedCalendarJobs(t, a, tenant.ID) // six folders: the second run reaches the rest
	require.False(t, mail().Syncing, "every folder loaded")
	asked.take()
	checked := func(inbox, others string) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE email_outlook_folder SET checked_at = now() - CASE WHEN kind = 'inbox' THEN $2 ELSE $3 END::interval
			WHERE tenant_id = $1`, tenant.ID, inbox, others)
		require.NoError(t, err)
	}
	run := func() map[string]int { // the next run of the mailbox's sync, now
		t.Helper()
		runPostponedCalendarJobs(t, a, tenant.ID)
		return asked.take()
	}

	checked("25 seconds", "25 seconds")
	assert.Equal(t, map[string]int{"inbox": 1}, run(), "the Inbox at every run; the other folders every two minutes")

	checked("3 minutes", "10 minutes") // all due, the others longer: the Inbox still goes first
	got := run()
	assert.Equal(t, 1, got["inbox"], "the Inbox first, whatever else is due: %v", got)
	assert.Len(t, got, 4, "four folders a run")

	t.Run("Refresh says when its check is done", func(t *testing.T) {
		_, err := testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute' WHERE tenant_id = $1", tenant.ID)
		require.NoError(t, err)
		before := mail()
		require.Equal(t, http.StatusNoContent, a.request("POST", "/v1/outlook/mail", token, nil).Status)
		asking := mail()
		require.True(t, asking.RefreshRequestedAt.IsSpecified() && !asking.RefreshRequestedAt.IsNull())
		asked := asking.RefreshRequestedAt.MustGet()
		assert.True(t, asked.After(before.LastSyncAt.MustGet()), "asked after the last check: still checking")
		runCoreJobsUntilIdle(t, a, tenant.ID)
		done := mail()
		assert.False(t, done.LastSyncAt.MustGet().Before(asked), "checked since it was asked: done")
		assert.True(t, done.RefreshRequestedAt.MustGet().Equal(asked))
	})
}

// ruleMailbox is a connected Outlook mailbox, every folder loaded, with the
// owner's own folder under the Inbox, JobStreet, that an Outlook rule moves
// JobStreet's emails into.
type ruleMailbox struct {
	a      *testApp
	tenant string
	token  string
	f      *outlookMailFixture
	asked  *pulls
	// listing is Outlook's answer to the list of the mailbox's recent mail
	// across every folder: 0 lists it, any other status refuses it.
	listing atomic.Int32
}

func newRuleMailbox(t *testing.T) *ruleMailbox {
	t.Helper()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	m := &ruleMailbox{a: newTestApp(t), tenant: tenant.ID, token: tenant.Users[api.RoleRecruiter].Token, f: &outlookMailFixture{}, asked: &pulls{by: map[string]int{}}}
	connectTestOutlook(t, m.a, m.token, m.asked.wrap(m.serve))
	require.Equal(t, http.StatusNoContent, m.a.request("POST", "/v1/outlook/mail", m.token, nil).Status)
	runCoreJobsUntilIdle(t, m.a, m.tenant)
	runPostponedCalendarJobs(t, m.a, m.tenant) // seven folders: the later runs reach the rest
	runPostponedCalendarJobs(t, m.a, m.tenant)
	require.False(t, m.mail(t).Syncing, "every folder loaded")
	m.asked.take()
	return m
}

func (m *ruleMailbox) serve(w http.ResponseWriter, r *http.Request) {
	write := func(value any) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(value)
	}
	switch {
	case r.URL.Path == "/me/mailFolders":
		names := map[string]string{"inbox": "Inbox", "sentitems": "Sent Items", "drafts": "Drafts", "deleteditems": "Deleted Items", "junkemail": "Junk Email", "archive": "Archive"}
		folders := []any{}
		for _, id := range []string{"inbox", "sentitems", "drafts", "deleteditems", "junkemail", "archive"} {
			children := 0
			if id == "inbox" {
				children = 1
			}
			folders = append(folders, map[string]any{"id": id, "displayName": names[id], "childFolderCount": children})
		}
		write(map[string]any{"value": folders})
	case r.URL.Path == "/me/mailFolders/inbox/childFolders":
		write(map[string]any{"value": []any{map[string]any{"id": "jobstreet", "displayName": "JobStreet", "parentFolderId": "inbox", "childFolderCount": 0}}})
	case r.URL.Path == "/me/messages" && r.Method == http.MethodGet:
		if status := int(m.listing.Load()); status != 0 {
			w.Header().Set("Retry-After", "30")
			w.WriteHeader(status)
			return
		}
		m.f.mu.Lock()
		folder := m.f.folder
		m.f.mu.Unlock()
		items := []any{}
		if folder != "" {
			items = append(items, map[string]any{"id": "remote-message", "parentFolderId": folder, "receivedDateTime": time.Now().UTC()})
		}
		write(map[string]any{"value": items})
	default:
		m.f.serve(w, r)
	}
}

// arrives is an email Outlook puts in that folder (an Outlook rule moves it there).
func (m *ruleMailbox) arrives(folder string) {
	m.f.mu.Lock()
	m.f.folder = folder
	m.f.mu.Unlock()
}

func (m *ruleMailbox) mail(t *testing.T) api.OutlookMailPage {
	t.Helper()
	r := m.a.request("GET", "/v1/outlook/mail", m.token, nil)
	require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
	var page api.OutlookMailPage
	r.JSON(&page)
	return page
}

// checked sets when the Inbox and the other folders were last checked.
func (m *ruleMailbox) checked(t *testing.T, inbox, others string) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE email_outlook_folder SET checked_at = now() - CASE WHEN kind = 'inbox' THEN $2 ELSE $3 END::interval
		WHERE tenant_id = $1`, m.tenant, inbox, others)
	require.NoError(t, err)
}

// run is the mailbox's next sync run, now: the folders it checked.
func (m *ruleMailbox) run(t *testing.T) map[string]int {
	t.Helper()
	runPostponedCalendarJobs(t, m.a, m.tenant)
	return m.asked.take()
}

func (m *ruleMailbox) inJobStreet(t *testing.T) bool {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*) FROM email_outlook_message m JOIN email_outlook_folder f ON f.id = m.folder_id
		WHERE m.tenant_id = $1 AND f.remote_id = 'jobstreet'`, m.tenant).Scan(&n))
	return n == 1
}

func TestMailAnOutlookRuleMovesToTheOwnersFolderArrivesWithinSeconds(t *testing.T) {
	t.Parallel()
	m := newRuleMailbox(t)

	// JobStreet's email arrives, and the owner's Outlook rule moves it to JobStreet.
	m.arrives("jobstreet")
	m.checked(t, "25 seconds", "30 seconds") // the Inbox is due; the others were checked moments ago
	got := m.run(t)
	assert.Equal(t, 1, got["jobstreet"], "the folder with new mail, in the same run: %v", got)
	assert.Equal(t, 1, got["inbox"], "and the Inbox, as always: %v", got)
	assert.True(t, m.inJobStreet(t), "the email is in HyPlug's JobStreet folder")

	m.checked(t, "25 seconds", "30 seconds")
	assert.Equal(t, map[string]int{"inbox": 1}, m.run(t), "mail HyPlug already has sends no folder ahead")

	t.Run("Refresh checks the folder with new mail first", func(t *testing.T) {
		// Another email from JobStreet, which HyPlug does not have yet.
		_, err := testutil.Current.Admin.Exec(t.Context(), "DELETE FROM email_outlook_message WHERE tenant_id = $1", m.tenant)
		require.NoError(t, err)
		_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute' WHERE tenant_id = $1", m.tenant)
		require.NoError(t, err)
		require.Equal(t, http.StatusNoContent, m.a.request("POST", "/v1/outlook/mail", m.token, nil).Status)
		runCoreJobsUntilIdle(t, m.a, m.tenant) // Refresh's one run, with every folder due
		got := m.asked.take()
		assert.Equal(t, 1, got["jobstreet"], "ahead of Drafts, Sent Items and the rest: %v", got)
		assert.True(t, m.inJobStreet(t))
		done := m.mail(t)
		assert.False(t, done.LastSyncAt.MustGet().Before(done.RefreshRequestedAt.MustGet()), "done once the folder with new mail was checked")
	})
}

// When Outlook will not list the recent mail, the folders keep their turns;
// when it asks HyPlug to slow down, the run stops there and waits.
func TestOutlookRefusingTheListOfRecentMail(t *testing.T) {
	t.Parallel()
	m := newRuleMailbox(t)
	m.arrives("jobstreet")

	m.listing.Store(http.StatusBadRequest)
	m.checked(t, "25 seconds", "30 seconds")
	assert.Equal(t, map[string]int{"inbox": 1}, m.run(t), "the Inbox as always; the other folders in their turn")
	assert.True(t, m.mail(t).Error.IsNull(), "the mailbox itself is fine")

	m.listing.Store(http.StatusTooManyRequests) // Outlook is slowing HyPlug down
	m.checked(t, "25 seconds", "30 seconds")
	assert.Empty(t, m.run(t), "nothing more is asked of Outlook in that run")
	assert.False(t, m.mail(t).Error.IsNull(), "the mailbox says it will retry")
}
