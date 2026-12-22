package app_test

// Who else joined a client meeting or an internal interview (1.155.0): each
// is credited with it on their dashboard, in the performance report and in
// the lists behind the numbers, as its writer is, so no one keys it in twice;
// a team's numbers count it once. Only those kinds of note have them, at most
// ten, each an active teammate who may read the note; its writer (or an owner
// or admin) can change them, and the record's Activity says so.

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) setAttendees(token, noteID string, ids []string) *response {
	a.t.Helper()
	return a.request(http.MethodPut, "/v1/notes/"+noteID+"/attendees", token, map[string]any{"attendees": ids})
}

func attendeeIDs(n api.Note) []string {
	out := []string{}
	for _, m := range n.Attendees {
		out = append(out, m.Id)
	}
	return out
}

func TestEveryoneWhoJoinedAMeetingIsCreditedOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	company := a.createCompany(admin.Token, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	hr := a.createContact(admin.Token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman"})

	// The admin writes the meeting; the recruiter and the sourcer joined (the
	// admin listed too: credited once, as its writer).
	res := a.noteWith(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting",
		"body": "Agenda: next year's hiring plan", "attendees": []string{recruiter.ID, sourcer.ID, admin.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var meeting api.Note
	res.JSON(&meeting)
	assert.Equal(t, []api.NoteMention{{Id: recruiter.ID, Name: "Test recruiter"}, {Id: sourcer.ID, Name: "Test sourcer"}}, meeting.Attendees,
		"in the order picked, without the writer")
	var list api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=contact&subjectId="+hr.Id, recruiter.Token, nil).JSON(&list)
	require.Len(t, list.Items, 1)
	assert.Equal(t, meeting.Attendees, list.Items[0].Attendees, "the saved note says who joined")

	today := "?day=" + time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
	team := a.activity(owner.Token, today)
	for _, who := range []string{admin.ID, recruiter.ID, sourcer.ID} {
		assert.Equal(t, 1, rowOf(t, team, who).Done.ClientMeetings, "%s is credited with the meeting", who)
	}
	assert.Equal(t, 0, rowOf(t, team, owner.ID).Done.ClientMeetings)
	assert.Equal(t, []api.SharedActivity{{Activity: api.SharedActivityActivityClientMeetings, UserIds: []string{admin.ID, recruiter.ID, sourcer.ID}}}, team.Shared,
		"so a team's total counts it once")
	mine := a.activity(recruiter.Token, today)
	require.Len(t, mine.Rows, 1)
	assert.Equal(t, 1, mine.Rows[0].Done.ClientMeetings, "on the recruiter's own dashboard, without keying it in again")
	assert.Empty(t, mine.Shared, "only for who sees the team's numbers")

	// The lists behind the numbers: the recruiter's has it, with who else joined; everyone's has it once.
	items := a.activityItems(recruiter.Token, today+"&activity=clientMeetings")
	require.Len(t, items.Items, 1)
	assert.Equal(t, recruiter.ID, items.Items[0].By.MustGet().Id)
	assert.Equal(t, []api.ActivityPerson{{Id: admin.ID, Name: "Test admin"}, {Id: sourcer.ID, Name: "Test sourcer"}}, items.Items[0].With)
	everyone := a.activityItems(owner.Token, today+"&activity=clientMeetings")
	require.Len(t, everyone.Items, 1, "the team's list: once")
	assert.Equal(t, admin.ID, everyone.Items[0].By.MustGet().Id, "under its writer")

	// The performance report: once for the team, once for two of them together, once each on their own.
	day := time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
	span := "?grain=month&from=" + day + "&to=" + day
	assert.Equal(t, 1, a.performance(owner.Token, span).Total.ClientMeetings, "the team's total: once, not three times")
	assert.Equal(t, 1, a.performance(owner.Token, span+"&user="+recruiter.ID+"&user="+sourcer.ID).Total.ClientMeetings, "two who joined, together: once")
	assert.Equal(t, 1, a.performance(recruiter.Token, span).Total.ClientMeetings, "the recruiter's own")
	perfItems := a.performanceItems(owner.Token, span+"&metric=clientMeetings")
	assert.Equal(t, 1, perfItems.Total)
	require.Len(t, perfItems.Items, 1)

	// Changing who joined moves the credit: the writer may, an owner may, someone who only joined may not.
	res = a.setAttendees(sourcer.Token, meeting.Id, []string{})
	assert.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	res = a.setAttendees(admin.Token, meeting.Id, []string{owner.ID, recruiter.ID})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var changed api.Note
	res.JSON(&changed)
	assert.Equal(t, []string{owner.ID, recruiter.ID}, attendeeIDs(changed))
	team = a.activity(owner.Token, today)
	assert.Equal(t, 0, rowOf(t, team, sourcer.ID).Done.ClientMeetings, "taken off: no longer credited")
	assert.Equal(t, 1, rowOf(t, team, owner.ID).Done.ClientMeetings, "added: credited")
	assert.Equal(t, 1, rowOf(t, team, recruiter.ID).Done.ClientMeetings)
	assert.Equal(t, 1, a.performance(owner.Token, span).Total.ClientMeetings)
	var activity api.ActivityList
	a.request(http.MethodGet, "/v1/activity?entityType=contact&entityId="+hr.Id, owner.Token, nil).JSON(&activity)
	var entry *api.ActivityEntry
	for i, e := range activity.Items {
		if e.Action == "note.attendees_changed" {
			entry = &activity.Items[i]
		}
	}
	require.NotNil(t, entry, "the change is in the record's Activity")
	assert.Equal(t, "Test admin", entry.ActorName)
	assert.Equal(t, []any{owner.ID}, entry.Changes["added"], "by id")
	assert.Equal(t, []any{sourcer.ID}, entry.Changes["removed"])
	assert.NotContains(t, fmt.Sprint(entry.Changes), "Agenda", "never the note's words")
	res = a.setAttendees(owner.Token, meeting.Id, []string{})
	require.Equal(t, http.StatusOK, res.Status, "an owner may (notes.any:update): %s", res.Body)
	assert.Equal(t, 0, rowOf(t, a.activity(owner.Token, today), recruiter.ID).Done.ClientMeetings)

	// Only a client meeting or an internal interview has people who joined it.
	res = a.noteWith(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "bd_call", "body": "Hiring needs", "attendees": []string{recruiter.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"attendees"}, fieldNames(t, res.Error()))
	res = a.noteWith(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "bd_call", "body": "Hiring needs"})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var call api.Note
	res.JSON(&call)
	res = a.setAttendees(admin.Token, call.Id, []string{recruiter.ID})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"attendees"}, fieldNames(t, res.Error()))
	assert.Equal(t, http.StatusNotFound, a.setAttendees(admin.Token, "note_01jbz6w0m0k8q9x2r3s4t5v6w7", []string{}).Status)

	// At most ten; only active teammates (not someone of another company, nor an unknown id).
	eleven := make([]string, 11)
	for i := range eleven {
		eleven[i] = fmt.Sprintf("usr_01jbz6w0m0k8q9x2r3s4t5v6%02d", i)
	}
	res = a.noteWith(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting", "body": "Big meeting", "attendees": eleven})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeVALIDATIONFAILED, res.Error().Error.Code)
	elsewhere := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter]
	for _, id := range []string{elsewhere.ID, "usr_01jbz6w0m0k8q9x2r3s4t5v6w7"} {
		res = a.noteWith(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting", "body": "x", "attendees": []string{id}})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{"attendees"}, fieldNames(t, res.Error()))
	}
}

func TestOnlyTeammatesWhoSeeTheCandidateCanJoinAnInterview(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	theirs := a.createCandidate(sourcer.Token, map[string]any{"firstName": "Daniel", "lastName": "Tan"})

	// The recruiter sees only their own candidates: they cannot have joined an interview of this one.
	a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	res := a.noteWith(sourcer.Token, map[string]any{"subjectType": "candidate", "subjectId": theirs.Id, "kind": "internal_interview",
		"body": "Strong on data pipelines", "attendees": []string{recruiter.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"attendees"}, fieldNames(t, res.Error()))
	assert.Contains(t, string(res.Body), "Test recruiter cannot see this candidate")

	// A sensitive interview: only who may read sensitive notes can have joined it, and
	// the database hides who joined it from who may not read it (and from other companies).
	res = a.noteWith(owner.Token, map[string]any{"subjectType": "candidate", "subjectId": theirs.Id, "kind": "internal_interview",
		"body": "Second round, salary talk", "sensitive": true, "attendees": []string{sourcer.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "Test sourcer cannot read sensitive notes")
	res = a.noteWith(owner.Token, map[string]any{"subjectType": "candidate", "subjectId": theirs.Id, "kind": "internal_interview",
		"body": "Second round, salary talk", "sensitive": true, "attendees": []string{admin.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	count := func(p authz.Principal) int {
		var n int
		require.NoError(t, database.InTx(context.Background(), testutil.Current.App, p, func(tx pgx.Tx) error {
			return tx.QueryRow(context.Background(), "SELECT count(*) FROM note_attendee WHERE user_id = $1", admin.ID).Scan(&n)
		}))
		return n
	}
	assert.Equal(t, 1, count(authz.NewPrincipal(tenant.ID, owner.ID, "", "", api.RoleOwner)))
	assert.Zero(t, count(authz.NewPrincipal(tenant.ID, sourcer.ID, "", "", api.RoleSourcer)), "the sourcer may not read the note, nor who joined it")
	other := testutil.Current.NewTenant(t, api.RoleOwner)
	assert.Zero(t, count(authz.NewPrincipal(other.ID, other.Users[api.RoleOwner].ID, "", "", api.RoleOwner)), "another company sees none of it")
}

// Someone listed on a meeting who has since left (or lost access) keeps the
// credit for it, and the note can still be changed: only those added are
// checked. Changing only the order is in the record's Activity; sending the
// same list again changes nothing and records nothing.
func TestWhoJoinedCanBeChangedAfterSomeoneListedHasLeft(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	company := a.createCompany(admin.Token, map[string]any{"name": "Seri Mutiara Sdn Bhd"})
	hr := a.createContact(admin.Token, map[string]any{"companyId": company.Id, "firstName": "Farid", "lastName": "Hassan"})
	res := a.noteWith(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting",
		"body": "Quarterly review", "attendees": []string{sourcer.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var meeting api.Note
	res.JSON(&meeting)

	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/team/"+sourcer.ID, owner.Token, map[string]any{"active": false}).Status)
	res = a.setAttendees(admin.Token, meeting.Id, []string{sourcer.ID, recruiter.ID})
	require.Equal(t, http.StatusOK, res.Status, "the sourcer was listed before: not checked again: %s", res.Body)
	var changed api.Note
	res.JSON(&changed)
	assert.Equal(t, []api.NoteMention{{Id: sourcer.ID, Name: "Test sourcer"}, {Id: recruiter.ID, Name: "Test recruiter"}}, changed.Attendees)
	today := "?day=" + time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
	team := a.activity(owner.Token, today)
	assert.Equal(t, 1, rowOf(t, team, sourcer.ID).Done.ClientMeetings, "still credited")
	assert.Equal(t, 1, rowOf(t, team, recruiter.ID).Done.ClientMeetings)
	res = a.setAttendees(admin.Token, meeting.Id, []string{owner.ID})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res = a.setAttendees(admin.Token, meeting.Id, []string{owner.ID, sourcer.ID})
	require.Equal(t, http.StatusBadRequest, res.Status, "taken off, then added again: checked as anyone added is: %s", res.Body)
	assert.Contains(t, string(res.Body), "is not an active teammate")

	changes := func() []map[string]any {
		var activity api.ActivityList
		a.request(http.MethodGet, "/v1/activity?entityType=contact&entityId="+hr.Id, owner.Token, nil).JSON(&activity)
		out := []map[string]any{}
		for _, e := range activity.Items {
			if e.Action == "note.attendees_changed" {
				out = append(out, e.Changes)
			}
		}
		return out
	}
	require.Equal(t, http.StatusOK, a.setAttendees(admin.Token, meeting.Id, []string{owner.ID, recruiter.ID}).Status)
	n := len(changes())
	res = a.setAttendees(admin.Token, meeting.Id, []string{recruiter.ID, owner.ID})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&changed)
	assert.Equal(t, []string{recruiter.ID, owner.ID}, attendeeIDs(changed), "the new order is kept")
	require.Len(t, changes(), n+1, "a change of order is in the Activity")
	assert.Contains(t, fmt.Sprint(changes()), "to:["+recruiter.ID+" "+owner.ID+"]")
	res = a.setAttendees(admin.Token, meeting.Id, []string{recruiter.ID, owner.ID})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&changed)
	assert.Equal(t, []string{recruiter.ID, owner.ID}, attendeeIDs(changed))
	assert.Len(t, changes(), n+1, "the same list again: nothing recorded")
}
