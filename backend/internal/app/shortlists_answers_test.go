package app_test

// Fewer wrong taps on the client's shortlist link (1.184.0): a question
// first, "Change my answer" for 30 minutes, and how to reach the recruiter.

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// appsOnJob is the job's applications by candidate.
func (a *testApp) appsOnJob(token, jobID string) map[string]api.Application {
	a.t.Helper()
	var list api.ApplicationList
	res := a.request(http.MethodGet, "/v1/jobs/"+jobID+"/applications", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	out := map[string]api.Application{}
	for _, app := range list.Items {
		out[app.CandidateId] = app
	}
	return out
}

func (a *testApp) clientTakeBack(token, itemID string) *response {
	a.t.Helper()
	return a.request(http.MethodDelete, "/v1/public/client-shortlists/"+token+"/candidates/"+itemID+"/answer", "", nil)
}

// clientAnswerBell is the client answers in someone's bell, by title.
func (a *testApp) clientAnswerBell(token string) map[string]api.Notification {
	a.t.Helper()
	var list api.NotificationList
	res := a.request(http.MethodGet, "/v1/notifications", token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	out := map[string]api.Notification{}
	for _, n := range kindsOf(list, api.NotificationKindClientAnswer) {
		out[n.Title] = n
	}
	return out
}

// A question moves no one: the recruiter hears it in the bell, and the
// client can still approve or reject afterwards.
func TestClientShortlistQuestionFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(recruiter, tenant.ID, map[string]map[string]any{"Siti": {}})
	created, token := a.makeShortlist(recruiter, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti")}}, http.StatusCreated)
	item := created.Shortlist.Candidates[0].Id

	res := a.clientAnswer(token, item, map[string]any{"decision": "question", "comment": "  "})
	require.Equal(t, http.StatusBadRequest, res.Status, "a question needs its words: %s", res.Body)
	res = a.clientAnswer(token, item, map[string]any{"decision": "question", "comment": "Can she start in March?"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.PublicClientShortlist
	res.JSON(&page)
	got := page.Candidates[0]
	assert.Equal(t, api.ClientShortlistDecisionQuestion, got.Decision.MustGet())
	assert.Equal(t, "Can she start in March?", got.Comment.MustGet())
	assert.False(t, got.ChangeableUntil.IsNull(), "a question can be taken back too")
	assert.Equal(t, api.StageSubmitted, a.appsOnJob(recruiter, sj.job.Id)[sj.candidates["Siti"].Id].Stage, "a question moves no one")

	bell := a.clientAnswerBell(recruiter)
	n, ok := bell["Client has a question about Siti Tan"]
	require.True(t, ok, "%v", bell)
	assert.Contains(t, n.Detail, `"Can she start in March?"`, "the question itself")
	assert.Nil(t, n.Tell, "nothing to tell the candidate yet")
	assert.Contains(t, a.activityOf(recruiter, "candidate", sj.candidates["Siti"].Id), "client_shortlist.answered")

	// Answered, the client decides: on to interview.
	res = a.clientAnswer(token, item, map[string]any{"decision": "approved", "comment": "Thanks, let's meet her."})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, api.StageInterview, a.appsOnJob(recruiter, sj.job.Id)[sj.candidates["Siti"].Id].Stage)
	res = a.clientAnswer(token, item, map[string]any{"decision": "question", "comment": "One more thing"})
	require.Equal(t, http.StatusConflict, res.Status, "approved: no more answers")
	assert.Equal(t, api.ErrorCodeSHORTLISTALREADYANSWERED, res.Error().Error.Code)
}

// Within 30 minutes the client takes an answer back: the candidate goes
// back to the stage (the job's own one too) they were at, and the
// recruiter's bell says the answer was changed.
func TestClientShortlistChangeMyAnswer(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(recruiter, tenant.ID, map[string]map[string]any{"Siti": {}, "Wei": {}, "Ali": {}})
	own := []map[string]any{{"label": "New", "stage": "applied"}, {"label": "Sent", "stage": "submitted"}, {"label": "With the client", "stage": "submitted"},
		{"label": "Client interview", "stage": "interview"}, {"label": "Placed", "stage": "placed"}}
	res := a.request(http.MethodPut, "/v1/jobs/"+sj.job.Id+"/stages", recruiter, map[string]any{"version": 0, "steps": own})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var js api.JobStages
	res.JSON(&js)
	withClient := js.Steps[2].Key
	for _, name := range []string{"Siti", "Wei", "Ali"} {
		app := a.appsOnJob(recruiter, sj.job.Id)[sj.candidates[name].Id]
		res = a.move(recruiter, app, map[string]any{"stage": "submitted", "step": withClient})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	// They have waited with the client for ten days: put back, they still have.
	waiting := time.Now().AddDate(0, 0, -10)
	_, err := testutil.Current.Admin.Exec(context.Background(), `UPDATE application SET stage_changed_at = $1 WHERE job_order_id = $2`, waiting, sj.job.Id)
	require.NoError(t, err)
	created, token := a.makeShortlist(recruiter, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti"), pick(sj, "Wei"), pick(sj, "Ali")}}, http.StatusCreated)
	siti, wei, ali := created.Shortlist.Candidates[0].Id, created.Shortlist.Candidates[1].Id, created.Shortlist.Candidates[2].Id

	require.Equal(t, http.StatusOK, a.clientAnswer(token, siti, map[string]any{"decision": "approved"}).Status)
	require.Equal(t, http.StatusOK, a.clientAnswer(token, wei, map[string]any{"decision": "rejected", "comment": "Too junior."}).Status)
	require.Equal(t, http.StatusOK, a.clientAnswer(token, ali, map[string]any{"decision": "approved"}).Status)
	apps := a.appsOnJob(recruiter, sj.job.Id)
	require.Equal(t, api.StageInterview, apps[sj.candidates["Siti"].Id].Stage)
	require.Equal(t, api.StageRejected, apps[sj.candidates["Wei"].Id].Stage)
	// The recruiter moves Ali on meanwhile: taking the answer back keeps that move.
	res = a.move(recruiter, apps[sj.candidates["Ali"].Id], map[string]any{"stage": "offer"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	for _, item := range []string{siti, wei, ali} {
		res = a.clientTakeBack(token, item)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	var page api.PublicClientShortlist
	res.JSON(&page)
	for _, c := range page.Candidates {
		assert.True(t, c.Decision.IsNull(), "%s can be answered again", c.Label)
		assert.True(t, c.ChangeableUntil.IsNull())
	}
	apps = a.appsOnJob(recruiter, sj.job.Id)
	for _, name := range []string{"Siti", "Wei"} {
		app := apps[sj.candidates[name].Id]
		assert.Equal(t, api.StageSubmitted, app.Stage, "%s is back where they were", name)
		assert.Equal(t, withClient, app.Step.MustGet(), "%s: at the job's own stage they left", name)
		assert.True(t, app.Reason.IsNull(), "%s: no longer closed as client rejected", name)
		assert.WithinDuration(t, waiting, app.StageChangedAt, time.Second, "%s: at that stage as long as before", name)
	}
	assert.Equal(t, api.StageOffer, apps[sj.candidates["Ali"].Id].Stage, "a move made since is kept")
	assert.Equal(t, http.StatusOK, a.clientTakeBack(token, siti).Status, "nothing to take back: the page as it is")

	bell := a.clientAnswerBell(recruiter)
	n, ok := bell["Client took back their approval of Siti Tan"]
	require.True(t, ok, "%v", bell)
	assert.True(t, n.New)
	assert.Nil(t, n.Tell, "nothing to tell the candidate")
	assert.Contains(t, bell, "Client took back their rejection of Wei Tan")
	assert.Contains(t, a.activityOf(recruiter, "candidate", sj.candidates["Siti"].Id), "client_shortlist.answer_changed")
	assert.Contains(t, a.activityOf(recruiter, "job", sj.job.Id), "client_shortlist.answer_changed")

	// Answered again: the bell says it changed, and the job's links say from what.
	require.Equal(t, http.StatusOK, a.clientAnswer(token, siti, map[string]any{"decision": "rejected"}).Status)
	bell = a.clientAnswerBell(recruiter)
	n, ok = bell["Client changed their answer: rejected Siti Tan"]
	require.True(t, ok, "%v", bell)
	require.NotNil(t, n.Tell)
	assert.Equal(t, api.StageRejected, a.appsOnJob(recruiter, sj.job.Id)[sj.candidates["Siti"].Id].Stage)
	var list api.ClientShortlistList
	a.request(http.MethodGet, "/v1/jobs/"+sj.job.Id+"/client-shortlists", recruiter, nil).JSON(&list)
	assert.Equal(t, api.ClientShortlistDecisionApproved, list.Items[0].Candidates[0].ChangedFrom.MustGet())
}

// A move the recruiter made since the answer is kept, also one within the
// stage the answer put the candidate at (another interview) or one away and
// back to it.
func TestClientShortlistChangeMyAnswerKeepsAMoveMadeSince(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(recruiter, tenant.ID, map[string]map[string]any{"Siti": {}, "Wei": {}})
	own := []map[string]any{{"label": "New", "stage": "applied"}, {"label": "Sent", "stage": "submitted"}, {"label": "First interview", "stage": "interview"},
		{"label": "Second interview", "stage": "interview"}, {"label": "Offer", "stage": "offer"}, {"label": "Placed", "stage": "placed"}}
	res := a.request(http.MethodPut, "/v1/jobs/"+sj.job.Id+"/stages", recruiter, map[string]any{"version": 0, "steps": own})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var js api.JobStages
	res.JSON(&js)
	sent, first, second, offer := js.Steps[1].Key, js.Steps[2].Key, js.Steps[3].Key, js.Steps[4].Key
	for _, name := range []string{"Siti", "Wei"} {
		res = a.move(recruiter, a.appsOnJob(recruiter, sj.job.Id)[sj.candidates[name].Id], map[string]any{"stage": "submitted", "step": sent})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	created, token := a.makeShortlist(recruiter, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti"), pick(sj, "Wei")}}, http.StatusCreated)
	siti, wei := created.Shortlist.Candidates[0].Id, created.Shortlist.Candidates[1].Id
	require.Equal(t, http.StatusOK, a.clientAnswer(token, siti, map[string]any{"decision": "approved"}).Status)
	require.Equal(t, http.StatusOK, a.clientAnswer(token, wei, map[string]any{"decision": "approved"}).Status)
	apps := a.appsOnJob(recruiter, sj.job.Id)
	require.Equal(t, first, apps[sj.candidates["Siti"].Id].Step.MustGet())

	// Siti on to the second interview; Wei to the offer and back to the first interview.
	res = a.move(recruiter, apps[sj.candidates["Siti"].Id], map[string]any{"stage": "interview", "step": second})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.move(recruiter, apps[sj.candidates["Wei"].Id], map[string]any{"stage": "offer", "step": offer})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var back api.Application
	res.JSON(&back)
	res = a.move(recruiter, back, map[string]any{"stage": "interview", "step": first})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	require.Equal(t, http.StatusOK, a.clientTakeBack(token, siti).Status)
	require.Equal(t, http.StatusOK, a.clientTakeBack(token, wei).Status)
	apps = a.appsOnJob(recruiter, sj.job.Id)
	assert.Equal(t, api.StageInterview, apps[sj.candidates["Siti"].Id].Stage, "the recruiter's move is kept")
	assert.Equal(t, second, apps[sj.candidates["Siti"].Id].Step.MustGet())
	assert.Equal(t, api.StageInterview, apps[sj.candidates["Wei"].Id].Stage, "moved since, even back to where the answer put them")
	assert.Equal(t, first, apps[sj.candidates["Wei"].Id].Step.MustGet())
	page, _ := a.clientPage(token)
	for _, c := range page.Candidates {
		assert.True(t, c.Decision.IsNull(), "%s: the answer is taken back all the same", c.Label)
	}
}

// After 30 minutes the answer stands: it can no longer be taken back.
func TestClientShortlistAnswerStandsAfter30Minutes(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(recruiter, tenant.ID, map[string]map[string]any{"Siti": {}})
	created, token := a.makeShortlist(recruiter, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti")}}, http.StatusCreated)
	item := created.Shortlist.Candidates[0].Id
	res := a.clientAnswer(token, item, map[string]any{"decision": "approved"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var page api.PublicClientShortlist
	res.JSON(&page)
	until := page.Candidates[0].ChangeableUntil.MustGet()
	assert.WithinDuration(t, page.Candidates[0].AnsweredAt.MustGet().Add(30*time.Minute), until, time.Second)

	_, err := testutil.Current.Admin.Exec(context.Background(),
		`UPDATE client_shortlist_candidate SET answered_at = answered_at - interval '31 minutes' WHERE id = $1`, item)
	require.NoError(t, err)
	res = a.clientTakeBack(token, item)
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeSHORTLISTANSWERFINAL, res.Error().Error.Code)
	page, _ = a.clientPage(token)
	assert.Equal(t, api.ClientShortlistDecisionApproved, page.Candidates[0].Decision.MustGet())
	assert.True(t, page.Candidates[0].ChangeableUntil.IsNull(), "no Change my answer any more")
	assert.Equal(t, api.StageInterview, a.appsOnJob(recruiter, sj.job.Id)[sj.candidates["Siti"].Id].Stage)
	assert.NotContains(t, a.activityOf(recruiter, "job", sj.job.Id), "client_shortlist.answer_changed")
	n := a.clientAnswerBell(recruiter)["Client approved Siti Tan"]
	assert.NotContains(t, n.Detail, "can change it", "the bell no longer says it may change")
	assert.NotNil(t, n.Tell)
}

// The client's page says how to reach whoever made the link: their name,
// email and the phone they gave in Your account.
func TestClientShortlistShowsTheRecruitersDetails(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleOwner)
	rec := tenant.Users[api.RoleRecruiter]
	sj := a.shortlistJob(rec.Token, tenant.ID, map[string]map[string]any{"Siti": {}})
	_, token := a.makeShortlist(rec.Token, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti")}}, http.StatusCreated)

	page, _ := a.clientPage(token)
	assert.Equal(t, "Test recruiter", page.RecruiterName.MustGet())
	assert.Equal(t, "recruiter."+tenant.ID+"@test.local", page.RecruiterEmail.MustGet())
	assert.True(t, page.RecruiterPhone.IsNull(), "no phone given yet")

	res := a.request(http.MethodPut, "/v1/me/phone", rec.Token, map[string]any{"phone": "call me"})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	res = a.request(http.MethodPut, "/v1/me/phone", rec.Token, map[string]any{"phone": " +60 12  345 6789 "})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var mine api.MyPhone
	a.request(http.MethodGet, "/v1/me/phone", rec.Token, nil).JSON(&mine)
	assert.Equal(t, "+60 12 345 6789", mine.Phone.MustGet())
	a.request(http.MethodGet, "/v1/me/phone", tenant.Users[api.RoleOwner].Token, nil).JSON(&mine)
	assert.True(t, mine.Phone.IsNull(), "each person's own")
	page, _ = a.clientPage(token)
	assert.Equal(t, "+60 12 345 6789", page.RecruiterPhone.MustGet())

	// An API key is no person: no phone, and none to give (not a server error).
	res = a.request(http.MethodPost, "/v1/api-keys", tenant.Users[api.RoleOwner].Token, map[string]any{"name": "Sync", "role": "recruiter"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var key api.ApiKeyCreated
	res.JSON(&key)
	res = a.request(http.MethodGet, "/v1/me/phone", key.Key, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&mine)
	assert.True(t, mine.Phone.IsNull())
	res = a.request(http.MethodPut, "/v1/me/phone", key.Key, map[string]any{"phone": "+60 12 345 6789"})
	assert.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)

	// Gone from the team: their name stays, their mailbox and phone no longer reach anyone.
	res = a.request(http.MethodPatch, "/v1/team/"+rec.ID, tenant.Users[api.RoleOwner].Token, map[string]any{"active": false})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	page, _ = a.clientPage(token)
	assert.Equal(t, "Test recruiter", page.RecruiterName.MustGet())
	assert.True(t, page.RecruiterEmail.IsNull())
	assert.True(t, page.RecruiterPhone.IsNull())
}

// An approval or a rejection offers to tell the candidate, with a message
// filled in; never for a candidate who withdrew consent.
func TestTheBellOffersToTellTheCandidate(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	recruiter := tenant.Users[api.RoleRecruiter].Token
	sj := a.shortlistJob(recruiter, tenant.ID, map[string]map[string]any{"Siti": {}, "Wei": {}, "Gone": {}})
	created, token := a.makeShortlist(recruiter, sj.job.Id, map[string]any{"candidates": []any{pick(sj, "Siti"), pick(sj, "Wei"), pick(sj, "Gone")}}, http.StatusCreated)
	items := created.Shortlist.Candidates
	require.Equal(t, http.StatusOK, a.clientAnswer(token, items[0].Id, map[string]any{"decision": "approved"}).Status)
	require.Equal(t, http.StatusOK, a.clientAnswer(token, items[1].Id, map[string]any{"decision": "rejected", "comment": "Not enough audit work."}).Status)
	require.Equal(t, http.StatusOK, a.clientAnswer(token, items[2].Id, map[string]any{"decision": "approved"}).Status)
	a.setConsent(recruiter, sj.candidates["Gone"].Id, map[string]any{"expectedVersion": 0, "status": "withdrawn", "method": "email", "day": klDay(t, 0)}, http.StatusOK)

	bell := a.clientAnswerBell(recruiter)
	assert.Contains(t, bell["Client approved Siti Tan"].Detail, " · The client can change it until ", "not final for 30 minutes")
	yes := bell["Client approved Siti Tan"].Tell
	require.NotNil(t, yes)
	assert.Equal(t, sj.candidates["Siti"].Id, yes.CandidateId)
	assert.Equal(t, sj.apps["Siti"].Id, yes.ApplicationId)
	assert.Equal(t, sj.job.Id, yes.JobId)
	assert.Contains(t, yes.Message, "Hi Siti,")
	assert.Contains(t, yes.Message, "Good news: Maju Bhd would like to meet you for the Finance Manager role.")
	no := bell["Client rejected Wei Tan"].Tell
	require.NotNil(t, no)
	assert.Contains(t, no.Message, "not to take your application further")
	assert.NotContains(t, no.Message, "audit work", "never the client's own words")
	gone, ok := bell["Client approved Gone Tan"]
	require.True(t, ok, "%v", bell)
	assert.Nil(t, gone.Tell, "who withdrew consent is not contacted")
}
