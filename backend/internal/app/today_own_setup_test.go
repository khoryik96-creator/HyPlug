package app_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/app"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// todayTeam is a company of an owner and two recruiters, Aina and Ben, each
// with work of their own, to see whose work each person's Today holds:
//
//   - the owner's job (Head of Finance at Owner Holdings, hiring contact Kim
//     Goh): Olivia applied from the careers page, Oscar has sat at Screening
//     8 days, Omar at Submitted 9 days, Opal's offer (the owner's) lapses
//     tomorrow, the client approved Otto on the owner's link and has left Ola's
//     unanswered 4 days; Ben's offer to his candidate Pia lapses in 2 days;
//   - Aina's job (Accountant at Aina Trading): Ali has sat at Screening 8
//     days, Ahmad's offer waits for an approval Aina asked for, and the owner
//     arranged Amir's interview today with Aina on the panel;
//   - the owner's note on Olivia tags themselves, with a reminder today; the
//     owner's note on Ali tags Aina;
//   - the owner switched on "Application received" to wait for an OK: one
//     email per application on each job;
//   - the owner's lead (Kayu Jati) and the lead Aina saved and Ben contacted
//     (Sinar Kapital) are both to follow up today.
//
// scope is the Recruiter role's candidates: all (the default) or own.
type todayTeam struct {
	tenant            testutil.Tenant
	owner, aina, ben  testutil.User
	ownerJob, ainaJob api.JobOrder
	apps              map[string]api.Application
}

func (s todayTeam) app(name string) string { return s.apps[name].Id }

// addTeammate adds a user of a role to a tenant, with a token.
func addTeammate(t *testing.T, tenant testutil.Tenant, name string, role api.Role) testutil.User {
	t.Helper()
	email := strings.ToLower(strings.Fields(name)[0]) + "." + strings.ToLower(tenant.ID) + "@test.local"
	id, err := app.CreateUser(context.Background(), testutil.Current.Admin, tenant.ID, email, name, role)
	require.NoError(t, err)
	token, err := testutil.Verifier().Mint(tenant.ID, id, time.Hour)
	require.NoError(t, err)
	return testutil.User{ID: id, Role: role, Token: token}
}

func newTodayTeam(t *testing.T, a *testApp, scope string) todayTeam {
	t.Helper()
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	s := todayTeam{tenant: tenant, owner: tenant.Users[api.RoleOwner], aina: tenant.Users[api.RoleRecruiter], apps: map[string]api.Application{}}
	s.ben = addTeammate(t, tenant, "Ben Lim", api.RoleRecruiter)
	owner, aina, ben := s.owner.Token, s.aina.Token, s.ben.Token
	if scope == "own" {
		a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter),
			"candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	}
	a.switchOn(owner, preset(t, a.automations(owner), "application_received"), api.AutomationSendModeApprove)

	add := func(token, jobID string, names ...string) {
		for _, name := range names {
			first, last, _ := strings.Cut(name, " ")
			c := a.createCandidate(token, map[string]any{"firstName": first, "lastName": last})
			s.apps[first] = a.addToJob(token, jobID, c.Id)
		}
	}
	holdings := a.createCompany(owner, map[string]any{"name": "Owner Holdings"})
	kim := a.createContact(owner, map[string]any{"companyId": holdings.Id, "firstName": "Kim", "lastName": "Goh",
		"email": "kim." + strings.ToLower(tenant.ID) + "@holdings.test"})
	s.ownerJob = a.createJob(owner, map[string]any{"companyId": holdings.Id, "contactId": kim.Id, "title": "Head of Finance"})
	add(owner, s.ownerJob.Id, "Olivia Tan", "Oscar Lee", "Omar Aziz", "Opal Wong", "Otto Lim", "Ola Ng")
	add(ben, s.ownerJob.Id, "Pia Kaur") // Ben's candidate, on the owner's job
	trading := a.createCompany(aina, map[string]any{"name": "Aina Trading"})
	s.ainaJob = a.createJob(aina, map[string]any{"companyId": trading.Id, "title": "Accountant"})
	add(aina, s.ainaJob.Id, "Ali Hassan", "Ahmad Faiz", "Amir Daud")
	runCoreJobsUntilIdle(t, a, tenant.ID) // the "Application received" emails wait for an OK

	moveTo := func(token, name, stage string) {
		res := a.move(token, s.apps[name], map[string]any{"stage": stage})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		var moved api.Application
		res.JSON(&moved)
		s.apps[name] = moved
	}
	// Who sits: Oscar at Screening 8 days, Omar at Submitted 9, Ali at Screening 8.
	moveTo(owner, "Oscar", "screening")
	moveTo(owner, "Omar", "submitted")
	moveTo(aina, "Ali", "screening")
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '8 days' WHERE id = ANY($1)`, []string{s.app("Oscar"), s.app("Ali")})
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '9 days' WHERE id = $1`, s.app("Omar"))
	// Olivia applied herself, 2 hours ago.
	todaySQL(t, `UPDATE application SET channel = 'careers_page', created_at = now() - interval '2 hours' WHERE id = $1`, s.app("Olivia"))

	// Offers: the owner's to Opal lapses tomorrow, Ben's to Pia in 2 days
	// (both sent); Aina asks for approval of Ahmad's.
	sent := func(token, name string, days int) {
		o := a.offer(http.MethodPost, "/v1/applications/"+s.app(name)+"/offers", token, map[string]any{}, http.StatusCreated)
		todaySQL(t, `UPDATE offer SET status = 'sent', decided_at = now() - interval '6 days', sent_at = now() - interval '5 days',
			expires_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date + $2::int WHERE id = $1`, o.Id, days)
	}
	sent(owner, "Opal", 1)
	sent(ben, "Pia", 2)
	ahmad := a.offer(http.MethodPost, "/v1/applications/"+s.app("Ahmad")+"/offers", aina, map[string]any{}, http.StatusCreated)
	ahmad = a.offer(http.MethodPatch, "/v1/offers/"+ahmad.Id, aina, map[string]any{"version": ahmad.Version,
		"salary": map[string]any{"amount": "6400.00", "currency": "MYR", "period": "month"}, "startDate": "2027-02-01"}, http.StatusOK)
	a.offer(http.MethodPost, "/v1/offers/"+ahmad.Id+"/steps", aina, map[string]any{"version": ahmad.Version, "step": "request_approval"}, http.StatusOK)

	// The owner's links: the client approves Otto; Ola's was opened 4 days ago.
	for _, name := range []string{"Otto", "Ola"} {
		moveTo(owner, name, "submitted")
		made, _ := a.formatCv(owner, s.apps[name].CandidateId, map[string]any{}, http.StatusCreated)
		created, token := a.makeShortlist(owner, s.ownerJob.Id, map[string]any{"candidates": []any{
			map[string]any{"applicationId": s.app(name), "documentId": made.DocumentId}}}, http.StatusCreated)
		if name == "Otto" {
			require.Equal(t, http.StatusOK, a.clientAnswer(token, created.Shortlist.Candidates[0].Id, map[string]any{"decision": "approved"}).Status)
			continue
		}
		todaySQL(t, `UPDATE client_shortlist SET opened_at = now() - interval '4 days', last_opened_at = now() - interval '4 days' WHERE id = $1`,
			created.Shortlist.Id)
	}

	// The owner arranges Amir's interview, today, with Aina on the panel.
	iv := a.interview(http.MethodPost, "/v1/applications/"+s.app("Amir")+"/interviews", owner, map[string]any{
		"title": "1st interview", "startsAt": time.Now().Add(26 * time.Hour), "durationMinutes": 60, "mode": "video", "interviewerIds": []string{s.aina.ID},
	}, http.StatusCreated)
	todaySQL(t, `UPDATE interview SET starts_at = w.t, ends_at = w.t + interval '60 minutes' FROM (SELECT greatest(
		date_trunc('day', now() AT TIME ZONE 'Asia/Kuala_Lumpur') AT TIME ZONE 'Asia/Kuala_Lumpur' + interval '1 minute', now() - interval '30 minutes') AS t) w
		WHERE id = $1`, iv.Id)

	// The owner's notes: one reminding themselves (tagged, and a reminder
	// today), one tagging Aina.
	for _, n := range []struct{ on, body, who string }{
		{s.apps["Olivia"].CandidateId, "Chase her references.", s.owner.ID},
		{s.apps["Ali"].CandidateId, "Can you ask his notice period?", s.aina.ID},
	} {
		body := map[string]any{"subjectType": "candidate", "subjectId": n.on, "body": n.body, "mentions": []string{n.who}}
		if n.who == s.owner.ID {
			body["reminders"] = []string{klDay(t, 0)}
		}
		res := a.noteWith(owner, body)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}

	// Leads to follow up today: the owner's own, and one Aina saved that Ben contacted.
	for _, l := range []struct{ saver, contacter, company string }{{owner, owner, "Kayu Jati"}, {aina, ben, "Sinar Kapital"}} {
		lead := a.saveLead(l.saver, map[string]any{"companyName": l.company, "title": "Controller"})
		a.patchLead(l.contacter, lead.Id, map[string]any{"status": "contacted"})
		todaySQL(t, `UPDATE job_lead SET follow_up_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date WHERE id = $1`, lead.Id)
	}
	return s
}

// todayTitles is each row's kind and title (an email's row: and its job), by kind.
func todayTitles(l api.TodayList) map[api.TodayKind][]string {
	out := map[api.TodayKind][]string{}
	for _, it := range l.Items {
		var b strings.Builder
		for _, p := range it.Title {
			b.WriteString(p.Text)
		}
		if it.Kind == api.TodayKindAutomationApproval {
			b.WriteString(" (" + it.Why + ")")
		}
		out[it.Kind] = append(out[it.Kind], b.String())
	}
	return out
}
