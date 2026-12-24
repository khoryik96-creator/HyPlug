package app_test

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// Each person's Today holds their own agenda and work only (1.196.4): what
// someone else made, owns or follows up is not on it, for an owner as for a
// recruiter, whichever candidates the Recruiter role sees. Approvals stay
// with who must give them.
func TestTodayHoldsOnlyEachPersonsOwnWork(t *testing.T) {
	t.Parallel()
	emails := func(n int, job string) string {
		return fmt.Sprintf(`%d emails from "Application received" wait for your OK (%s)`, n, job)
	}
	want := map[string]map[api.TodayKind][]string{
		"owner": {
			// Offers on their job: their own and the one Ben sent.
			api.TodayKindOfferEnds: {"Opal Wong's offer for Head of Finance · Owner Holdings ends tomorrow",
				"Pia Kaur's offer for Head of Finance · Owner Holdings ends in 2 days"},
			api.TodayKindClientAnswer: {"Owner Holdings approved Otto Lim for Head of Finance on the shortlist link"},
			api.TodayKindNewApplicant: {"Olivia Tan applied for Head of Finance · Owner Holdings"},
			api.TodayKindInterview:    {"Amir Daud · 1st interview for Accountant · Aina Trading"}, // they arranged it
			// The approval asked of them (they may approve offers; Aina may not).
			api.TodayKindOfferApproval: {"Offer to Ahmad Faiz for Accountant · Aina Trading waits for your approval"},
			api.TodayKindClientQuiet:   {"Kim Goh (Owner Holdings) opened the Head of Finance shortlist 4 days ago and hasn't answered"},
			api.TodayKindNoFeedback:    {"Omar Aziz has been at Submitted for 9 days · Head of Finance · Owner Holdings"},
			api.TodayKindMention:       {"You tagged yourself in a note on Olivia Tan"},
			api.TodayKindTask:          {"Reminder: Chase her references. · Olivia Tan"},
			// The emails on their job only: Aina approves those on hers.
			api.TodayKindAutomationApproval: {emails(7, "Head of Finance · Owner Holdings")},
			api.TodayKindLeadFollowUp:       {"Follow up Kayu Jati about Controller"},
		},
		"aina": {
			api.TodayKindInterview:          {"Amir Daud · 1st interview for Accountant · Aina Trading"}, // she interviews
			api.TodayKindMention:            {"Test owner tagged you in a note on Ali Hassan"},
			api.TodayKindAutomationApproval: {emails(3, "Accountant · Aina Trading")},
		},
		"ben": {
			api.TodayKindOfferEnds:    {"Pia Kaur's offer for Head of Finance · Owner Holdings ends in 2 days"}, // he sent it
			api.TodayKindLeadFollowUp: {"Follow up Sinar Kapital about Controller"},                             // he contacted it (Aina saved it)
		},
	}
	counts := map[string]api.TodayCounts{
		"owner": {All: 12, Candidates: 5, Clients: 4, Approvals: 2, Tasks: 1},
		"aina":  {All: 3, Candidates: 2, Approvals: 1},
		"ben":   {All: 2, Candidates: 1, Clients: 1},
	}
	for _, scope := range []string{"all", "own"} {
		t.Run("recruiters see "+scope+" candidates", func(t *testing.T) {
			t.Parallel()
			a := newTestApp(t)
			s := newTodayTeam(t, a, scope)
			people := map[string]testutil.User{"owner": s.owner, "aina": s.aina, "ben": s.ben}
			for who, u := range people {
				l := a.today(u.Token, "")
				got := todayTitles(l)
				for _, kind := range allTodayKinds {
					assert.Equal(t, want[who][kind], got[kind], "%s's %s rows", who, kind)
				}
				assert.Equal(t, counts[who], l.Counts, "%s's counts are their rows'", who)
				assert.Equal(t, l.Counts.All, l.Total)
				assert.Equal(t, l.Counts.All, l.TotalToday, "%s: nothing done yet", who)
			}

			// Done today counts the person's own rows done.
			mention := todayItem(t, a.today(s.aina.Token, ""), api.TodayKindMention)
			require.Equal(t, http.StatusOK, a.markToday(s.aina.Token, mention.Key, "done").Status)
			aina := a.today(s.aina.Token, "")
			assert.Equal(t, 1, aina.DoneToday)
			assert.Equal(t, 3, aina.TotalToday, "done and still to do: her own 3")
			for _, u := range []testutil.User{s.owner, s.ben} {
				assert.Equal(t, 0, a.today(u.Token, "").DoneToday, u.ID)
			}
		})
	}
}

var allTodayKinds = []api.TodayKind{api.TodayKindOfferEnds, api.TodayKindClientAnswer, api.TodayKindNewApplicant, api.TodayKindInterview,
	api.TodayKindOfferApproval, api.TodayKindClientQuiet, api.TodayKindNoFeedback, api.TodayKindInterviewQuiet, api.TodayKindFeedbackDue,
	api.TodayKindMention, api.TodayKindTask, api.TodayKindAutomationApproval, api.TodayKindLeadFollowUp}

// An automation's emails wait for the OK of who must give it: the person
// the run is for (the job's owner, or a placement's credited recruiter),
// else the automation's maker (whose mailbox it would go from), the first of
// them who may approve emails; only when neither may is it every approver's.
func TestTodayAsksForAnEmailsOKOnlyOfWhoMustGiveIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleHiringManager)
	owner, admin, rec, mgr := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleHiringManager]
	automation := a.switchOn(admin.Token, preset(t, a.automations(admin.Token), "application_received"), api.AutomationSendModeApprove)

	company := a.createCompany(rec.Token, map[string]any{"name": "Maju Foods"})
	jobs, apps := map[string]api.JobOrder{}, map[string]api.Application{}
	for _, title := range []string{"Accountant", "Clerk", "Driver"} {
		jobs[title] = a.createJob(rec.Token, map[string]any{"companyId": company.Id, "title": title})
		c := a.createCandidate(rec.Token, map[string]any{"firstName": title, "lastName": "Applicant"})
		apps[title] = a.addToJob(rec.Token, jobs[title].Id, c.Id)
	}
	// The Clerk job is the hiring manager's (who may not approve emails); the Driver job is nobody's.
	todaySQL(t, `UPDATE job_order SET owner_id = $2 WHERE id = $1`, jobs["Clerk"].Id, mgr.ID)
	todaySQL(t, `UPDATE job_order SET owner_id = NULL WHERE id = $1`, jobs["Driver"].Id)
	runCoreJobsUntilIdle(t, a, tenant.ID)

	okRows := func(u testutil.User) []string {
		out := todayTitles(a.today(u.Token, ""))[api.TodayKindAutomationApproval]
		slices.Sort(out)
		return out
	}
	email := func(job string) string {
		return `1 email from "Application received" waits for your OK (` + job + ` · Maju Foods)`
	}
	assert.Equal(t, []string{email("Accountant")}, okRows(rec), "the job's owner")
	assert.Equal(t, []string{email("Clerk"), email("Driver")}, okRows(admin), "the maker, when the job's owner may not approve or there is none")
	assert.Empty(t, okRows(owner), "nobody else's: the owner is not asked")
	assert.Empty(t, okRows(mgr), "may not approve emails")

	// A placement's check-in is for its credited recruiter, not the job's owner.
	a.switchOn(admin.Token, preset(t, a.automations(admin.Token), "checkin_30"), api.AutomationSendModeApprove)
	a.placement(http.MethodPost, "/v1/applications/"+apps["Clerk"].Id+"/placement", rec.Token,
		map[string]any{"startDate": time.Now().Format(time.DateOnly), "recruiterId": rec.ID}, http.StatusCreated)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	dueNow(t, tenant.ID)
	runCoreJobsUntilIdle(t, a, tenant.ID)
	checkIn := `1 email from "Placement check-in, 30 days" waits for your OK (Clerk · Maju Foods)`
	assert.Equal(t, []string{email("Accountant"), checkIn}, okRows(rec), "the placement's recruiter")
	assert.Equal(t, []string{email("Clerk"), email("Driver")}, okRows(admin), "not the maker's: the recruiter may approve it")

	// The maker has left: those two are every approver's.
	todaySQL(t, `UPDATE automation SET created_by = 'usr_00000000000000000000000000' WHERE id = $1`, automation.Id)
	assert.Equal(t, []string{email("Accountant"), email("Clerk"), email("Driver"), checkIn}, okRows(rec))
	for _, u := range []testutil.User{owner, admin} {
		assert.Equal(t, []string{email("Clerk"), email("Driver")}, okRows(u), u.Role)
	}
}

// An offer an approver sent without asking (sending is then their approval)
// is theirs too, besides the job's owner's who made it; nobody else's.
func TestTodayOfferSentByItsApproverIsTheirsToo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	ben := addTeammate(t, tenant, "Ben Lim", api.RoleRecruiter)
	company := a.createCompany(rec.Token, map[string]any{"name": "Maju Foods"})
	job := a.createJob(rec.Token, map[string]any{"companyId": company.Id, "title": "Accountant"})
	c := a.createCandidate(rec.Token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	o := a.offer(http.MethodPost, "/v1/applications/"+a.addToJob(rec.Token, job.Id, c.Id).Id+"/offers", rec.Token, map[string]any{}, http.StatusCreated)
	o = a.offer(http.MethodPatch, "/v1/offers/"+o.Id, rec.Token, map[string]any{"version": o.Version,
		"salary": map[string]any{"amount": "5200.00", "currency": "MYR", "period": "month"}, "startDate": "2027-02-01"}, http.StatusOK)
	a.offer(http.MethodPost, "/v1/offers/"+o.Id+"/steps", owner.Token, map[string]any{"version": o.Version, "step": "send"}, http.StatusOK)
	todaySQL(t, `UPDATE offer SET expires_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date + 1 WHERE id = $1`, o.Id)

	ends := []string{"Nurul Huda's offer for Accountant · Maju Foods ends tomorrow"}
	assert.Equal(t, ends, todayTitles(a.today(owner.Token, ""))[api.TodayKindOfferEnds], "the owner sent it")
	assert.Equal(t, ends, todayTitles(a.today(rec.Token, ""))[api.TodayKindOfferEnds], "on the recruiter's job, made by them")
	assert.Empty(t, a.today(ben.Token, "").Items)
}

// An offer's Answer by day reaches the Today list whether or not anyone
// marked it as sent (1.261.7: no page does), until the candidate is placed or
// out of the running, or the job has ended. Changing the day brings a done
// row back.
func TestTodayOfferEndsWithoutBeingSent(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, rec := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	kl, err := time.LoadLocation("Asia/Kuala_Lumpur")
	require.NoError(t, err)
	day := func(n int) string { return time.Now().In(kl).AddDate(0, 0, n).Format(time.DateOnly) }
	company := a.createCompany(rec, map[string]any{"name": "Northwind Trading Sdn Bhd"})
	job := a.createJob(rec, map[string]any{"companyId": company.Id, "title": "Accountant"})
	apps, made := map[string]api.Application{}, map[string]api.Offer{}
	offer := func(name string, more map[string]any) {
		first, last, _ := strings.Cut(name, " ")
		app := a.addToJob(rec, job.Id, a.createCandidate(rec, map[string]any{"firstName": first, "lastName": last}).Id)
		o := a.offer(http.MethodPost, "/v1/applications/"+app.Id+"/offers", rec, more, http.StatusCreated)
		app.Version++ // making the offer moved it
		apps[first], made[first] = app, o
	}
	terms := func(n int) map[string]any {
		return map[string]any{"expiresOn": day(n), "startDate": "2027-02-01", "salary": map[string]any{"amount": "10150.00", "currency": "MYR", "period": "month"}}
	}
	offer("Dana Lim", map[string]any{"expiresOn": day(1)})
	offer("Arif Rahman", terms(0))
	offer("Mei Tan", terms(2))
	offer("Farah Aziz", terms(3))
	for _, first := range []string{"Arif", "Mei"} { // one waits for approval, one is approved
		o := a.offer(http.MethodPost, "/v1/offers/"+made[first].Id+"/steps", rec, map[string]any{"version": made[first].Version, "step": "request_approval"}, http.StatusOK)
		if first == "Mei" {
			a.offer(http.MethodPost, "/v1/offers/"+o.Id+"/decision", owner, map[string]any{"version": o.Version, "approve": true}, http.StatusOK)
		}
	}
	ends := func(name, when string) string {
		return name + "'s offer for Accountant · Northwind Trading Sdn Bhd ends " + when
	}
	rows := func() []string { return todayTitles(a.today(rec, ""))[api.TodayKindOfferEnds] }
	assert.ElementsMatch(t, []string{ends("Arif Rahman", "today"), ends("Dana Lim", "tomorrow"), ends("Mei Tan", "in 2 days")}, rows(), "3 days is not yet")
	assert.Empty(t, todayTitles(a.today(owner, ""))[api.TodayKindOfferEnds], "on the recruiter's job, made by them")

	// Done, and the day changed: back.
	for _, it := range a.today(rec, "").Items {
		if it.Refs.OfferId != nil && *it.Refs.OfferId == made["Dana"].Id {
			assert.Equal(t, "Offer made just now", it.Why)
			a.pressDone(rec, it)
		}
	}
	assert.NotContains(t, rows(), ends("Dana Lim", "tomorrow"))
	a.offer(http.MethodPatch, "/v1/offers/"+made["Dana"].Id, rec, map[string]any{"version": made["Dana"].Version, "expiresOn": day(2)}, http.StatusOK)
	assert.Contains(t, rows(), ends("Dana Lim", "in 2 days"))

	// Placed, turned down, and the job closed.
	a.placement(http.MethodPost, "/v1/applications/"+apps["Arif"].Id+"/placement", rec, map[string]any{"startDate": "2027-02-01"}, http.StatusCreated)
	require.Equal(t, http.StatusOK, a.move(rec, apps["Mei"], map[string]any{"stage": "withdrawn", "reason": "accepted_other_offer"}).Status)
	assert.Equal(t, []string{ends("Dana Lim", "in 2 days")}, rows())
	todaySQL(t, `UPDATE job_order SET status = 'on_hold' WHERE id = $1`, job.Id)
	assert.Len(t, rows(), 1, "on hold: they may still answer")
	todaySQL(t, `UPDATE job_order SET status = 'closed' WHERE id = $1`, job.Id)
	assert.Empty(t, rows())
}

// A lead's follow-ups are on the Today of who follows it up: who marked it
// contacted or following up, and then who sent its last follow-up (someone
// covering for a colleague from Leads › Today's takes it on). Leads › Today's
// lists them all.
func TestTodayLeadFollowUpsAreWhoFollowsThemUp(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, aina := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	ben := addTeammate(t, tenant, "Ben Lim", api.RoleRecruiter)
	lead := a.saveLead(aina.Token, map[string]any{"companyName": "Sinar Kapital", "title": "Accountant"})
	a.patchLead(ben.Token, lead.Id, map[string]any{"status": "contacted"})
	dueToday := func() {
		todaySQL(t, `UPDATE job_lead SET follow_up_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date WHERE id = $1`, lead.Id)
	}
	followUps := func(u testutil.User) []string { return todayTitles(a.today(u.Token, ""))[api.TodayKindLeadFollowUp] }
	row := []string{"Follow up Sinar Kapital about Accountant"}
	dueToday()
	assert.Equal(t, row, followUps(ben), "he contacted them")
	assert.Empty(t, followUps(aina), "she only saved the lead")
	assert.Empty(t, followUps(owner))
	for _, u := range []testutil.User{owner, aina, ben} {
		assert.Len(t, a.leadFollowUps(u.Token).Items, 1, "Leads › Today's: everyone's")
	}

	// The owner sends the follow-up while Ben is away: the next is theirs.
	require.Equal(t, http.StatusOK, a.nudge(owner.Token, a.jobLead(owner.Token, lead.Id)).Status)
	dueToday()
	assert.Equal(t, row, followUps(owner))
	assert.Empty(t, followUps(ben))

	// Set to "Following up" by hand, without marking it contacted first: hers.
	kenanga := a.saveLead(owner.Token, map[string]any{"companyName": "Kenanga Bank", "title": "Auditor"})
	a.patchLead(aina.Token, kenanga.Id, map[string]any{"status": "follow_up", "followUpOn": "2099-01-01"})
	todaySQL(t, `UPDATE job_lead SET follow_up_on = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date WHERE id = $1`, kenanga.Id)
	assert.Equal(t, []string{"Follow up Kenanga Bank about Auditor"}, followUps(aina))
	assert.Equal(t, row, followUps(owner), "not the owner's, who saved it")
}
