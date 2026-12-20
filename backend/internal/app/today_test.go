package app_test

import (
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

func TestTodayListsWhatNeedsEachUserBestFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)

	l := a.today(s.rec.Token, "")
	assert.Equal(t, []api.TodayKind{api.TodayKindOfferEnds, api.TodayKindClientAnswer, api.TodayKindNewApplicant, api.TodayKindInterview,
		api.TodayKindClientQuiet, api.TodayKindNoFeedback, api.TodayKindInterviewQuiet, api.TodayKindMention, api.TodayKindTask,
		api.TodayKindAutomationApproval, api.TodayKindLeadFollowUp, api.TodayKindWaiting}, todayKinds(l), "best first: %v", todayRows(l))
	assert.Equal(t, 12, l.Total)
	assert.Equal(t, api.TodayCounts{All: 12, Candidates: 5, Clients: 5, Approvals: 1, Tasks: 1}, l.Counts)
	assert.Equal(t, 0, l.DoneToday)
	assert.Equal(t, 12, l.TotalToday)

	rows := todayRows(l)
	assert.Equal(t, "offer_ends | Nurul Huda's offer for Finance Manager · Maju Foods Bhd ends tomorrow | Sent 5 days ago, no answer yet", rows[0])
	assert.Equal(t, `client_answer | Maju Foods Bhd approved Farid Hassan for Finance Manager on the shortlist link | just now · "Can he start in January?"`,
		strings.Replace(rows[1], "1 minute ago", "just now", 1))
	assert.Equal(t, "new_applicant | Aisyah Rahman applied for Finance Manager · Maju Foods Bhd | 2 hours ago, from the careers page", rows[2])
	assert.True(t, strings.HasPrefix(rows[3], "interview | Priya Nair · 1st interview for Finance Manager · Maju Foods Bhd | Today, "), rows[3])
	assert.Equal(t, "client_quiet | Mei Tan (Maju Foods Bhd) opened the Finance Manager shortlist 4 days ago and hasn't answered | 1 candidate waiting on that link", rows[4])
	assert.Equal(t, "no_feedback | Daniel Ong has been at Submitted for 9 days · Finance Manager · Maju Foods Bhd | No answer from the client yet", rows[5])
	assert.Equal(t, "interview_quiet | Kumar Raj's 1st interview with Maju Foods Bhd was 3 days ago and no feedback is recorded | Finance Manager · no feedback from the client yet", rows[6])
	assert.Equal(t, "mention | Test owner tagged you in a note on Siti Aminah | just now", rows[7])
	assert.Equal(t, "task | Call Nurul back · Nurul Huda | Due today", rows[8])
	assert.Equal(t, `automation_approval | 9 emails from "Application received" wait for your OK | Finance Manager · Maju Foods Bhd`, rows[9])
	assert.True(t, strings.HasPrefix(rows[10], "lead_follow_up | Follow up Sinar Kapital about Accountant | Contacted "), rows[10])
	assert.Equal(t, "waiting | 1 candidate waiting over 7 days on Finance Manager · Maju Foods Bhd | Screening 1", rows[11])

	offer := todayItem(t, l, api.TodayKindOfferEnds)
	assert.Equal(t, api.TodayAction{Kind: api.TodayActionKindCall, Label: "Call Nurul", Href: "#/candidates/" + s.apps["Nurul"].CandidateId}, offer.Action)
	applicant := todayItem(t, l, api.TodayKindNewApplicant)
	assert.Equal(t, []api.TodayChoice{api.TodayChoiceNotAFit, api.TodayChoiceLater}, applicant.Choices)
	assert.Equal(t, "Screen", applicant.Action.Label)
	call := todayItem(t, l, api.TodayKindTask)
	assert.Equal(t, "Call back", call.Label)
	assert.Equal(t, []api.TodayChoice{api.TodayChoiceDone, api.TodayChoiceLater}, call.Choices)

	// The chasers: drafts to the client's contact, naming the job and how many wait.
	quiet := todayItem(t, l, api.TodayKindClientQuiet)
	require.NotNil(t, quiet.Draft)
	assert.Equal(t, api.TodayActionKindSendChaser, quiet.Action.Kind)
	assert.Equal(t, s.contactEmail, *quiet.Draft.To, "to who the link was emailed to")
	assert.Equal(t, s.contactID, *quiet.Draft.ContactId)
	assert.True(t, strings.HasPrefix(quiet.Draft.Body, "Hi Mei,\n\n"), quiet.Draft.Body)
	assert.Contains(t, quiet.Draft.Body, "the profile I shared for the Finance Manager role")
	assert.Equal(t, []api.TodayChoice{api.TodayChoiceLater, api.TodayChoiceStop}, quiet.Choices)
	for _, kind := range []api.TodayKind{api.TodayKindNoFeedback, api.TodayKindInterviewQuiet} {
		d := todayItem(t, l, kind).Draft
		require.NotNil(t, d, kind)
		assert.Equal(t, s.contactID, *d.ContactId, "%s: the job's hiring contact", kind)
		assert.Contains(t, d.Subject, "Finance Manager")
	}
	assert.NotContains(t, todayItem(t, l, api.TodayKindNoFeedback).Draft.Body, "Daniel", "a candidate is not named to the client from Submitted")
	// Tell Farid: a message drafted to start the email or WhatsApp from.
	answer := todayItem(t, l, api.TodayKindClientAnswer)
	require.NotNil(t, answer.Draft)
	assert.Equal(t, api.TodayActionKindTell, answer.Action.Kind)
	assert.Equal(t, "Good news about the Finance Manager role", answer.Draft.Subject)
	assert.True(t, strings.HasPrefix(answer.Draft.Body, "Hi Farid,\n\nGood news: Maju Foods Bhd would like to meet you"), answer.Draft.Body)
	follow := todayItem(t, l, api.TodayKindLeadFollowUp)
	assert.Equal(t, s.leadID, *follow.Refs.LeadId)
	assert.NotNil(t, follow.Refs.LeadVersion, "its own Sent, Later and Stop need the lead's version")
	assert.NotEmpty(t, follow.Draft.Body, "Leads › Today's drafted note")

	t.Run("each user sees only their own rows, as they may", func(t *testing.T) {
		// Only their own work (1.196.4): the recruiter's job, offer, emails and lead are on no one else's list.
		owner := a.today(s.owner.Token, "")
		assert.Equal(t, []api.TodayKind{api.TodayKindOfferApproval}, todayKinds(owner),
			"the owner is asked to approve the offer; the job, its offers, its emails and the lead are the recruiter's")
		mgr := a.today(s.mgr.Token, "")
		assert.Equal(t, []api.TodayKind{api.TodayKindInterview, api.TodayKindOfferApproval, api.TodayKindFeedbackDue}, todayKinds(mgr),
			"on the panel: today's interview and the feedback they owe (no chaser while they owe it), and the approval asked of them")
		assert.Equal(t, "Offer to Wei Jie for Finance Manager · Maju Foods Bhd waits for your approval", strings.SplitN(todayRows(mgr)[1], " | ", 3)[1])
		assert.Empty(t, a.today(s.viewer.Token, "").Items, "a viewer approves nothing and has no work of their own")
		other := testutil.Current.NewTenant(t, api.RoleOwner)
		assert.Empty(t, a.today(other.Users[api.RoleOwner].Token, "").Items, "companies never see each other's")
	})

	t.Run("who withdrew consent is not told", func(t *testing.T) {
		a.setConsent(s.rec.Token, s.apps["Farid"].CandidateId, map[string]any{"expectedVersion": 0, "status": "withdrawn", "method": "email", "day": klDay(t, 0)}, http.StatusOK)
		answer := todayItem(t, a.today(s.rec.Token, ""), api.TodayKindClientAnswer)
		assert.Nil(t, answer.Draft)
		assert.Equal(t, api.TodayActionKindOpen, answer.Action.Kind)
	})

	t.Run("never a salary or a note's words", func(t *testing.T) {
		for _, u := range []testutil.User{s.rec, s.owner, s.mgr} {
			body := string(a.request(http.MethodGet, "/v1/today", u.Token, nil).Body)
			assertNoAmount(t, body, "9123", u.Role)
			assertNoAmount(t, body, "8513", u.Role)
			assert.NotContains(t, body, "marmalade", u.Role)
			assert.NotContains(t, body, "notice period", u.Role)
		}
	})

	t.Run("a filter lists its rows; the counts stay the whole list's", func(t *testing.T) {
		c := a.today(s.rec.Token, "?category=clients")
		assert.Equal(t, []api.TodayKind{api.TodayKindClientAnswer, api.TodayKindClientQuiet, api.TodayKindNoFeedback, api.TodayKindInterviewQuiet,
			api.TodayKindLeadFollowUp}, todayKinds(c), "%v", todayRows(c))
		assert.Equal(t, 5, c.Total)
		assert.Equal(t, 12, c.Counts.All)
	})
}

func TestTodayDoneLaterAndStop(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	rec := s.rec.Token
	l := a.today(rec, "")
	offer, quiet, applicant := todayItem(t, l, api.TodayKindOfferEnds), todayItem(t, l, api.TodayKindClientQuiet), todayItem(t, l, api.TodayKindNewApplicant)
	gone := func(key string) bool {
		return !slices.ContainsFunc(a.today(rec, "").Items, func(it api.TodayItem) bool { return it.Key == key })
	}

	// Done: gone for good, counted as done today.
	res := a.markToday(rec, offer.Key, "done")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.True(t, gone(offer.Key))
	after := a.today(rec, "")
	assert.Equal(t, 1, after.DoneToday)
	assert.Equal(t, after.Counts.All+1, after.TotalToday)
	audited := a.auditLog(s.owner.Token, "?action=today.marked")
	require.Len(t, audited.Items, 1)
	assert.Equal(t, offer.Key, audited.Items[0].EntityId, "audited, by ids only")

	// Later: gone until then, and back once the time has come.
	res = a.markToday(rec, applicant.Key, "later", "later_today")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var mark api.TodayMark
	res.JSON(&mark)
	require.NotNil(t, mark.Until)
	assert.WithinDuration(t, time.Now().Add(3*time.Hour), *mark.Until, time.Minute)
	assert.True(t, gone(applicant.Key))
	todaySQL(t, `UPDATE today_mark SET until = now() - interval '1 minute' WHERE item_key = $1`, applicant.Key)
	assert.False(t, gone(applicant.Key), "back after the time")
	res = a.markToday(rec, applicant.Key, "later", "tomorrow")
	res.JSON(&mark)
	y, m, d := time.Now().In(kualaLumpur(t)).Date()
	assert.True(t, time.Date(y, m, d+1, 8, 0, 0, 0, kualaLumpur(t)).Equal(*mark.Until), "tomorrow at 8:00 agency time: %s", mark.Until)
	assert.Equal(t, 1, a.today(rec, "").PutOff, "put off until tomorrow")

	// Stop: that chaser is not shown again; only chasers stop.
	require.Equal(t, http.StatusOK, a.markToday(rec, quiet.Key, "stop").Status)
	assert.True(t, gone(quiet.Key))
	assert.Equal(t, http.StatusBadRequest, a.markToday(rec, todayItem(t, l, api.TodayKindTask).Key, "stop").Status)
	assert.Equal(t, http.StatusBadRequest, a.markToday(rec, todayItem(t, l, api.TodayKindLeadFollowUp).Key, "done").Status,
		"a lead's follow-up keeps its own Sent, Later and Stop")
	assert.Equal(t, http.StatusBadRequest, a.markToday(rec, "offer_ends:Nurul Huda", "done").Status, "keys hold ids, never names")

	// Undo: the row is back.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/today/marks?key="+quiet.Key, rec, nil).Status)
	assert.False(t, gone(quiet.Key))

	// Each person's marks are their own.
	assert.Equal(t, 1, a.today(rec, "").DoneToday)
	mgr := a.today(s.mgr.Token, "")
	assert.Equal(t, 0, mgr.DoneToday)
}

// A client who took an answer back (1.184.0) is not quiet: no chaser until
// as long has passed since as for a link only opened.
func TestTodayDoesNotChaseAClientWhoJustTookAnAnswerBack(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	quiet := func() bool {
		return slices.ContainsFunc(a.today(s.rec.Token, "").Items, func(it api.TodayItem) bool { return it.Kind == api.TodayKindClientQuiet })
	}
	require.True(t, quiet(), "opened 4 days ago, no answer")
	todaySQL(t, `UPDATE client_shortlist_candidate SET changed_from = 'approved', changed_at = now() - interval '1 hour' WHERE shortlist_id = $1`, s.quietLinkID)
	assert.False(t, quiet(), "an answer taken back an hour ago")
	todaySQL(t, `UPDATE client_shortlist_candidate SET changed_at = now() - interval '4 days' WHERE shortlist_id = $1`, s.quietLinkID)
	assert.True(t, quiet(), "taken back 4 days ago, nothing since")
}

func TestTodayTaskDoneTicksItOff(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	key := "task:" + s.taskID
	tasks := func() api.TaskList {
		var out api.TaskList
		a.request(http.MethodGet, "/v1/tasks", s.rec.Token, nil).JSON(&out)
		return out
	}

	assert.Equal(t, http.StatusForbidden, a.markToday(s.viewer.Token, key, "done").Status, "a viewer cannot tick tasks off")
	assert.Equal(t, http.StatusNotFound, a.markToday(s.mgr.Token, key, "done").Status, "someone else's task")
	require.Equal(t, http.StatusOK, a.markToday(s.rec.Token, key, "done").Status)
	require.Len(t, tasks().Items, 1)
	assert.False(t, tasks().Items[0].DoneAt.IsNull(), "ticked off, as in Your tasks")
	assert.NotContains(t, todayKinds(a.today(s.rec.Token, "")), api.TodayKindTask)

	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/today/marks?key="+key, s.rec.Token, nil).Status)
	assert.True(t, tasks().Items[0].DoneAt.IsNull(), "undo opens it again")
	assert.Contains(t, todayKinds(a.today(s.rec.Token, "")), api.TodayKindTask)

	// Ticked off here, then opened again on Your tasks: it is back on the list.
	require.Equal(t, http.StatusOK, a.markToday(s.rec.Token, key, "done").Status)
	res := a.request(http.MethodPatch, "/v1/tasks/"+s.taskID, s.rec.Token, map[string]any{"done": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Contains(t, todayKinds(a.today(s.rec.Token, "")), api.TodayKindTask, "an open task is not done")
}

func TestTodayNotAFitClosesTheApplication(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	applicant := todayItem(t, a.today(s.rec.Token, ""), api.TodayKindNewApplicant)
	res := a.request(http.MethodPost, "/v1/applications/"+*applicant.Refs.ApplicationId+"/move", s.rec.Token, map[string]any{
		"version": *applicant.Refs.ApplicationVersion, "stage": "rejected", "reason": "not_qualified"})
	require.Equal(t, http.StatusOK, res.Status, "the version the row carries moves it: %s", res.Body)
	assert.NotContains(t, todayKinds(a.today(s.rec.Token, "")), api.TodayKindNewApplicant)
}

func TestTodayListsAtMostThirty(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter]
	todaySQL(t, `INSERT INTO recruiter_task (tenant_id, user_id, title, due_on)
		SELECT $1, $2, 'Task ' || n, (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date - n FROM generate_series(1, 35) n`, tenant.ID, rec.ID)
	l := a.today(rec.Token, "")
	assert.Len(t, l.Items, 30)
	assert.Equal(t, 35, l.Total)
	assert.Equal(t, 35, l.Counts.Tasks)
	assert.Equal(t, "Overdue, due "+time.Now().In(kualaLumpur(t)).AddDate(0, 0, -35).Format("Mon 2 Jan"), l.Items[0].Why, "the longest overdue first")
}

// The dashboard's Today block replaced five (1.191.0): an order saved before
// it reads without them, and they can no longer be saved.
func TestDashboardOrderSavedBeforeTodayReadsWithoutTheRetiredBlocks(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	rec := tenant.Users[api.RoleRecruiter]
	todaySQL(t, `INSERT INTO user_preference (tenant_id, user_id, dashboard_blocks)
		VALUES ($1, $2, ARRAY['openJobs', 'needsYou', 'tasks', 'numbers', 'offersToApprove', 'leadFollowUps', 'interviews', 'import'])`, tenant.ID, rec.ID)
	var p api.Preferences
	res := a.request(http.MethodGet, "/v1/me/preferences", rec.Token, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&p)
	assert.Equal(t, []api.DashboardBlock{api.DashboardBlockOpenJobs, api.DashboardBlockNumbers, api.DashboardBlockImport}, p.DashboardBlocks.MustGet(),
		"the rest keep their order; the page puts Today first, as the order does not name it")
	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodPut, "/v1/me/preferences", rec.Token, map[string]any{"dashboardBlocks": []string{"needsYou"}}).Status)
	require.Equal(t, http.StatusOK, a.request(http.MethodPut, "/v1/me/preferences", rec.Token,
		map[string]any{"dashboardBlocks": []string{"today", "openJobs", "numbers", "import"}}).Status)
}

// Bola's nudges ask for a few kinds only (1.233.0): rows of those kinds are
// kept before the list is cut to 30, so better-ranked rows never crowd them out.
func TestTodayKindFilterComesBeforeTheCut(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	todaySQL(t, `INSERT INTO recruiter_task (tenant_id, user_id, title, due_on)
		SELECT $1, $2, 'Task ' || n, (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date - n FROM generate_series(1, 35) n`, s.tenant.ID, s.rec.ID)
	all := a.today(s.rec.Token, "")
	require.Len(t, all.Items, 30)
	assert.NotContains(t, todayKinds(all), api.TodayKindLeadFollowUp, "crowded out of the first 30")

	l := a.today(s.rec.Token, "?kind=lead_follow_up&kind=new_applicant")
	assert.Equal(t, []api.TodayKind{api.TodayKindNewApplicant, api.TodayKindLeadFollowUp}, todayKinds(l), "%v", todayRows(l))
	assert.Equal(t, 2, l.Total, "the total is of the rows asked for")
	assert.Equal(t, all.Counts, l.Counts, "the counts stay those of the whole list")

	assert.Equal(t, http.StatusBadRequest, a.request(http.MethodGet, "/v1/today?kind=nonsense", s.rec.Token, nil).Status)
}
