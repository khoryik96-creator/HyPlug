package app_test

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/buildinfo"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/heartbeat"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Settings > System's server checks: the agency that runs the server sees
// whether the workers run and on the API's version, whether files can be kept
// and opened, the disk, and what the alert emails report; others see none.
// (Not parallel: the workers' reports are the server's, one row each.)
func TestTheAgencyRunningTheServerSeesItsChecks(t *testing.T) {
	ctx := context.Background()
	op := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	a := newTestApp(t, map[string]string{"HP_BACKUP_TENANT": op.ID})
	clear := func() { _, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM server_process`) }
	clear()
	t.Cleanup(clear)
	status := func(token string) api.SystemStatus {
		var st api.SystemStatus
		res := a.request(http.MethodGet, "/v1/settings/system", token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&st)
		return st
	}
	owner := op.Users[api.RoleOwner].Token

	// Before any worker reported: nothing wrong, both "never seen".
	sc := status(owner).Server.MustGet()
	assert.Equal(t, buildinfo.Version(), sc.Version)
	require.Len(t, sc.Processes, 2)
	assert.Equal(t, api.ServerProcessStateNeverSeen, sc.Processes[0].State)
	assert.True(t, sc.Processes[0].SeenAt.IsNull())
	assert.True(t, sc.Files.IsNull(), "the files folder works: %v", sc.Files)
	assert.Positive(t, sc.FreeBytes.MustGet())
	assert.Empty(t, problemsAbout(sc.Problems, "worker"))

	// The worker reports as it runs; the AI worker is still on the old version.
	run, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		heartbeat.Run(run, testutil.Current.App, heartbeat.Worker, buildinfo.Version(), slog.New(slog.DiscardHandler))
	}()
	require.Eventually(t, func() bool {
		return status(owner).Server.MustGet().Processes[0].State == api.ServerProcessStateRunning
	}, 5*time.Second, 50*time.Millisecond)
	stop()
	<-done
	require.NoError(t, heartbeat.Beat(ctx, testutil.Current.App, heartbeat.AIWorker, "ai-host/1", "1.0.0", time.Now().Add(-time.Hour)))
	sc = status(op.Users[api.RoleAdmin].Token).Server.MustGet()
	assert.Equal(t, buildinfo.Version(), sc.Processes[0].Version.MustGet())
	ai := sc.Processes[1]
	assert.Equal(t, api.ServerProcessNameAiWorker, ai.Name)
	assert.Equal(t, api.ServerProcessStateOldVersion, ai.State)
	assert.Equal(t, "1.0.0", ai.Version.MustGet())
	assert.Equal(t, []string{"The AI worker still runs version 1.0.0, the rest of HyPlug " + buildinfo.Version() +
		": restart it after the update."}, problemsAbout(sc.Problems, "worker"))

	// The AI worker stopped reporting.
	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE server_process SET seen_at = now() - interval '5 minutes' WHERE name = 'ai-worker'`)
	require.NoError(t, err)
	sc = status(owner).Server.MustGet()
	assert.Equal(t, api.ServerProcessStateStopped, sc.Processes[1].State)
	about := problemsAbout(sc.Problems, "worker")
	require.Len(t, about, 1)
	assert.Contains(t, about[0], "The AI worker has not checked in since")
	assert.Contains(t, about[0], ": the work it does waits (if ")

	// The reader of recorded calls has a line of its own once it has reported
	// (on a laptop there is none: the AI worker reads them).
	require.Len(t, sc.Processes, 2)
	require.NoError(t, heartbeat.Beat(ctx, testutil.Current.App, heartbeat.Speech, "speech-host", buildinfo.Version(), time.Now()))
	sc = status(owner).Server.MustGet()
	require.Len(t, sc.Processes, 3)
	assert.Equal(t, api.ServerProcessNameSpeech, sc.Processes[2].Name)
	assert.Equal(t, api.ServerProcessStateRunning, sc.Processes[2].State)
	_, err = testutil.Current.Admin.Exec(ctx, `UPDATE server_process SET seen_at = now() - interval '5 minutes' WHERE name = 'speech'`)
	require.NoError(t, err)
	sc = status(owner).Server.MustGet()
	assert.Equal(t, api.ServerProcessStateStopped, sc.Processes[2].State)
	about = problemsAbout(sc.Problems, "reader of recorded calls")
	require.Len(t, about, 1)
	assert.Contains(t, about[0], ": the AI worker reads the calls meanwhile, fewer at the same time (if ")
	// An update takes a new one away again when it does not read right on this
	// server: no problem while the one before it goes on reading (1.290.1).
	require.NoError(t, heartbeat.Beat(ctx, testutil.Current.App, heartbeat.Speech, "speech-before", buildinfo.Version(), time.Now().Add(-time.Hour)))
	sc = status(owner).Server.MustGet()
	require.Len(t, sc.Processes, 4)
	assert.Equal(t, api.ServerProcessStateRunning, sc.Processes[2].State)
	assert.Equal(t, api.ServerProcessStateReplaced, sc.Processes[3].State)
	assert.Empty(t, problemsAbout(sc.Problems, "reader of recorded calls"))

	// Another company's owner sees none of it.
	assert.True(t, status(other.Users[api.RoleOwner].Token).Server.IsNull())
}

// From the review of 1.62.0: the workers' reports were one row per kind,
// so two replicas overwrote each other (one stopped never showed), and a
// worker removed for good alerted for ever. Each instance shows on its own;
// one that stopped just before another started (a restart) is "replaced",
// not a problem; the agency that runs the server can forget one, audited.
// (Not parallel: the workers' reports are the server's.)
func TestEachWorkerInstanceShowsAndAStoppedOneCanBeForgotten(t *testing.T) {
	ctx := context.Background()
	op := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin)
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	a := newTestApp(t, map[string]string{"HP_BACKUP_TENANT": op.ID})
	clear := func() { _, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM server_process`) }
	clear()
	t.Cleanup(clear)
	owner := op.Users[api.RoleOwner].Token
	v := buildinfo.Version()
	beat := func(instance string, started time.Time) {
		require.NoError(t, heartbeat.Beat(ctx, testutil.Current.App, heartbeat.Worker, instance, v, started))
	}
	seenAgo := func(instance string, ago time.Duration) {
		_, err := testutil.Current.Admin.Exec(ctx, `UPDATE server_process SET seen_at = now() - $2::interval WHERE instance = $1`, instance, ago.String())
		require.NoError(t, err)
	}
	// A row of before instances goes once an instance reports.
	_, err := testutil.Current.Admin.Exec(ctx, `SELECT server_process_seen('worker', $1, now())`, v)
	require.NoError(t, err)
	beat("host-a/10", time.Now().Add(-3*time.Hour))
	beat("host-b/20", time.Now().Add(-2*time.Hour))
	beat("host-a/11", time.Now().Add(-time.Hour))
	seenAgo("host-a/10", time.Hour+5*time.Minute) // restarted as host-a/11 five minutes later
	seenAgo("host-b/20", 30*time.Minute)          // a replica that stopped while the others ran

	var st api.SystemStatus
	a.request(http.MethodGet, "/v1/settings/system", owner, nil).JSON(&st)
	states := map[string]api.ServerProcessState{}
	for _, p := range st.Server.MustGet().Processes {
		if p.Name == api.ServerProcessNameWorker {
			states[p.Instance.MustGet()] = p.State
		}
	}
	assert.Equal(t, map[string]api.ServerProcessState{
		"host-a/10": api.ServerProcessStateReplaced, "host-b/20": api.ServerProcessStateStopped, "host-a/11": api.ServerProcessStateRunning,
	}, states)
	about := problemsAbout(st.Server.MustGet().Problems, "worker")
	require.Len(t, about, 1, "only the stopped replica: %v", about)
	assert.Contains(t, about[0], "The background worker (host-b/20) has not checked in since")

	forget := func(token, instance string) *response {
		return a.request(http.MethodPost, "/v1/settings/system/processes/forget", token, map[string]any{"name": "worker", "instance": instance})
	}
	assert.Equal(t, http.StatusForbidden, forget(other.Users[api.RoleOwner].Token, "host-b/20").Status, "only the agency that runs the server")
	assert.Equal(t, http.StatusNotFound, forget(owner, "host-z/1").Status)
	res := forget(owner, "host-b/20")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	st = api.SystemStatus{}
	res.JSON(&st)
	assert.Empty(t, problemsAbout(st.Server.MustGet().Problems, "worker"), "a removed worker no longer alerts")
	assert.Len(t, st.Server.MustGet().Processes, 3, "host-a/10, host-a/11 and the AI worker")
	var audited int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM audit_log WHERE tenant_id = $1
		AND action = 'settings.server_process_forgotten' AND changes->>'instance' = 'host-b/20'`, op.ID).Scan(&audited))
	assert.Equal(t, 1, audited)
}

// problemsAbout keeps the problems that mention word (other tests' failed
// jobs show too: the alert checks are the server's).
func problemsAbout(problems []string, word string) []string {
	var out []string
	for _, p := range problems {
		if strings.Contains(p, " "+word+" ") {
			out = append(out, p)
		}
	}
	return out
}

// The server checks say when the server's own email cannot reach anyone (not
// set up, or a test inbox), and what that stops; set up, they say nothing.
func TestServerChecksSayWhenTheServersEmailCannotSend(t *testing.T) {
	op := testutil.Current.NewTenant(t, api.RoleOwner)
	problems := func(overrides map[string]string) []string {
		t.Helper()
		overrides["HP_BACKUP_TENANT"] = op.ID
		a := newTestApp(t, overrides)
		var st api.SystemStatus
		res := a.request(http.MethodGet, "/v1/settings/system", op.Users[api.RoleOwner].Token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&st)
		var out []string
		for _, p := range st.Server.MustGet().Problems {
			if strings.Contains(p, "HP_SMTP_*") {
				out = append(out, p)
			}
		}
		return out
	}
	none := problems(map[string]string{})
	require.Len(t, none, 1)
	assert.Contains(t, none[0], "is not set up")
	assert.Contains(t, none[0], "invitations only arrive when the person inviting has connected their mailbox")
	test := problems(map[string]string{"HP_SMTP_HOST": "mailpit:1025", "HP_SMTP_FROM": "no-reply@agency.test", "HP_SMTP_TLS": "none"})
	require.Len(t, test, 1)
	assert.Contains(t, test[0], "is a test inbox")
	for _, p := range []string{none[0], test[0]} { // these go from the server's mail only, never a mailbox
		for _, stopped := range []string{"password resets", "links to connect Microsoft sign-in", `"Microsoft sign-in connected" warnings`, "morning emails"} {
			assert.Contains(t, p, stopped)
		}
		assert.Contains(t, p, "an owner's or admin's invitation only from an Outlook mailbox")
	}
	assert.Empty(t, problems(liveServerMail()), "set up: nothing to say")
}
