package app_test

import (
	"context"
	"net/http"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// An interview added while the candidate is being taken off the job is
// never deleted with the application: the removal waits for it, and then
// refuses.
func TestTakingACandidateOffAJobWhileAnInterviewIsAdded(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter]
	company := a.createCompany(recruiter.Token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter.Token, map[string]any{"title": "Auditor", "companyId": company.Id})
	cand := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Aina", "lastName": "Rahman"})
	app := a.addToJob(recruiter.Token, job.Id, cand.Id)

	starts := time.Now().Add(72 * time.Hour).UTC().Truncate(time.Minute)
	res := meanwhile(t, `INSERT INTO interview (tenant_id, application_id, title, starts_at, duration_minutes, ends_at, mode, interviewer_ids, created_by)
		VALUES ($1, $2, 'First interview', $3, 30, $3::timestamptz + interval '30 minutes', 'phone', ARRAY[$4], $4)`,
		[]any{tenant.ID, app.Id, starts, recruiter.ID},
		func() *response {
			return a.request(http.MethodDelete, "/v1/applications/"+app.Id+"?version="+strconv.Itoa(app.Version), recruiter.Token, nil)
		}, nil)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeAPPLICATIONNOTREMOVABLE, res.Error().Error.Code)
	var interviews int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `SELECT count(*) FROM interview WHERE application_id = $1`, app.Id).Scan(&interviews))
	assert.Equal(t, 1, interviews, "the interview is kept")
}

// Taking a candidate off a job leaves nothing pointing at the application
// that went: emails and used booking links stay with the candidate (seen by
// whoever sees the candidate), tasks lose the link, runs to come are
// skipped and fit scores go. A booking link still to be used keeps it.
func TestTakingACandidateOffAJobLeavesNoDanglingReferences(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter]
	ctx := context.Background()
	company := a.createCompany(recruiter.Token, map[string]any{"name": "Contoh Berhad"})
	job := a.createJob(recruiter.Token, map[string]any{"title": "Auditor", "companyId": company.Id})
	cand := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Aina", "lastName": "Rahman", "email": "aina." + tenant.ID + "@mail.test"})
	app := a.addToJob(recruiter.Token, job.Id, cand.Id)
	remove := func() *response {
		var board api.ApplicationList
		a.request(http.MethodGet, "/v1/jobs/"+job.Id+"/applications", recruiter.Token, nil).JSON(&board)
		require.Len(t, board.Items, 1)
		return a.request(http.MethodDelete, "/v1/applications/"+app.Id+"?version="+strconv.Itoa(board.Items[0].Version), recruiter.Token, nil)
	}

	// A booking link still to be used: kept on the job.
	hours := []map[string]any{}
	for d := 1; d <= 7; d++ {
		hours = append(hours, map[string]any{"day": d, "start": "08:00", "end": "18:00"})
	}
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/scheduling/me", recruiter.Token, map[string]any{
		"timeZone": "Asia/Kuala_Lumpur", "hours": hours, "bufferMinutes": 0, "minNoticeHours": 2, "maxDaysAhead": 3,
	}).Status)
	link := a.bookingLink(recruiter.Token, map[string]any{"candidateId": cand.Id, "applicationId": app.Id, "title": "Phone call", "durationMinutes": 15})
	res := remove()
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeAPPLICATIONNOTREMOVABLE, res.Error().Error.Code)
	require.Equal(t, http.StatusOK, a.request(http.MethodPost, "/v1/booking-links/"+link.Id+"/cancel", recruiter.Token, nil).Status)

	exec := func(sql string, args ...any) {
		t.Helper()
		_, err := testutil.Current.Admin.Exec(ctx, sql, args...)
		require.NoError(t, err)
	}
	exec(`INSERT INTO email (tenant_id, candidate_id, application_id, to_addresses, subject, body, sent_by, sender_name, reply_to)
		VALUES ($1, $2, $3, ARRAY['aina@mail.test'], 'Your application', 'Hello', $4, 'Recruiter', 'r@mail.test')`, tenant.ID, cand.Id, app.Id, recruiter.ID)
	exec(`INSERT INTO recruiter_task (tenant_id, user_id, title, due_on, application_id) VALUES ($1, $2, 'Call Aina', current_date, $3)`, tenant.ID, recruiter.ID, app.Id)
	exec(`INSERT INTO job_match (tenant_id, application_id, job_id, created_by) VALUES ($1, $2, $3, $4)`, tenant.ID, app.Id, job.Id, recruiter.ID)
	var automation string
	require.NoError(t, testutil.Current.Admin.QueryRow(ctx, `INSERT INTO automation (tenant_id, name, trigger, actions, created_by)
		VALUES ($1, 'Follow up', 'application_received', '[{"kind":"task"}]', $2) RETURNING id`, tenant.ID, recruiter.ID).Scan(&automation))
	exec(`INSERT INTO automation_run (tenant_id, automation_id, subject_type, subject_id, application_id, due_at)
		VALUES ($1, $2, 'application', $3, $3, now() + interval '1 day')`, tenant.ID, automation, app.Id)

	res = remove()
	require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
	one := func(sql string, dest any) {
		t.Helper()
		require.NoError(t, testutil.Current.Admin.QueryRow(ctx, sql, tenant.ID).Scan(dest))
	}
	var n int
	one(`SELECT count(*) FROM email WHERE tenant_id = $1 AND application_id IS NULL AND candidate_id IS NOT NULL`, &n)
	assert.Equal(t, 1, n, "the email stays with the candidate")
	one(`SELECT count(*) FROM booking_link WHERE tenant_id = $1 AND application_id IS NULL`, &n)
	assert.Equal(t, 1, n, "the cancelled booking link stays with the candidate")
	one(`SELECT count(*) FROM recruiter_task WHERE tenant_id = $1 AND application_id IS NULL`, &n)
	assert.Equal(t, 1, n, "the task stays, without the link")
	one(`SELECT count(*) FROM job_match WHERE tenant_id = $1`, &n)
	assert.Equal(t, 0, n, "the fit score goes")
	var status string
	one(`SELECT status FROM automation_run WHERE tenant_id = $1`, &status)
	assert.Equal(t, "skipped", status, "the run to come is skipped")

	// The email is still on the candidate's page.
	assert.Len(t, a.emails(recruiter.Token, cand.Id), 1)
}
