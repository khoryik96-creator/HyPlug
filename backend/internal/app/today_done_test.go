package app_test

import (
	"context"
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

// pressDone presses a row's Done as the page does: with its fact as seen,
// and a lead's version.
func (a *testApp) pressDone(token string, it api.TodayItem) {
	a.t.Helper()
	body := map[string]any{"key": it.Key, "mark": "done", "fact": it.Fact}
	if it.Refs.LeadVersion != nil {
		body["version"] = *it.Refs.LeadVersion
	}
	res := a.request(http.MethodPost, "/v1/today/marks", token, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s: %s", it.Kind, res.Body)
}

func (a *testApp) undoDone(token, key string) {
	a.t.Helper()
	res := a.request(http.MethodDelete, "/v1/today/marks?key="+key, token, nil)
	require.Equal(a.t, http.StatusNoContent, res.Status, "%s", res.Body)
}

func (a *testApp) todayArchive(token, query string) api.TodayArchive {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/today/archive"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.TodayArchive
	res.JSON(&out)
	return out
}

// doneRows is each finished thing as "kind | tag | words | how".
func doneRows(items []api.TodayFinished) []string {
	out := make([]string, len(items))
	for i, it := range items {
		var b strings.Builder
		for _, p := range it.Title {
			b.WriteString(p.Text)
		}
		out[i] = string(it.Kind) + " | " + it.Label + " | " + b.String() + " | " + string(it.How)
	}
	return out
}

func finishedItem(t *testing.T, items []api.TodayFinished, kind api.TodayKind) api.TodayFinished {
	t.Helper()
	i := slices.IndexFunc(items, func(it api.TodayFinished) bool { return it.Kind == kind })
	require.GreaterOrEqual(t, i, 0, "no %s in %v", kind, doneRows(items))
	return items[i]
}

func todayCount(t *testing.T, sql string, args ...any) int {
	t.Helper()
	var n int
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(), sql, args...).Scan(&n))
	return n
}

// A stored row's words without its times and ids.
const todayWords = `regexp_replace(words, '[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:.+]+|[a-z]+_[0-9a-z]{26}', '', 'g')`

func TestTodayWordsHoldNoTimesOrIDs(t *testing.T) {
	t.Parallel()
	found := func(words string) int {
		return todayCount(t, `SELECT count(*) FROM (VALUES ($1::text)) r (words) WHERE `+todayWords+` ~ '9123|8513'`, words)
	}
	assert.Zero(t, found(`{"done_at": "2026-12-23T09:37:14.912345+00:00", "job_id": "job_01mah48513x44v6pjsw7x0ezfj"}`))
	assert.Equal(t, 1, found(`{"done_at": "2026-12-23T09:37:14.5+00:00", "changes": {"salary": "9123.00"}}`))
}

// Every one of the 14 kinds of row has Done: it takes the row off that
// person's list and into their Archive, and does nothing else to what the
// row is about (but for the task, ticked off, and the lead, followed up).
func TestTodayEveryKindOfRowHasDoneAndGoesToTheArchive(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	candidate := a.createCandidate(s.rec.Token, map[string]any{"firstName": "Farah", "lastName": "Aziz", "currentTitle": "Accountant"})
	todaySQL(t, `INSERT INTO match_alert (tenant_id, job_id, candidate_id, found_at) VALUES ($1, $2, $3, now() - interval '1 hour')`, s.tenant.ID, s.job.Id, candidate.Id)

	rec, mgr := a.today(s.rec.Token, ""), a.today(s.mgr.Token, "")
	kinds := map[api.TodayKind]bool{}
	says := map[api.TodayKind]string{}
	for _, l := range []struct {
		token string
		list  api.TodayList
	}{{s.rec.Token, rec}, {s.mgr.Token, mgr}} {
		for _, it := range l.list.Items {
			assert.Contains(t, it.Choices, api.TodayChoiceDone, it.Kind)
			kinds[it.Kind] = true
			if it.DoneSays != nil {
				says[it.Kind] = *it.DoneSays
			}
			a.pressDone(l.token, it)
		}
		after := a.today(l.token, "")
		assert.Empty(t, after.Items, "%v", todayRows(after))
		assert.Equal(t, l.list.Total, after.DoneToday)
		assert.Equal(t, l.list.Total, after.TotalToday)
		assert.Len(t, after.Done, l.list.Total)
		archive := a.todayArchive(l.token, "")
		assert.Equal(t, l.list.Total, archive.Total)
		assert.Equal(t, doneRows(after.Done), doneRows(archive.Items), "today's beside the list are the Archive's")
		slices.Reverse(archive.Items)
		for i, it := range l.list.Items {
			assert.Equal(t, it.Key, archive.Items[i].Key, "newest first")
			assert.False(t, archive.Items[i].Gone)
			assert.NotNil(t, archive.Items[i].Href, it.Kind)
		}
	}
	assert.Len(t, kinds, 14, "%v", kinds)

	// What Done says when the work itself is still to do.
	assert.Equal(t, map[api.TodayKind]string{
		api.TodayKindNewApplicant:       "Off your list. Aisyah Rahman stays at Applied.",
		api.TodayKindInterview:          "Off your list. The interview stays as arranged.",
		api.TodayKindOfferApproval:      "Off your list. The offer to Wei Jie still waits for your approval.",
		api.TodayKindClientQuiet:        "Off your list. It is back if the client opens the link again and stays quiet.",
		api.TodayKindNoFeedback:         "Off your list. It is back when someone else has waited 7 days.",
		api.TodayKindInterviewQuiet:     "Off your list. The interview still has no feedback recorded.",
		api.TodayKindFeedbackDue:        "Off your list. Your feedback on Kumar Raj is still to give.",
		api.TodayKindAutomationApproval: `Off your list. The 9 emails from "Application received" still wait for your OK.`,
		api.TodayKindLeadFollowUp:       "The follow-up to Sinar Kapital counts as sent.",
	}, says)

	// Nothing but the task and the lead moved.
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM offer WHERE tenant_id = $1 AND status = 'pending_approval'`, s.tenant.ID), "not approved")
	assert.Equal(t, 9, todayCount(t, `SELECT count(*) FROM automation_run WHERE tenant_id = $1 AND status = 'to_approve'`, s.tenant.ID), "not sent")
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM application WHERE id = $1 AND stage = 'applied'`, s.app("Aisyah")), "not closed")
	assert.Equal(t, 0, todayCount(t, `SELECT count(*) FROM interview_feedback WHERE tenant_id = $1`, s.tenant.ID), "none recorded")
	assert.Equal(t, 2, todayCount(t, `SELECT count(*) FROM interview WHERE tenant_id = $1 AND status = 'scheduled'`, s.tenant.ID))
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM recruiter_task WHERE id = $1 AND done_at IS NOT NULL`, s.taskID), "ticked off")
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM job_lead WHERE id = $1 AND nudges = 1`, s.leadID), "followed up")
	assert.Equal(t, api.TodayHowSent, finishedItem(t, a.today(s.rec.Token, "").Done, api.TodayKindLeadFollowUp).How)
	assert.Contains(t, todayKinds(a.today(s.owner.Token, "")), api.TodayKindOfferApproval, "still on the owner's list: Done is each person's own")

	// By ids and numbers alone, in the archive and the audit log. The times
	// and ids themselves are left out of what is searched: their digits hold
	// one of these numbers now and then.
	for _, sql := range []string{`SELECT to_jsonb(d)::text FROM today_done d WHERE tenant_id = $1`,
		`SELECT to_jsonb(d)::text FROM audit_log d WHERE tenant_id = $1 AND action LIKE 'today.%'`} {
		assert.Zero(t, todayCount(t, `SELECT count(*) FROM (`+sql+`) r (words) WHERE `+todayWords+` ~ $2`,
			s.tenant.ID, `Nurul|Aisyah|Wei Jie|Farah|Kumar|Maju|Sinar|Finance|9123|8513|marmalade`))
	}
}

// A row about something that goes on is back when something new happens to
// it, and never for the same facts.
func TestTodayADoneRowComesBackOnlyForSomethingNew(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	row := func(token string, kind api.TodayKind) *api.TodayItem {
		for _, it := range a.today(token, "").Items {
			if it.Kind == kind {
				return &it
			}
		}
		return nil
	}
	done := func(token string, kind api.TodayKind) api.TodayItem {
		t.Helper()
		it := row(token, kind)
		require.NotNil(t, it, kind)
		a.pressDone(token, *it)
		require.Nil(t, row(token, kind), "%s: off the list", kind)
		return *it
	}
	rec, mgr, owner := s.rec.Token, s.mgr.Token, s.owner.Token

	// No feedback, one row per job: someone else reaches 7 days at Submitted.
	done(rec, api.TodayKindNoFeedback)
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '6 days' WHERE id = $1`, s.app("Mira"))
	assert.Nil(t, row(rec, api.TodayKindNoFeedback), "Mira has waited 6 days")
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '7 days 1 minute' WHERE id = $1`, s.app("Mira"))
	back := row(rec, api.TodayKindNoFeedback)
	require.NotNil(t, back, "and now 7")
	assert.Equal(t, "Daniel Ong (9 days), Mira Lee (7 days)", back.Why)
	a.pressDone(rec, *back)
	assert.Nil(t, row(rec, api.TodayKindNoFeedback))
	todaySQL(t, `UPDATE application SET stage_changed_at = now() WHERE id = $1`, s.app("Mira"))
	assert.Nil(t, row(rec, api.TodayKindNoFeedback), "one of them gone on: nothing new")

	// The client opens the link again and has been quiet for 3 days since.
	done(rec, api.TodayKindClientQuiet)
	todaySQL(t, `UPDATE client_shortlist SET last_opened_at = now() - interval '1 hour' WHERE id = $1`, s.quietLinkID)
	assert.Nil(t, row(rec, api.TodayKindClientQuiet), "opened again an hour ago: they may still answer")
	todaySQL(t, `UPDATE client_shortlist SET last_opened_at = now() - interval '3 days 1 minute' WHERE id = $1`, s.quietLinkID)
	back = row(rec, api.TodayKindClientQuiet)
	require.NotNil(t, back)
	assert.Contains(t, back.Why, "1 candidate waiting on that link · opened again ")

	// The client asks another question on the same candidate (who has not moved since).
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '2 days' WHERE id = $1`, s.app("Farid"))
	todaySQL(t, `UPDATE client_shortlist_candidate SET decision = 'question', comment = 'Notice?', answered_at = now() - interval '1 hour' WHERE decision = 'approved' AND tenant_id = $1`, s.tenant.ID)
	done(rec, api.TodayKindClientAnswer)
	todaySQL(t, `UPDATE client_shortlist_candidate SET comment = 'And his visa?', answered_at = now() - interval '1 minute' WHERE decision = 'question' AND tenant_id = $1`, s.tenant.ID)
	back = row(rec, api.TodayKindClientAnswer)
	require.NotNil(t, back, "their first question's Done does not hide the second")
	assert.Contains(t, back.Why, "And his visa?")

	// New emails come up for the OK.
	done(rec, api.TodayKindAutomationApproval)
	arif := a.createCandidate(rec, map[string]any{"firstName": "Arif", "lastName": "Rahman", "email": "arif." + strings.ToLower(s.tenant.ID) + "@mail.test"})
	a.addToJob(rec, s.job.Id, arif.Id)
	assert.Nil(t, row(rec, api.TodayKindAutomationApproval), "the run is still to come")
	runCoreJobsUntilIdle(t, a, s.tenant.ID)
	back = row(rec, api.TodayKindAutomationApproval)
	require.NotNil(t, back)
	assert.Contains(t, *back.DoneSays, "The 10 emails")

	// Interviews: moved to another time.
	for _, c := range []struct {
		token, app string
		kind       api.TodayKind
	}{{rec, "Priya", api.TodayKindInterview}, {rec, "Kumar", api.TodayKindInterviewQuiet}, {mgr, "Kumar", api.TodayKindFeedbackDue}} {
		done(c.token, c.kind)
		todaySQL(t, `UPDATE interview SET location = 'Room 2' WHERE application_id = $1`, s.app(c.app))
		assert.Nil(t, row(c.token, c.kind), "%s: another room is not another time", c.kind)
		todaySQL(t, `UPDATE interview SET starts_at = starts_at + interval '5 minutes', ends_at = ends_at + interval '5 minutes' WHERE application_id = $1`, s.app(c.app))
		assert.NotNil(t, row(c.token, c.kind), "%s: moved", c.kind)
	}

	// The offer is changed and its approval asked for again.
	offer := done(owner, api.TodayKindOfferApproval)
	assert.NotNil(t, row(mgr, api.TodayKindOfferApproval), "each approver's own")
	version := todayCount(t, `SELECT version FROM offer WHERE id = $1`, *offer.Refs.OfferId)
	edited := a.offer(http.MethodPatch, "/v1/offers/"+*offer.Refs.OfferId, rec, map[string]any{"version": version, "startDate": "2027-02-01"}, http.StatusOK)
	assert.Nil(t, row(owner, api.TodayKindOfferApproval), "a draft again")
	a.offer(http.MethodPost, "/v1/offers/"+*offer.Refs.OfferId+"/steps", rec, map[string]any{"version": edited.Version, "step": "request_approval"}, http.StatusOK)
	assert.NotNil(t, row(owner, api.TodayKindOfferApproval), "asked again")

	// A mention stays off; tagged again in the note, it is back.
	done(rec, api.TodayKindMention)
	todaySQL(t, `UPDATE note SET body = body || ' Thanks.' WHERE id = $1`, s.noteID)
	assert.Nil(t, row(rec, api.TodayKindMention))
	todaySQL(t, `UPDATE note_mention SET created_at = now() WHERE note_id = $1`, s.noteID)
	assert.NotNil(t, row(rec, api.TodayKindMention))

	// Twice done is twice in the Archive, each with when it was.
	twice := 0
	for _, it := range a.todayArchive(rec, "").Items {
		if it.Kind == api.TodayKindNoFeedback {
			twice++
		}
	}
	assert.Equal(t, 2, twice)
}

// What came up between reading the list and pressing Done was never seen:
// it brings the row back.
func TestTodayDoneOnAStaleListHidesNothingUnseen(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	seen := todayItem(t, a.today(s.rec.Token, ""), api.TodayKindNoFeedback)
	todaySQL(t, `UPDATE application SET stage_changed_at = now() - interval '7 days 1 minute' WHERE id = $1`, s.app("Mira"))
	a.pressDone(s.rec.Token, seen)
	assert.Contains(t, todayItem(t, a.today(s.rec.Token, ""), api.TodayKindNoFeedback).Why, "Mira Lee")

	priya := todayItem(t, a.today(s.rec.Token, ""), api.TodayKindInterview)
	todaySQL(t, `UPDATE interview SET starts_at = starts_at - interval '5 minutes', ends_at = ends_at - interval '5 minutes' WHERE id = $1`, *priya.Refs.InterviewId)
	a.pressDone(s.rec.Token, priya)
	assert.Contains(t, todayKinds(a.today(s.rec.Token, "")), api.TodayKindInterview, "moved forward since they looked")
}

func TestTodayNotAFitAndALeadsDoneAreTheirOwnActions(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	rec := s.rec.Token
	l := a.today(rec, "")
	applicant, lead := todayItem(t, l, api.TodayKindNewApplicant), todayItem(t, l, api.TodayKindLeadFollowUp)
	mark := func(token string, body map[string]any) int {
		return a.request(http.MethodPost, "/v1/today/marks", token, body).Status
	}

	assert.Equal(t, http.StatusBadRequest, mark(rec, map[string]any{"key": applicant.Key, "mark": "not_a_fit"}), "needs the version")
	assert.Equal(t, http.StatusConflict, mark(rec, map[string]any{"key": applicant.Key, "mark": "not_a_fit", "version": *applicant.Refs.ApplicationVersion + 1}))
	assert.Equal(t, http.StatusForbidden, mark(s.viewer.Token, map[string]any{"key": applicant.Key, "mark": "not_a_fit", "version": *applicant.Refs.ApplicationVersion}))
	assert.Equal(t, http.StatusBadRequest, mark(rec, map[string]any{"key": lead.Key, "mark": "done"}), "needs the version")
	assert.Equal(t, http.StatusConflict, mark(rec, map[string]any{"key": lead.Key, "mark": "done", "version": *lead.Refs.LeadVersion + 1}))
	assert.Zero(t, a.todayArchive(rec, "").Total, "nothing was done")

	require.Equal(t, http.StatusOK, mark(rec, map[string]any{"key": applicant.Key, "mark": "not_a_fit", "version": *applicant.Refs.ApplicationVersion}))
	assert.Equal(t, 1, todayCount(t, `SELECT count(*) FROM application WHERE id = $1 AND stage = 'rejected' AND reason = 'not_qualified'`, s.app("Aisyah")))
	a.pressDone(rec, lead)
	assert.Equal(t, 1, todayCount(t, `SELECT nudges FROM job_lead WHERE id = $1`, s.leadID))
	kinds := todayKinds(a.today(rec, ""))
	assert.NotContains(t, kinds, api.TodayKindNewApplicant)
	assert.NotContains(t, kinds, api.TodayKindLeadFollowUp)

	// Sent on the lead itself is kept too, each time; neither can be put back.
	res := a.request(http.MethodPost, "/v1/job-leads/"+s.leadID+"/nudges", rec, map[string]any{"version": a.jobLead(rec, s.leadID).Version})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	done := a.todayArchive(rec, "").Items
	assert.Equal(t, []string{"lead_follow_up | Follow up | Follow-up on Accountant · Sinar Kapital | sent", "lead_follow_up | Follow up | Follow-up on Accountant · Sinar Kapital | sent",
		"new_applicant | New applicant | Aisyah Rahman applied for Finance Manager · Maju Foods Bhd | not_a_fit"}, doneRows(done))
	for _, it := range done {
		assert.False(t, it.CanPutBack, it.Kind)
	}
	assert.Equal(t, "#/leads?lead="+s.leadID, *done[0].Href)
}

// The day turns at the agency's midnight; done today starts again.
func TestTodayDoneTodayIsTheAgencysDay(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	s := newTodaySetup(t, a)
	zone := kualaLumpur(t)
	mention := todayItem(t, a.today(s.rec.Token, ""), api.TodayKindMention)
	y, m, d := time.Now().In(zone).Date()
	evening := time.Date(y, m, d, 23, 58, 0, 0, zone)
	a.modules.Today.UseClock(func() time.Time { return evening })
	a.pressDone(s.rec.Token, mention)
	assert.Equal(t, 1, a.today(s.rec.Token, "").DoneToday)
	a.modules.Today.UseClock(func() time.Time { return evening.Add(5 * time.Minute) })
	next := a.today(s.rec.Token, "")
	assert.Zero(t, next.DoneToday)
	assert.Empty(t, next.Done)
	archive := a.todayArchive(s.rec.Token, "")
	require.Len(t, archive.Days, 1)
	assert.Equal(t, evening.Format(time.DateOnly), archive.Days[0].Day.Format(time.DateOnly), "yesterday's now")
	assert.Equal(t, evening.AddDate(0, 0, 1).Format(time.DateOnly), archive.Today.Format(time.DateOnly))
}
