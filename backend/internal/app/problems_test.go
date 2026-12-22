package app_test

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/alerts"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/buildinfo"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/mail"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) problems(token string) api.ProblemList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/problems", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.ProblemList
	res.JSON(&out)
	return out
}

func (a *testApp) reportProblem(token string, body map[string]any) bool {
	a.t.Helper()
	res := a.request(http.MethodPost, "/v1/problems", token, body)
	require.Equal(a.t, http.StatusAccepted, res.Status, "%s", res.Body)
	var out api.ProblemReported
	res.JSON(&out)
	return out.Recorded
}

func auditCount(t *testing.T, tenantID, action string) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND action = $2`, tenantID, action).Scan(&n))
	return n
}

// A server error (500) reaches Settings › System › Problems by itself: one
// problem for the route however many times and people hit it, its message
// without the records' IDs, with the latest request's ID to find in the logs.
func TestAServerErrorIsRecordedAndGrouped(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin, api.RoleOwner)
	recruiter, admin, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleAdmin].Token, tenant.Users[api.RoleOwner].Token
	t.Cleanup(func() {
		_, _ = testutil.Current.Admin.Exec(context.Background(), `DELETE FROM job WHERE queue = 'ai' AND tenant_id = $1`, tenant.ID)
	})
	c := a.createCandidate(recruiter, map[string]any{"firstName": "Farid", "lastName": "Hassan"})
	res := a.upload("/v1/candidates/"+c.Id+"/documents", recruiter, "original", "cv.pdf", minimalPDF)
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var doc api.Document
	res.JSON(&doc)
	assert.Empty(t, a.problems(owner).Items, "nothing went wrong yet")

	// The file is there but cannot be opened (a link to itself): a server error.
	stored := storedFile(t, doc.Id)
	require.NoError(t, os.Remove(stored))
	require.NoError(t, os.Symlink(stored, stored))
	t.Cleanup(func() { _ = os.Remove(stored) })
	var lastRequest string
	for _, token := range []string{recruiter, recruiter, admin} {
		res := a.request(http.MethodGet, "/v1/documents/"+doc.Id+"/file", token, nil)
		require.Equal(t, http.StatusInternalServerError, res.Status)
		lastRequest = res.Header.Get("X-Request-Id")
	}

	list := a.problems(owner)
	require.Len(t, list.Items, 1, "one problem, however many times")
	p := list.Items[0]
	assert.Equal(t, api.ProblemKind("server_error"), p.Kind)
	assert.Equal(t, "GET /v1/documents/{documentId}/file", p.Route)
	assert.Equal(t, 3, p.Times)
	assert.Equal(t, 2, p.People)
	assert.Equal(t, buildinfo.Version(), p.Version)
	assert.True(t, p.IsNew)
	assert.Contains(t, p.Message, "too many levels of symbolic links")
	assert.NotContains(t, p.Message, doc.Id, "no record's ID")
	assert.NotContains(t, p.Message, tenant.ID)
	require.NotNil(t, p.Where)
	assert.Equal(t, "Request "+lastRequest, *p.Where)
	assert.Equal(t, buildinfo.Version(), list.Version)
	assert.Equal(t, 1, list.NewProblems)
	assert.Equal(t, 2, list.NewPeople)
	assert.Equal(t, 1, auditCount(t, tenant.ID, "problem.recorded"), "the new problem is audited, not each time it is seen")

	other := testutil.Current.NewTenant(t, api.RoleOwner)
	assert.Empty(t, a.problems(other.Users[api.RoleOwner].Token).Items, "companies never see each other's problems")
}

// What people hit in the app is cleaned before it is kept: no email, phone,
// amount of money, salary, query string or record ID.
func TestReportedProblemsAreCleanedBeforeTheyAreKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token

	assert.True(t, a.reportProblem(recruiter, map[string]any{
		"kind":    "page_crash",
		"message": "Cannot show nurul.huda@mail.example.my (+60 12-345 6789): offer RM 8,500, expected salary 9k",
		"route":   "#/candidates/cand_01hzx3k4m5n6p7q8r9s0t1v2w3?hl=SAP&q=nurul",
		"version": "1.185.0",
		"where":   "TypeError at CandidateBanner (https://hyplug.example/assets/CandidateDetail-1a2b3c.js?v=2&token=abc:12:345)",
	}))
	assert.True(t, a.reportProblem(recruiter, map[string]any{
		"kind": "companion", "route": "#/contacts/cont_01hzx3k4m5n6p7q8r9s0t1v2w3", "version": "1.185.0",
		"message":   "Mei Tan's profile said this",
		"companion": map[string]any{"action": "readProfile", "version": "1.20.1", "failure": "not_read"},
	}))

	list := a.problems(owner)
	require.Len(t, list.Items, 2)
	got := map[api.ProblemKind]api.Problem{}
	for _, p := range list.Items {
		got[p.Kind] = p
	}
	crash := got["page_crash"]
	for _, gone := range []string{"nurul", "huda", "mail.example", "345 6789", "12-345", "8,500", "9k", "SAP", "cand_01h", "token", "v=2"} {
		assert.NotContains(t, crash.Message+crash.Route+*crash.Where, gone)
	}
	assert.Equal(t, "Cannot show [email removed] ([phone removed]): offer [amount removed], expected [salary removed]", crash.Message)
	assert.Equal(t, "#/candidates/:id", crash.Route)
	assert.Equal(t, "TypeError at CandidateBanner (https://hyplug.example/assets/CandidateDetail-1a2b3c.js)", *crash.Where)
	// A companion read keeps its action and version, never what the page said.
	assert.Equal(t, "LinkedIn companion 1.20.1: readProfile could not read the page", got["companion"].Message)
	assert.Equal(t, "#/contacts/:id", got["companion"].Route)

	// A NUL (which the database cannot keep) is dropped, not a server error.
	assert.True(t, a.reportProblem(recruiter, map[string]any{"kind": "page_error", "message": "Broken\x00 value", "route": "#/jobs\x00",
		"version": "1.185.0", "where": "at x (\x00posa\x00)"}))
	for _, p := range a.problems(owner).Items {
		if p.Kind == "page_error" {
			assert.Equal(t, "Broken value", p.Message)
			assert.Equal(t, "#/jobs", p.Route)
			assert.Equal(t, "at x (posa)", *p.Where)
		}
	}

	res := a.request(http.MethodPost, "/v1/problems", recruiter, map[string]any{"kind": "server_error", "route": "#/", "version": "1.185.0"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "only the server says it failed")
	res = a.request(http.MethodPost, "/v1/problems", "", map[string]any{"kind": "page_error", "route": "#/", "version": "1.185.0"})
	assert.Equal(t, http.StatusUnauthorized, res.Status)
}

// A crash loop cannot flood the database: at most 10 a minute are counted
// from one person, and one person adds at most 25 new problems a day.
func TestProblemReportsAreLimitedPerPerson(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer, api.RoleOwner)
	recruiter, sourcer, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleSourcer].Token, tenant.Users[api.RoleOwner].Token
	crash := map[string]any{"kind": "page_error", "message": "Maximum update depth exceeded", "route": "#/jobs", "version": "1.185.0"}
	for i := range 10 {
		require.True(t, a.reportProblem(recruiter, crash), "report %d", i+1)
	}
	assert.False(t, a.reportProblem(recruiter, crash), "the 11th in a minute is not kept")
	assert.True(t, a.reportProblem(sourcer, crash), "another person's is")
	list := a.problems(owner)
	require.Len(t, list.Items, 1)
	assert.Equal(t, 11, list.Items[0].Times)
	assert.Equal(t, 2, list.Items[0].People)

	// The sourcer added 25 new problems today: a new one is not kept, but
	// one already kept is still counted.
	_, err := testutil.Current.Admin.Exec(context.Background(), `INSERT INTO problem (tenant_id, fingerprint, signature, kind, message, route, version, created_by)
		SELECT $1, md5(g::text) || md5(g::text), md5(g::text) || md5(g::text), 'page_error', 'filler', '#/', '1.185.0', $2
		  FROM generate_series(1, 25) g`, tenant.ID, tenant.Users[api.RoleSourcer].ID)
	require.NoError(t, err)
	assert.False(t, a.reportProblem(sourcer, map[string]any{"kind": "page_error", "message": "Another one", "route": "#/jobs", "version": "1.185.0"}))
	assert.True(t, a.reportProblem(sourcer, crash))
	assert.True(t, a.reportProblem(owner, map[string]any{"kind": "page_error", "message": "Another one", "route": "#/jobs", "version": "1.185.0"}),
		"someone else may still add it")
	for _, p := range a.problems(owner).Items {
		if p.Message == "Maximum update depth exceeded" {
			assert.Equal(t, 12, p.Times)
		}
	}
}

// Only owners and admins see the problems (problems:read); everyone signed
// in reports theirs.
func TestOnlyOwnersAndAdminsSeeProblems(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer, api.RoleHiringManager, api.RoleViewer)
	for role, user := range tenant.Users {
		status := a.request(http.MethodGet, "/v1/problems", user.Token, nil).Status
		if role == api.RoleOwner || role == api.RoleAdmin {
			assert.Equal(t, http.StatusOK, status, role)
		} else {
			assert.Equal(t, http.StatusForbidden, status, role)
		}
		assert.True(t, a.reportProblem(user.Token, map[string]any{"kind": "page_error", "message": "x", "route": "#/", "version": "1.185.0"}), role)
	}
}

// New since the version the server runs: first seen on it, and never on an
// earlier version. A problem not seen for 30 days is deleted (audited).
func TestProblemsNewSinceThisVersionAndKeptThirtyDays(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	recruiter, owner := tenant.Users[api.RoleRecruiter].Token, tenant.Users[api.RoleOwner].Token
	now := buildinfo.Version()
	report := func(message, version string) {
		require.True(t, a.reportProblem(recruiter, map[string]any{"kind": "page_error", "message": message, "route": "#/jobs", "version": version}))
	}
	report("Seen before", "1.0.0")
	report("Seen before", now)
	report("Only on the old version", "1.0.0")
	report("Brand new", now)

	list := a.problems(owner)
	require.Len(t, list.Items, 4)
	assert.Equal(t, 1, list.NewProblems)
	assert.Equal(t, 1, list.NewPeople)
	assert.True(t, list.Items[0].IsNew, "the new ones come first")
	assert.Equal(t, "Brand new", list.Items[0].Message)
	for _, p := range list.Items[1:] {
		assert.False(t, p.IsNew, "%s on %s", p.Message, p.Version)
	}

	_, err := testutil.Current.Admin.Exec(ctx, `UPDATE problem SET last_seen = now() - interval '31 days' WHERE tenant_id = $1 AND message = 'Only on the old version'`, tenant.ID)
	require.NoError(t, err)
	n, err := a.modules.Problems.Prune(ctx)
	require.NoError(t, err)
	assert.GreaterOrEqual(t, n, 1)
	list = a.problems(owner)
	assert.Len(t, list.Items, 3)
	for _, p := range list.Items {
		assert.NotEqual(t, "Only on the old version", p.Message)
	}
	assert.Equal(t, 1, auditCount(t, tenant.ID, "problem.expired"))
	var people int
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `SELECT count(*) FROM problem_person WHERE tenant_id = $1`, tenant.ID).Scan(&people))
	assert.Equal(t, 3, people, "who hit it goes with it")
	assert.True(t, strings.HasPrefix(list.Items[0].Id, "prob_"))
}

type alertInbox struct{ got []mail.Message }

func (i *alertInbox) Send(_ context.Context, m mail.Message) error {
	i.got = append(i.got, m)
	return nil
}

// The alert email to whoever looks after the server says how many problems
// people hit since the version it runs, and how many people.
func TestTheAlertEmailSaysWhatIsNewSinceThisVersion(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	const version = "0.0.1-alerts" // no other test reports on it
	checks := alerts.Checks{DB: testutil.Current.App, Version: version}
	line := func() string {
		ps, err := checks.OtherProblems(context.Background())
		require.NoError(t, err)
		for _, p := range ps {
			if p.Key == "app-problems-"+version {
				return p.Text
			}
		}
		return ""
	}
	assert.Empty(t, line(), "nothing new: no line")

	for _, role := range []api.Role{api.RoleRecruiter, api.RoleAdmin} {
		for _, message := range []string{"Cannot read properties of null", "Maximum update depth exceeded"} {
			a.reportProblem(tenant.Users[role].Token, map[string]any{"kind": "page_error", "message": message, "route": "#/jobs", "version": version})
		}
	}
	want := "New since 0.0.1-alerts: 2 problems, 2 people (errors people hit in the app: Settings > System > Problems)."
	assert.Equal(t, want, line())

	box := &alertInbox{}
	w := &alerts.Watcher{Checks: checks, Mail: box, To: []string{"it@agency.test"}, Server: "https://app.agency.test",
		Log: slog.New(slog.NewTextHandler(io.Discard, nil))}
	require.NoError(t, w.Check(context.Background()))
	require.Len(t, box.got, 1)
	assert.Contains(t, box.got[0].Body, "- "+want)
}
