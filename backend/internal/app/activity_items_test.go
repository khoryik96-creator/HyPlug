package app_test

// The list behind each activity number: as many as the number says, each
// named (the candidate, contact, company or job), only your own unless you
// may see the team's, and nothing named that you may not see.

import (
	"net/http"
	"net/url"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) activityItems(token, query string) api.ActivityItems {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/reports/activity/items"+query, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var r api.ActivityItems
	res.JSON(&r)
	return r
}

func TestTheListBehindEachActivityNumber(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	token := recruiter.Token
	client := "hr." + tenant.ID + "@client.test"
	company := a.createCompany(token, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	hr := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman", "email": client})
	job := a.createJob(token, map[string]any{"companyId": company.Id, "contactId": hr.Id, "title": "Hub Operations Manager"})
	farid := a.createCandidate(token, map[string]any{"firstName": "Farid", "lastName": "Hassan", "currentTitle": "Warehouse Lead"})
	nurul := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})

	// Calls with candidates: a screening call, a reference check and an update
	// call; with the client: a call, a business development call and an
	// update call with their HR; and an internal interview.
	res := a.request(http.MethodPost, "/v1/candidates/"+farid.Id+"/screening-calls", token, map[string]any{"version": farid.Version, "notes": "Wants regional scope"})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	for _, n := range []map[string]any{
		{"subjectType": "candidate", "subjectId": nurul.Id, "kind": "reference", "body": "Former manager"},
		{"subjectType": "candidate", "subjectId": nurul.Id, "kind": "update_call", "body": "Still interested"},
		{"subjectType": "candidate", "subjectId": farid.Id, "kind": "internal_interview", "body": "Strong on operations"},
		{"subjectType": "contact", "subjectId": hr.Id, "kind": "call", "body": "Briefed on the role"},
		{"subjectType": "contact", "subjectId": hr.Id, "kind": "bd_call", "body": "Hiring needs: two finance managers"},
		{"subjectType": "contact", "subjectId": hr.Id, "kind": "update_call", "body": "Feedback on candidates: liked Farid"},
		{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting", "body": "Agenda: next year's hiring"},
	} {
		res = a.request(http.MethodPost, "/v1/notes", token, n)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	}
	// CVs sent: Farid moved to submitted and emailed the same day (once, both
	// ways); Nurul's CV emailed with no job.
	faridApp := a.addToJob(token, job.Id, farid.Id)
	require.Equal(t, http.StatusOK, a.move(token, faridApp, map[string]any{"stage": "submitted"}).Status)
	for _, c := range []api.Candidate{farid, nurul} {
		res := a.upload("/v1/candidates/"+c.Id+"/documents", token, "original", c.FirstName+" CV.pdf", minimalPDF)
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var cv api.Document
		res.JSON(&cv)
		res = a.request(http.MethodPost, "/v1/emails", token, map[string]any{
			"to": []string{client}, "subject": "CV", "bodyHtml": "<p>Please see the CV.</p>", "candidateId": c.Id,
			"cvs": []map[string]any{{"documentId": cv.Id}},
		})
		require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	}
	// An interview for Nurul and a placement for Farid.
	nurulApp := a.addToJob(token, job.Id, nurul.Id)
	startsAt := time.Now().Add(72 * time.Hour).UTC().Truncate(time.Minute)
	a.interview(http.MethodPost, "/v1/applications/"+nurulApp.Id+"/interviews", token, map[string]any{
		"title": "First interview", "startsAt": startsAt, "durationMinutes": 45, "mode": "video", "interviewerIds": []string{recruiter.ID},
	}, http.StatusCreated)
	startDate := time.Now().UTC().AddDate(0, 1, 0).Format(time.DateOnly)
	a.placement(http.MethodPost, "/v1/applications/"+faridApp.Id+"/placement", token, map[string]any{"startDate": startDate}, http.StatusCreated)

	today := "?day=" + time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
	counts := a.activity(token, today).Rows[0].Done
	list := func(token, activity string) api.ActivityItems {
		return a.activityItems(token, today+"&activity="+url.QueryEscape(activity))
	}
	subject := func(it api.ActivityItem) api.ActivityRecord { return it.Subject.MustGet() }

	calls := list(token, "calls")
	require.Len(t, calls.Items, counts.Calls)
	assert.Equal(t, counts.Calls, calls.Total)
	clientCalls := list(token, "clientCalls")
	require.Len(t, clientCalls.Items, counts.ClientCalls)
	internal := list(token, "internalInterviews")
	require.Len(t, internal.Items, counts.InternalInterviews)
	meetings := list(token, "clientMeetings")
	require.Len(t, meetings.Items, 1)
	assert.Equal(t, 1, counts.ClientMeetings, "a meeting with the client's HR, apart from the calls")
	assert.Equal(t, "Aisyah Rahman", subject(meetings.Items[0]).Name)
	assert.Equal(t, [3]int{3, 3, 1}, [3]int{counts.Calls, counts.ClientCalls, counts.InternalInterviews},
		"calls with candidates, calls with the client, and internal interviews, each apart")
	kinds := func(items api.ActivityItems) []string {
		var out []string
		for _, it := range items.Items {
			out = append(out, it.Kind.MustGet())
		}
		return out
	}
	assert.ElementsMatch(t, []string{"screening", "reference", "update_call"}, kinds(calls))
	assert.ElementsMatch(t, []string{"call", "bd_call", "update_call"}, kinds(clientCalls))
	assert.Equal(t, "Farid Hassan", subject(internal.Items[0]).Name)
	byKind, withClient := map[string]api.ActivityItem{}, map[string]api.ActivityItem{}
	for _, it := range calls.Items {
		byKind[it.Kind.MustGet()] = it
		assert.Equal(t, recruiter.ID, it.By.MustGet().Id)
		assert.NotEmpty(t, it.By.MustGet().Name)
	}
	for _, it := range clientCalls.Items {
		withClient[it.Kind.MustGet()] = it
	}
	assert.Equal(t, "Nurul Huda", subject(byKind["update_call"]).Name, "an update call with a candidate is a candidate call")
	assert.Equal(t, "Farid Hassan", subject(byKind["screening"]).Name)
	assert.Equal(t, "Warehouse Lead", subject(byKind["screening"]).Detail.MustGet(), "the candidate's title")
	assert.True(t, byKind["screening"].DayOnly, "a screening call is logged by its day")
	assert.Equal(t, api.ActivityRecord{Type: "candidate", Id: nurul.Id, Name: "Nurul Huda", Detail: subject(byKind["reference"]).Detail}, subject(byKind["reference"]))
	assert.Equal(t, api.ActivityRecordType("contact"), subject(withClient["call"]).Type, "a call with a contact names them")
	assert.Equal(t, "Aisyah Rahman", subject(withClient["call"]).Name)
	assert.Equal(t, "Maju Logistik Sdn Bhd", subject(withClient["call"]).Detail.MustGet(), "with their company")
	for _, kind := range []string{"bd_call", "update_call"} {
		assert.Equal(t, "Aisyah Rahman", subject(withClient[kind]).Name, "a %s with a contact is a client call", kind)
	}

	cvs := list(token, "cvsSent")
	require.Len(t, cvs.Items, counts.CvsSent)
	sent := map[string]api.ActivityItem{}
	for _, it := range cvs.Items {
		sent[subject(it).Id] = it
	}
	assert.Equal(t, "both", sent[farid.Id].Kind.MustGet(), "moved to Submitted and emailed: once")
	assert.Equal(t, "Hub Operations Manager", sent[farid.Id].Job.MustGet().Name)
	assert.Equal(t, "Maju Logistik Sdn Bhd", sent[farid.Id].Job.MustGet().Detail.MustGet(), "the job's company")
	assert.Equal(t, "emailed", sent[nurul.Id].Kind.MustGet())
	assert.True(t, sent[nurul.Id].Job.IsNull(), "emailed with no job")

	interviews := list(token, "interviews")
	require.Len(t, interviews.Items, counts.Interviews)
	assert.Equal(t, nurul.Id, subject(interviews.Items[0]).Id, "the candidate, from the application")
	assert.Equal(t, job.Id, interviews.Items[0].Job.MustGet().Id)
	assert.True(t, startsAt.Equal(interviews.Items[0].InterviewAt.MustGet()))

	placements := list(token, "placements")
	require.Len(t, placements.Items, counts.Placements)
	assert.Equal(t, farid.Id, subject(placements.Items[0]).Id)
	assert.Equal(t, startDate, placements.Items[0].StartDate.MustGet().Format(time.DateOnly))

	moved := list(token, "category:interview")
	require.Len(t, moved.Items, counts.Categories["interview"])
	assert.Equal(t, nurul.Id, subject(moved.Items[0]).Id)

	t.Run("newest first", func(t *testing.T) {
		for i := 1; i < len(cvs.Items); i++ {
			assert.False(t, cvs.Items[i].At.After(cvs.Items[i-1].At))
		}
	})

	t.Run("only your own unless you may see the team's", func(t *testing.T) {
		res := a.request(http.MethodGet, "/v1/reports/activity/items"+today+"&activity=calls&userId="+owner.ID, token, nil)
		assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
		assert.Equal(t, calls.Items, a.activityItems(owner.Token, today+"&activity=calls&userId="+recruiter.ID).Items)
		assert.Len(t, a.activityItems(owner.Token, today+"&activity=calls").Items, counts.Calls, "everyone's: the owner made none")
		assert.Empty(t, a.activityItems(owner.Token, today+"&activity=calls&userId="+owner.ID).Items)
	})

	t.Run("an activity that is not one is refused", func(t *testing.T) {
		for _, bad := range []string{"category:nope", "emails"} {
			res := a.request(http.MethodGet, "/v1/reports/activity/items"+today+"&activity="+url.QueryEscape(bad), token, nil)
			assert.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", bad, res.Body)
		}
	})

	t.Run("records your role may not read are not named", func(t *testing.T) {
		var reportsOnly []api.Permission // a role that may read reports, not candidates, contacts, companies or jobs
		for _, perm := range authz.PermissionsForRole(api.RoleRecruiter) {
			switch perm {
			case api.PermissionCandidatesRead, api.PermissionContactsRead, api.PermissionCompaniesRead, api.PermissionJobsRead:
			default:
				reportsOnly = append(reportsOnly, perm)
			}
		}
		require.Contains(t, reportsOnly, api.PermissionReportsRead)
		other := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
		boss, rec := other.Users[api.RoleOwner].Token, other.Users[api.RoleRecruiter].Token
		siti := a.createCandidate(rec, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
		res := a.request(http.MethodPost, "/v1/notes", rec, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "call", "body": "Called"})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		a.setRole(boss, "recruiter", map[string]any{"version": 0, "permissions": reportsOnly, "candidateScope": "all", "jobCandidates": true}, http.StatusOK)
		items := a.activityItems(rec, today+"&activity=calls").Items
		require.Len(t, items, 1, "still counted")
		assert.True(t, items[0].Subject.IsNull(), "but not named")
	})

	t.Run("a candidate you may no longer see is not named", func(t *testing.T) {
		res := a.request(http.MethodPut, "/v1/candidates/"+farid.Id+"/owner", owner.Token, map[string]any{"ownerId": owner.ID})
		require.Equal(t, http.StatusNoContent, res.Status, "%s", res.Body)
		a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
		now := a.activity(token, today).Rows[0].Done
		for activity, n := range map[string]int{"calls": now.Calls, "cvsSent": now.CvsSent, "interviews": now.Interviews,
			"placements": now.Placements, "category:interview": now.Categories["interview"]} {
			items := list(token, activity).Items
			assert.Len(t, items, n, "%s: still as many as the number says", activity)
			for _, it := range items {
				if it.Subject.IsSpecified() && !it.Subject.IsNull() {
					assert.NotEqual(t, farid.Id, subject(it).Id, "%s: Farid is not named", activity)
				}
			}
		}
		assert.Positive(t, now.CvsSent, "his CV emailed is still theirs to count")
	})
}
