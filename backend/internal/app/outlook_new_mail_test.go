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
		_, err := testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute' WHERE tenant_id = $1", tenant.ID)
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

// withRuleFolder adds the owner's own folder under the Inbox, JobStreet, that
// an Outlook rule moves JobStreet's emails into, and the mailbox's recent mail
// as Outlook lists it across every folder.
func withRuleFolder(f *outlookMailFixture, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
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
			f.mu.Lock()
			folder := f.folder
			f.mu.Unlock()
			items := []any{}
			if folder != "" {
				items = append(items, map[string]any{"id": "remote-message", "parentFolderId": folder, "receivedDateTime": time.Now().UTC()})
			}
			write(map[string]any{"value": items})
		default:
			next(w, r)
		}
	}
}

func TestMailAnOutlookRuleMovesToTheOwnersFolderArrivesWithinSeconds(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	f := &outlookMailFixture{} // no mail yet
	asked := &pulls{by: map[string]int{}}
	connectTestOutlook(t, a, token, asked.wrap(withRuleFolder(f, f.serve)))
	mail := func() api.OutlookMailPage {
		r := a.request("GET", "/v1/outlook/mail", token, nil)
		require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
		var page api.OutlookMailPage
		r.JSON(&page)
		return page
	}
	require.Equal(t, http.StatusNoContent, a.request("POST", "/v1/outlook/mail", token, nil).Status)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	runPostponedCalendarJobs(t, a, tenant.ID) // seven folders: the later runs reach the rest
	runPostponedCalendarJobs(t, a, tenant.ID)
	require.False(t, mail().Syncing, "every folder loaded")
	asked.take()
	checked := func(inbox, others string) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE email_outlook_folder SET checked_at = now() - CASE WHEN kind = 'inbox' THEN $2 ELSE $3 END::interval
			WHERE tenant_id = $1`, tenant.ID, inbox, others)
		require.NoError(t, err)
	}
	run := func() map[string]int {
		t.Helper()
		runPostponedCalendarJobs(t, a, tenant.ID)
		return asked.take()
	}
	inJobStreet := func() bool {
		t.Helper()
		var n int
		require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT count(*) FROM email_outlook_message m JOIN email_outlook_folder f ON f.id = m.folder_id
			WHERE m.tenant_id = $1 AND f.remote_id = 'jobstreet'`, tenant.ID).Scan(&n))
		return n == 1
	}

	// JobStreet's email arrives, and the owner's Outlook rule moves it to JobStreet.
	f.mu.Lock()
	f.folder = "jobstreet"
	f.mu.Unlock()
	checked("25 seconds", "30 seconds") // the Inbox is due; the others were checked moments ago
	got := run()
	assert.Equal(t, 1, got["jobstreet"], "the folder with new mail, in the same run: %v", got)
	assert.Equal(t, 1, got["inbox"], "and the Inbox, as always: %v", got)
	assert.True(t, inJobStreet(), "the email is in HyPlug's JobStreet folder")

	checked("25 seconds", "30 seconds")
	assert.Equal(t, map[string]int{"inbox": 1}, run(), "mail HyPlug already has sends no folder ahead")

	t.Run("Refresh checks the folder with new mail first", func(t *testing.T) {
		// Another email from JobStreet, which HyPlug does not have yet.
		_, err := testutil.Current.Admin.Exec(t.Context(), "DELETE FROM email_outlook_message WHERE tenant_id = $1", tenant.ID)
		require.NoError(t, err)
		_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute' WHERE tenant_id = $1", tenant.ID)
		require.NoError(t, err)
		require.Equal(t, http.StatusNoContent, a.request("POST", "/v1/outlook/mail", token, nil).Status)
		runCoreJobsUntilIdle(t, a, tenant.ID) // Refresh's one run, with every folder due
		got := asked.take()
		assert.Equal(t, 1, got["jobstreet"], "ahead of Drafts, Sent Items and the rest: %v", got)
		assert.True(t, inJobStreet())
		done := mail()
		assert.False(t, done.LastSyncAt.MustGet().Before(done.RefreshRequestedAt.MustGet()), "done once the folder with new mail was checked")
	})
}
