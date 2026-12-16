package app_test

// Refresh on the Outlook Mail page always checks Outlook: clicked moments
// after another refresh was checked (the Outlook icon asked one), it is not
// dropped, it is checked a few seconds after that one, and the page shows it
// checking until then; and the folder on screen is checked in that run, right after
// the Inbox, not left for a later one.

import (
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

type refreshMailbox struct {
	a      *testApp
	tenant string
	token  string
	f      *outlookMailFixture
	asked  *pulls // the folders Outlook was asked for
}

// newRefreshMailbox is a connected mailbox, every folder loaded, no mail yet.
func newRefreshMailbox(t *testing.T) *refreshMailbox {
	t.Helper()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	m := &refreshMailbox{a: newTestApp(t), tenant: tenant.ID, token: tenant.Users[api.RoleRecruiter].Token, f: &outlookMailFixture{}, asked: &pulls{by: map[string]int{}}}
	connectTestOutlook(t, m.a, m.token, m.asked.wrap(m.f.serve))
	require.Equal(t, http.StatusNoContent, m.a.request("POST", "/v1/outlook/mail", m.token, nil).Status)
	runCoreJobsUntilIdle(t, m.a, m.tenant)
	runPostponedCalendarJobs(t, m.a, m.tenant) // six folders: the second run reaches the rest
	require.False(t, m.mail(t, "").Syncing, "every folder loaded")
	return m
}

func (m *refreshMailbox) mail(t *testing.T, folder string) api.OutlookMailPage {
	t.Helper()
	path := "/v1/outlook/mail"
	if folder != "" {
		path += "?folder=" + url.QueryEscape(folder)
	}
	r := m.a.request("GET", path, m.token, nil)
	require.Equal(t, http.StatusOK, r.Status, "%s", r.Body)
	var page api.OutlookMailPage
	r.JSON(&page)
	return page
}

func (m *refreshMailbox) refresh(t *testing.T, folder string) {
	t.Helper()
	path := "/v1/outlook/mail"
	if folder != "" {
		path += "?folder=" + url.QueryEscape(folder)
	}
	require.Equal(t, http.StatusNoContent, m.a.request("POST", path, m.token, nil).Status)
}

// arrives is an email Outlook now has in that folder.
func (m *refreshMailbox) arrives(folder string) {
	m.f.mu.Lock()
	m.f.folder = folder
	m.f.mu.Unlock()
}

// checking is whether the page shows a refresh being checked (web: mailChecking).
func checking(page api.OutlookMailPage) bool {
	asked := page.RefreshRequestedAt
	if !asked.IsSpecified() || asked.IsNull() || !page.Error.IsNull() {
		return false
	}
	return page.LastSyncAt.IsNull() || page.LastSyncAt.MustGet().Before(asked.MustGet())
}

// nextCheck is when the mailbox's sync runs next (its live chain's job).
func (m *refreshMailbox) nextCheck(t *testing.T) time.Time {
	t.Helper()
	var at time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `SELECT j.run_after FROM job j JOIN email_outlook_sync s ON s.generation = j.payload->>'generation'
		WHERE j.tenant_id = $1 AND j.kind = 'email.outlook_sync' AND j.status = 'pending'`, m.tenant).Scan(&at))
	return at
}

func TestRefreshMomentsAfterACheckIsNotDropped(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)

	// The Outlook icon asked for new mail, and it was checked at once.
	_, err := testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute' WHERE tenant_id = $1", m.tenant)
	require.NoError(t, err)
	m.refresh(t, "")
	runCoreJobsUntilIdle(t, m.a, m.tenant)
	checked := m.mail(t, "")
	require.False(t, checking(checked), "the icon's check is done")

	// An email arrives; Refresh is clicked moments later.
	m.arrives("inbox")
	m.refresh(t, "")
	asking := m.mail(t, "")
	assert.True(t, checking(asking), "Refresh shows it checking, not a flicker that does nothing")
	assert.True(t, asking.RefreshRequestedAt.MustGet().After(checked.RefreshRequestedAt.MustGet()))
	next := m.nextCheck(t)
	before := checked.RefreshRequestedAt.MustGet()
	assert.False(t, next.Before(before.Add(4900*time.Millisecond)), "not sooner than a few seconds after the refresh before it: %v after it", next.Sub(before))
	assert.True(t, next.Before(time.Now().Add(6*time.Second)), "checked within seconds, not at the next run 20 seconds on: in %v", time.Until(next))

	t.Run("a click while that check is still to come joins it", func(t *testing.T) {
		m.refresh(t, "")
		again := m.mail(t, "")
		assert.True(t, again.RefreshRequestedAt.MustGet().Equal(asking.RefreshRequestedAt.MustGet()), "the same check")
		assert.Equal(t, next, m.nextCheck(t), "no second run is queued")
	})

	runPostponedCalendarJobs(t, m.a, m.tenant) // that check, when its time comes
	done := m.mail(t, "")
	assert.False(t, checking(done), "done once checked")
	require.Len(t, done.Items, 1, "the new email is in the list")
	assert.Equal(t, "Availability for the interview", done.Items[0].Subject)
}

func TestRefreshChecksTheFolderOnScreen(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	var junk string
	for _, f := range m.mail(t, "").Folders {
		if f.Kind == "junkemail" {
			junk = f.Id
		}
	}
	require.NotEmpty(t, junk)

	// An email lands in Junk Email (the fake Outlook does not list recent
	// mail across folders, so only checking that folder finds it), and
	// Refresh is clicked there.
	m.arrives("junkemail")
	_, err := testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute' WHERE tenant_id = $1", m.tenant)
	require.NoError(t, err)
	// As on a first walk of the mailbox, no folder checked yet: Outlook's own
	// folders would come first.
	_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_folder SET checked_at = NULL WHERE tenant_id = $1", m.tenant)
	require.NoError(t, err)
	m.refresh(t, junk)
	// The Outlook icon asks too, before that check runs: it joins it, Junk Email still first.
	m.refresh(t, "")
	runCoreJobsUntilIdle(t, m.a, m.tenant) // Refresh's one run
	page := m.mail(t, junk)
	assert.False(t, checking(page), "done")
	require.Len(t, page.Items, 1, "the folder on screen was checked in that run, ahead of Drafts, Sent Items and Archive")
}

// After Outlook refused the mailbox (or was busy), a click still checks, but
// no sooner than 20 seconds after the click before or the run that failed.
func TestRefreshAfterAFailedCheckWaitsLonger(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	var asked time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `UPDATE email_outlook_sync SET requested_at = now() - interval '2 seconds',
		last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute', sync_error = 'Outlook is busy right now; HyPlug will carry on in 2 minutes.'
		WHERE tenant_id = $1 RETURNING requested_at`, m.tenant).Scan(&asked))
	m.refresh(t, "")
	assert.True(t, checking(m.mail(t, "")), "not dropped")
	next := m.nextCheck(t)
	assert.False(t, next.Before(asked.Add(19900*time.Millisecond)), "not sooner than 20 seconds after the click before: %v after it", next.Sub(asked))

	t.Run("the background run failed moments ago", func(t *testing.T) {
		var failed time.Time
		require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `UPDATE email_outlook_sync SET requested_at = now() - interval '1 hour',
			last_sync_at = now() - interval '1 minute', ran_at = clock_timestamp(), sync_error = 'Outlook is busy right now; HyPlug will carry on in 2 minutes.'
			WHERE tenant_id = $1 RETURNING ran_at`, m.tenant).Scan(&failed))
		m.refresh(t, "")
		next := m.nextCheck(t)
		assert.False(t, next.Before(failed.Add(19900*time.Millisecond)), "not sooner than 20 seconds after the run that failed: %v after it", next.Sub(failed))
	})
}

// A folder Outlook would not hand over waits its ten minutes whatever is
// clicked; the Inbox does not (its failure is the mailbox's, and refreshes
// are then 20 seconds apart).
func TestRefreshKeepsARefusedFoldersWait(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE email_outlook_folder SET checked_at = now() + interval '10 minutes'
		WHERE tenant_id = $1 AND remote_id IN ('inbox', 'drafts')`, m.tenant)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute' WHERE tenant_id = $1", m.tenant)
	require.NoError(t, err)
	m.asked.take()
	m.refresh(t, "")
	runCoreJobsUntilIdle(t, m.a, m.tenant)
	got := m.asked.take()
	assert.Equal(t, 1, got["inbox"], "the Inbox is asked for again: %v", got)
	assert.Zero(t, got["drafts"], "Drafts waits: %v", got)
}

// A click moments after the background run checked Outlook is checked a few
// seconds after that run, not at once: Microsoft is asked at most once every
// few seconds however Refresh is clicked.
func TestRefreshMomentsAfterTheBackgroundRun(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	var checked time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = clock_timestamp(),
		ran_at = clock_timestamp() WHERE tenant_id = $1 RETURNING last_sync_at`, m.tenant).Scan(&checked))
	m.refresh(t, "")
	assert.True(t, checking(m.mail(t, "")), "not dropped")
	next := m.nextCheck(t)
	assert.False(t, next.Before(checked.Add(4900*time.Millisecond)), "%v after the run", next.Sub(checked))
}

// While Microsoft asked HyPlug to wait, a click asks Microsoft nothing: the
// mailbox still says when HyPlug carries on, and the run it waits for stays.
func TestRefreshWhileOutlookAskedHyPlugToWait(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	const slowDown = "Outlook asked HyPlug to slow down; HyPlug will carry on in 2 minutes."
	_, err := testutil.Current.Admin.Exec(t.Context(), `UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute',
		sync_error = $2, retry_at = now() + interval '2 minutes' WHERE tenant_id = $1`, m.tenant, slowDown)
	require.NoError(t, err)
	waiting := m.nextCheck(t)
	m.refresh(t, "")
	page := m.mail(t, "")
	assert.Equal(t, slowDown, page.Error.MustGet(), "still says why, and when it carries on")
	assert.Equal(t, waiting, m.nextCheck(t), "no run sooner than Microsoft asked")

	_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET retry_at = now() - interval '1 second' WHERE tenant_id = $1", m.tenant)
	require.NoError(t, err)
	m.refresh(t, "")
	assert.True(t, checking(m.mail(t, "")), "once the wait is over, a click checks again")
}

// A run with no folder due (all of them waiting) still answers the refresh:
// the page does not spin on, and the next click is checked.
func TestRefreshAnsweredWhenNoFolderIsDue(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	_, err := testutil.Current.Admin.Exec(t.Context(), `DELETE FROM email_outlook_folder WHERE tenant_id = $1 AND remote_id = 'inbox'`, m.tenant)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), `UPDATE email_outlook_folder SET checked_at = now() + interval '10 minutes' WHERE tenant_id = $1`, m.tenant)
	require.NoError(t, err)
	_, err = testutil.Current.Admin.Exec(t.Context(), "UPDATE email_outlook_sync SET requested_at = now() - interval '1 minute', last_sync_at = now() - interval '1 minute', ran_at = now() - interval '1 minute' WHERE tenant_id = $1", m.tenant)
	require.NoError(t, err)
	m.refresh(t, "")
	runCoreJobsUntilIdle(t, m.a, m.tenant)
	assert.False(t, checking(m.mail(t, "")), "answered")
}

// A refresh joining a check that will never come (the sync's run was lost:
// stopped after a restore, or died) queues one, no sooner than Microsoft
// asked.
func TestRefreshJoiningALostCheckQueuesOne(t *testing.T) {
	t.Parallel()
	m := newRefreshMailbox(t)
	var until time.Time
	require.NoError(t, testutil.Current.Admin.QueryRow(t.Context(), `UPDATE email_outlook_sync SET sync_error = 'Outlook asked HyPlug to slow down; HyPlug will carry on in a minute.',
		retry_at = now() + interval '30 seconds' WHERE tenant_id = $1 RETURNING retry_at`, m.tenant).Scan(&until))
	_, err := testutil.Current.Admin.Exec(t.Context(), `DELETE FROM job WHERE tenant_id = $1 AND kind = 'email.outlook_sync' AND status = 'pending'`, m.tenant)
	require.NoError(t, err)
	m.refresh(t, "")
	next := m.nextCheck(t)
	assert.False(t, next.Before(until.Add(-time.Millisecond)), "no sooner than Microsoft asked: %v before", until.Sub(next))
}
