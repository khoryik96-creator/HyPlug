package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// todaySetup is a recruiter's job (Finance Manager at Maju Foods, hiring
// contact Mei Tan) with every kind of Today row: an offer lapsing tomorrow
// (Nurul), an offer waiting for approval (Wei, salary 9123), a client who
// approved Farid on a link, a client who opened a link 4 days ago and has
// not answered (Mira), an applicant from the careers page (Aisyah), an
// interview today (Priya, a hiring manager on the panel), an interview 3
// days ago with no feedback (Kumar, the same panel), Daniel at Submitted
// for 9 days, Siti at Screening for 8 days, a note by the owner tagging the
// recruiter, the recruiter's call-back task, automation emails waiting for
// an OK, and a lead follow-up due today.
type todaySetup struct {
	tenant                  testutil.Tenant
	rec, owner, mgr, viewer testutil.User
	job                     api.JobOrder
	contactID, contactEmail string
	apps                    map[string]api.Application
	noteID, taskID          string
	quietLinkID, leadID     string
}

func (s todaySetup) app(name string) string { return s.apps[name].Id }

func todaySQL(t *testing.T, sql string, args ...any) {
	t.Helper()
	_, err := testutil.Current.Admin.Exec(context.Background(), sql, args...)
	require.NoError(t, err)
}

func newTodaySetup(t *testing.T, a *testApp) todaySetup {
	t.Helper()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleHiringManager, api.RoleViewer)
	s := todaySetup{tenant: tenant, rec: tenant.Users[api.RoleRecruiter], owner: tenant.Users[api.RoleOwner],
		mgr: tenant.Users[api.RoleHiringManager], viewer: tenant.Users[api.RoleViewer], apps: map[string]api.Application{}}
	rec := s.rec.Token
	a.switchOn(s.owner.Token, preset(t, a.automations(s.owner.Token), "application_received"), api.AutomationSendModeApprove)

	company := a.createCompany(rec, map[string]any{"name": "Maju Foods Bhd"})
	s.contactEmail = "mei." + strings.ToLower(tenant.ID) + "@maju.test"
	s.contactID = a.createContact(rec, map[string]any{"companyId": company.Id, "firstName": "Mei", "lastName": "Tan", "email": s.contactEmail}).Id
	s.job = a.createJob(rec, map[string]any{"companyId": company.Id, "contactId": s.contactID, "title": "Finance Manager"})
	for _, name := range []string{"Nurul Huda", "Wei Jie", "Farid Hassan", "Mira Lee", "Aisyah Rahman", "Priya Nair", "Kumar Raj", "Daniel Ong", "Siti Aminah"} {
		first, last, _ := strings.Cut(name, " ")
		c := a.createCandidate(rec, map[string]any{"firstName": first, "lastName": last,
			"email": strings.ToLower(first) + "." + strings.ToLower(tenant.ID) + "@mail.test"})
		s.apps[first] = a.addToJob(rec, s.job.Id, c.Id)
	}
	runCoreJobsUntilIdle(t, a, tenant.ID) // the "Application received" emails wait for an OK
	moveTo := func(name, stage string) {
		res := a.move(rec, s.apps[name], map[string]any{"stage": stage})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var app api.Application
		res.JSON(&app)
		s.apps[name] = app
	}

	// Offers: Nurul's lapses tomorrow (agency time); Wei's waits for approval.
	nurul := a.offer(http.MethodPost, "/v1/applications/"+s.app("Nurul")+"/offers", rec, map[string]any{}, http.StatusCreated)
	todaySQL(t, `UPDATE offer SET status = 'sent', decided_at = now() - interval '6 days', sent_at = now() - interval '5 days',
		expires_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date + 1 WHERE id = $1`, nurul.Id)
	wei := a.offer(http.MethodPost, "/v1/applications/"+s.app("Wei")+"/offers", rec, map[string]any{}, http.StatusCreated)
	wei = a.offer(http.MethodPatch, "/v1/offers/"+wei.Id, rec, map[string]any{"version": wei.Version,
		"salary": map[string]any{"amount": "9123.00", "currency": "MYR", "period": "month"}, "startDate": "2027-01-04"}, http.StatusOK)
	a.offer(http.MethodPost, "/v1/offers/"+wei.Id+"/steps", rec, map[string]any{"version": wei.Version, "step": "request_approval"}, http.StatusOK)

	// Links: the client approves Farid; Mira's link was opened 4 days ago.
	for _, name := range []string{"Farid", "Mira", "Daniel"} {
		moveTo(name, "submitted")
	}
	link := func(name string) api.ClientShortlistCreated {
		made, _ := a.formatCv(rec, s.apps[name].CandidateId, map[string]any{}, http.StatusCreated)
		created, token := a.makeShortlist(rec, s.job.Id, map[string]any{"candidates": []any{
			map[string]any{"applicationId": s.app(name), "documentId": made.DocumentId}}}, http.StatusCreated)
		if name == "Farid" {
			require.Equal(t, http.StatusOK, a.clientAnswer(token, created.Shortlist.Candidates[0].Id,
				map[string]any{"decision": "approved", "comment": "Can he start in January?"}).Status)
		}
		return created
	}
	link("Farid")
	quiet := link("Mira")
	s.quietLinkID = quiet.Shortlist.Id
	todaySQL(t, `UPDATE client_shortlist SET emailed_to = $2, opened_at = now() - interval '4 days', last_opened_at = now() - interval '4 days'
		WHERE id = $1`, quiet.Shortlist.Id, s.contactEmail)

	// The careers page: Aisyah applied herself.
	todaySQL(t, `UPDATE application SET channel = 'careers_page', created_at = now() - interval '2 hours' WHERE id = $1`, s.app("Aisyah"))

	// Interviews: Priya's today, Kumar's 3 days ago (no feedback since).
	tomorrow := time.Now().Add(26 * time.Hour)
	for _, name := range []string{"Priya", "Kumar"} {
		iv := a.interview(http.MethodPost, "/v1/applications/"+s.app(name)+"/interviews", rec, map[string]any{
			"title": "1st interview", "startsAt": tomorrow, "durationMinutes": 60, "mode": "video", "interviewerIds": []string{s.mgr.ID},
		}, http.StatusCreated)
		// Priya's earlier today (just after midnight when the day has only
		// begun), still to happen as far as anyone recorded; Kumar's at noon
		// 3 days ago there, so it ended 3 days ago at any hour (an hour after
		// "now - 3 days" is the next day from 11 pm in Kuala Lumpur).
		today := `date_trunc('day', now() AT TIME ZONE 'Asia/Kuala_Lumpur')`
		when := `greatest(` + today + ` AT TIME ZONE 'Asia/Kuala_Lumpur' + interval '1 minute', now() - interval '30 minutes')`
		if name == "Kumar" {
			when = `(` + today + ` - interval '3 days' + interval '12 hours') AT TIME ZONE 'Asia/Kuala_Lumpur'`
		}
		todaySQL(t, `UPDATE interview SET starts_at = w.t, ends_at = w.t + interval '60 minutes' FROM (SELECT `+when+` AS t) w WHERE id = $1`, iv.Id)
	}

	// Who sits: Daniel at Submitted 9 days, Siti at Screening 8 days.
	moveTo("Siti", "screening")
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '9 days' WHERE id = $1`, s.app("Daniel"))
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '8 days' WHERE id = $1`, s.app("Siti"))

	// The owner tags the recruiter in a note (its words never reach the list).
	res := a.noteWith(s.owner.Token, map[string]any{"subjectType": "candidate", "subjectId": s.apps["Siti"].CandidateId,
		"body": "@Test recruiter can you ask her notice period? Wants 8513 a month, codeword marmalade.", "mentions": []string{s.rec.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var note api.Note
	res.JSON(&note)
	s.noteID = note.Id

	// The recruiter's task: call Nurul back, today.
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), `INSERT INTO recruiter_task (tenant_id, user_id, title, due_on, application_id)
		VALUES ($1, $2, 'Call Nurul back', (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date, $3) RETURNING id`,
		tenant.ID, s.rec.ID, s.app("Nurul")).Scan(&s.taskID))

	// A lead to follow up today.
	lead := a.saveLead(rec, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant"})
	a.patchLead(rec, lead.Id, map[string]any{"status": "contacted"})
	todaySQL(t, `UPDATE job_lead SET follow_up_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date WHERE id = $1`, lead.Id)
	s.leadID = lead.Id
	return s
}

func (a *testApp) today(token, query string) api.TodayList {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/today"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.TodayList
	res.JSON(&out)
	return out
}

func (a *testApp) markToday(token, key, mark string, later ...string) *response {
	a.t.Helper()
	body := map[string]any{"key": key, "mark": mark}
	if len(later) > 0 {
		body["later"] = later[0]
	}
	return a.request(http.MethodPost, "/v1/today/marks", token, body)
}

// todayRows is each row as "kind | title | why".
func todayRows(l api.TodayList) []string {
	out := make([]string, len(l.Items))
	for i, it := range l.Items {
		var b strings.Builder
		for _, p := range it.Title {
			b.WriteString(p.Text)
		}
		out[i] = string(it.Kind) + " | " + b.String() + " | " + it.Why
	}
	return out
}

func todayKinds(l api.TodayList) []api.TodayKind {
	out := make([]api.TodayKind, len(l.Items))
	for i, it := range l.Items {
		out[i] = it.Kind
	}
	return out
}

func todayItem(t *testing.T, l api.TodayList, kind api.TodayKind) api.TodayItem {
	t.Helper()
	for _, it := range l.Items {
		if it.Kind == kind {
			return it
		}
	}
	t.Fatalf("no %s row in %v", kind, todayRows(l))
	return api.TodayItem{}
}
