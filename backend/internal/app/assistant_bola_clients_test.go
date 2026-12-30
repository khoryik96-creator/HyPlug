package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Bola's client history (1.216.0): asked in HyPlug, Bola reads every job of
// any status by client (fill rate, placements, days to fill) and, for a
// client the question names, each job with how far its candidates got.
// Counts only: no candidate reaches the AI from it, nor a salary in a title.
func TestBolaReadsWhatTheAgencyDidForEachClient(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	ctx := context.Background()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	aiConn, err := pgx.Connect(ctx, testutil.Current.AIURL)
	require.NoError(t, err)
	defer func() { _ = aiConn.Close(ctx) }()

	northwind := a.createCompany(token, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	bluewater := a.createCompany(token, map[string]any{"name": "Bluewater Logistics"})
	status := func(job api.JobOrder, s string) {
		res := a.request(http.MethodPatch, "/v1/jobs/"+job.Id, token, map[string]any{"version": job.Version, "status": s})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	candidate := func(first string) string {
		return a.createCandidate(token, map[string]any{"firstName": first, "lastName": "Rahman"}).Id
	}
	// Northwind: a filled job (one placed, one interviewed), a closed one, and an open one.
	filled := a.createJob(token, map[string]any{"companyId": northwind.Id, "title": "Finance Manager RM12,000", "openings": 2})
	placed := a.addToJob(token, filled.Id, candidate("Arif"))
	res := a.move(token, placed, map[string]any{"stage": "submitted"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&placed)
	require.Equal(t, http.StatusOK, a.move(token, placed, map[string]any{"stage": "placed"}).Status)
	interviewed := a.addToJob(token, filled.Id, candidate("Farah"))
	require.Equal(t, http.StatusOK, a.move(token, interviewed, map[string]any{"stage": "interview"}).Status)
	status(filled, "filled")
	status(a.createJob(token, map[string]any{"companyId": northwind.Id, "title": "Warehouse Supervisor"}), "closed")
	archived := a.createJob(token, map[string]any{"companyId": northwind.Id, "title": "Account Executive"})
	// The filled job opened 30 days before its placement; the newest one
	// added came from an archive (JobAdder) and opened 60 days ago, so it is
	// the oldest (by when it opened, not when it was added).
	for id, days := range map[string]int{filled.Id: 30, archived.Id: 60} {
		_, err = testutil.Current.Admin.Exec(ctx, `UPDATE job_order SET created_at = created_at - make_interval(days => $3) WHERE tenant_id = $1 AND id = $2`, tenant.ID, id, days)
		require.NoError(t, err)
	}
	// Bluewater: one open job.
	a.createJob(token, map[string]any{"companyId": bluewater.Id, "title": "Driver"})

	ask := func(token, question string) (string, []string) {
		t.Helper()
		res := a.ask(token, map[string]any{"subjectType": "chat", "subjectId": "me", "kind": "question", "question": question})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
		var answer api.AssistantAnswer
		res.JSON(&answer)
		asked := aiAnswers(t, a, aiConn, answer.Id, api.AssistantAnsweredJob{Answer: nullable.NewNullableWithValue("Done."), Model: nullable.NewNullableWithValue("m"), InputTokens: 10, OutputTokens: 5})
		var all strings.Builder
		withIt := withTheQuestion(asked)
		titles := make([]string, len(withIt))
		for i, s := range withIt {
			titles[i] = s.Title
			all.WriteString(s.Text + "\n")
		}
		return all.String(), titles
	}

	seen, titles := ask(token, "What is our fill rate with Northwind?")
	assert.Contains(t, titles, "The agency's clients: jobs, fill rate and time to fill")
	assert.Contains(t, titles, "Jobs for Northwind Trading Sdn Bhd, newest first", "the client the question names, by its first word")
	assert.NotContains(t, titles, "Jobs for Bluewater Logistics, newest first")
	assert.Contains(t, seen, "- Northwind Trading Sdn Bhd: 3 jobs (1 open, 1 filled, 1 closed (cancelled or lost)); fill rate 50% (1 of 2 jobs that ended were filled); 1 placed; median 30 days to fill")
	assert.Contains(t, seen, "- Bluewater Logistics: 1 jobs (1 open); no job has ended yet; 0 placed")
	assert.Contains(t, seen, "Candidates on all of them: 2 added, 2 CVs sent, 2 interviewed, 1 offered, 1 placed",
		"as reports count it: a candidate placed passed the interview and offer, one interviewed had their CV sent")
	assert.Contains(t, seen, "- Finance Manager [amount removed] (2 openings): filled; opened")
	assert.Contains(t, seen, "2 added, 2 CVs sent, 2 interviewed, 1 offered, 1 placed; first placement after 30 days")
	assert.Contains(t, seen, "- Warehouse Supervisor: closed (cancelled or lost); opened")
	assert.Contains(t, seen, "- Account Executive: open; opened")
	warehouse, finance, account := strings.Index(seen, "- Warehouse Supervisor:"), strings.Index(seen, "- Finance Manager"), strings.Index(seen, "- Account Executive:")
	assert.True(t, warehouse < finance && finance < account, "newest first by when each opened, the archived job last:\n%s", seen)
	for _, gone := range []string{"Arif", "Farah", "Rahman", "12,000"} {
		assert.NotContains(t, seen, gone, "no candidates or amounts reach the AI from the client history")
	}

	seen, titles = ask(token, "How are Bluewater Logistics doing?")
	assert.Contains(t, titles, "Jobs for Bluewater Logistics, newest first", "named in full")
	assert.Contains(t, seen, "- Northwind Trading Sdn Bhd: 3 jobs (1 open, 1 filled, 1 closed (cancelled or lost)); fill rate 50% (1 of 2 jobs that ended were filled); 1 placed; median 30 days to fill",
		"a client not named keeps its placements and days to fill (read from the placements only)")
	assert.NotContains(t, seen, "2 CVs sent", "Northwind's full candidate counts only when it is named")

	// Without pipeline:read, the jobs only: no candidate counts.
	perms := without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionPipelineRead)
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	seen, _ = ask(token, "Jobs for Northwind?")
	assert.Contains(t, seen, "- Northwind Trading Sdn Bhd: 3 jobs (1 open, 1 filled, 1 closed (cancelled or lost)); fill rate 50%")
	assert.NotContains(t, seen, "CVs sent")
	assert.NotContains(t, seen, "placed;")

	// Seeing only their own candidates: the counts are said to be theirs, not the agency's.
	a.setRole(owner, "recruiter", map[string]any{"version": 1, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	seen, _ = ask(token, "Jobs for Northwind?")
	assert.Contains(t, seen, "count only the candidates the recruiter may see (their own or their team's)")
}
