package app_test

// Editing a note never moves the dashboard's or reports' counts (the
// owner's "after editing it shouldn't increase the kpi count"): a call
// counts once, on the day it was logged, for who it counted for; only who
// joined a client meeting moves its credit, as before. Tagging someone in
// an edit tells them once; whoever was tagged already is not told again.

import (
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func TestEditingCallsAndMeetingsLeavesTheCountsAsTheyWere(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	siti := a.createCandidate(admin.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	company := a.createCompany(admin.Token, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	hr := a.createContact(admin.Token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman"})

	call := a.mustNote(admin.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "call", "body": "Called about the SAP role"})
	update := a.mustNote(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "update_call", "body": "Status: shortlist sent"})
	meeting := a.mustNote(admin.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting",
		"body": "Agenda: next year's hiring plan", "attendees": []string{recruiter.ID}})

	day := time.Now().In(a.deps.Config.TimeZone).Format(time.DateOnly)
	today := "?day=" + day
	span := "?grain=month&from=" + day + "&to=" + day
	counts := func() (api.ActivityCounts, api.ActivityCounts, api.ActivityCounts, int, int, int) {
		team := a.activity(owner.Token, today)
		total := a.performance(owner.Token, span).Total
		return rowOf(t, team, admin.ID).Done, rowOf(t, team, recruiter.ID).Done, rowOf(t, team, sourcer.ID).Done,
			total.Calls, total.ClientCalls, total.ClientMeetings
	}
	adminBefore, recruiterBefore, sourcerBefore, calls, clientCalls, meetings := counts()
	require.Equal(t, 1, adminBefore.Calls)
	require.Equal(t, 1, adminBefore.ClientCalls)
	require.Equal(t, 1, adminBefore.ClientMeetings)
	require.Equal(t, 1, recruiterBefore.ClientMeetings)
	require.Equal(t, 0, sourcerBefore.ClientMeetings)
	require.Equal(t, []int{1, 1, 1}, []int{calls, clientCalls, meetings})
	items := len(a.activityItems(owner.Token, today+"&activity=calls").Items)

	// Each edited several times, by its writer and by an owner.
	for i, token := range []string{admin.Token, owner.Token, admin.Token} {
		call = a.mustEdit(token, call, map[string]any{"body": "Called about the SAP role; edit " + string(rune('a'+i))})
		update = a.mustEdit(token, update, map[string]any{"body": "Status: shortlist sent; edit " + string(rune('a'+i))})
		meeting = a.mustEdit(token, meeting, map[string]any{"body": "Agenda: hiring plan; edit " + string(rune('a'+i)), "attendees": []string{recruiter.ID}})
	}
	assert.Equal(t, 4, call.Version)
	adminNow, recruiterNow, sourcerNow, callsNow, clientCallsNow, meetingsNow := counts()
	assert.Equal(t, adminBefore, adminNow, "the writer's counts stay")
	assert.Equal(t, recruiterBefore, recruiterNow, "who joined: credited once still")
	assert.Equal(t, sourcerBefore, sourcerNow)
	assert.Equal(t, []int{1, 1, 1}, []int{callsNow, clientCallsNow, meetingsNow}, "the team's totals stay")
	assert.Len(t, a.activityItems(owner.Token, today+"&activity=calls").Items, items, "the list behind the number too")
	assert.Equal(t, 1, a.activity(admin.Token, today).Rows[0].Done.Calls, "on the writer's own dashboard")

	// Changing who joined in an edit moves the meeting's credit, and only that.
	meeting = a.mustEdit(admin.Token, meeting, map[string]any{"body": "Agenda: hiring plan, final", "attendees": []string{sourcer.ID}})
	assert.Equal(t, []string{sourcer.ID}, attendeeIDs(meeting))
	adminNow, recruiterNow, sourcerNow, callsNow, clientCallsNow, meetingsNow = counts()
	assert.Equal(t, adminBefore, adminNow)
	assert.Equal(t, 0, recruiterNow.ClientMeetings, "taken off: no longer credited")
	assert.Equal(t, 1, sourcerNow.ClientMeetings, "added: credited")
	assert.Equal(t, []int{1, 1, 1}, []int{callsNow, clientCallsNow, meetingsNow}, "the team's meeting still counts once")
	assert.Equal(t, 1, a.performance(owner.Token, span+"&user="+sourcer.ID).Total.ClientMeetings)
	assert.Zero(t, a.performance(recruiter.Token, span).Total.ClientMeetings)
	assert.Len(t, a.notesOn(owner.Token, "contact", hr.Id), 2, "no note added by editing")

	var activity api.ActivityList
	a.request(http.MethodGet, "/v1/activity?entityType=contact&entityId="+hr.Id, owner.Token, nil).JSON(&activity)
	last := activity.Items[0]
	require.Equal(t, "note.updated", last.Action)
	assert.Equal(t, []any{"body", "attendees"}, last.Changes["changed"])
	assert.Equal(t, []any{sourcer.ID}, last.Changes["added"], "who joined, by id")
	assert.Equal(t, []any{recruiter.ID}, last.Changes["removed"])
}

func TestTaggingSomeoneInAnEditTellsThemOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter]
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id,
		"body": "@Test sourcer please call her", "mentions": []string{sourcer.ID}})
	seen := func(token string) {
		list := a.notifications(token)
		require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/notifications/seen", token, map[string]any{"upTo": list.AsOf}).Status)
	}
	seen(sourcer.Token)
	seen(owner.Token) // the owner looked at the bell after the note was written: a tag made later is still new to them
	require.Len(t, mentionsIn(a, sourcer.Token), 1)
	assert.False(t, mentionsIn(a, sourcer.Token)[0].New)

	// The owner is tagged in an edit; the sourcer stays tagged.
	time.Sleep(10 * time.Millisecond)
	n = a.mustEdit(recruiter.Token, n, map[string]any{"body": "@Test sourcer please call her, @Test owner FYI", "mentions": []string{sourcer.ID, owner.ID}})
	assert.Equal(t, []api.NoteMention{{Id: sourcer.ID, Name: "Test sourcer"}, {Id: owner.ID, Name: "Test owner"}}, n.Mentions)
	bell := mentionsIn(a, owner.Token)
	require.Len(t, bell, 1, "newly tagged: told")
	assert.True(t, bell[0].New)
	assert.Equal(t, "@Test sourcer please call her, @Test owner FYI", bell[0].Detail)
	again := mentionsIn(a, sourcer.Token)
	require.Len(t, again, 1, "tagged before: one item still")
	assert.False(t, again[0].New, "not told again")

	// Editing again (the words only) tells no one again.
	seen(owner.Token)
	n = a.mustEdit(recruiter.Token, n, map[string]any{"body": "@Test sourcer please call her today, @Test owner FYI"})
	assert.False(t, mentionsIn(a, owner.Token)[0].New)
	assert.Len(t, n.Mentions, 2, "the tags stay when not sent")

	// Taken out: no longer tagged, gone from their bell.
	n = a.mustEdit(recruiter.Token, n, map[string]any{"body": "@Test owner FYI", "mentions": []string{owner.ID}})
	assert.Equal(t, []api.NoteMention{{Id: owner.ID, Name: "Test owner"}}, n.Mentions)
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	assert.Len(t, mentionsIn(a, owner.Token), 1)

	// Only active teammates who may read it, as when writing one.
	for _, id := range []string{other.ID, "usr_01jbz6w0m0k8q9x2r3s4t5v6w7"} {
		res := a.editNote(recruiter.Token, n.Id, map[string]any{"version": n.Version, "body": "x", "mentions": []string{id}})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{"mentions"}, fieldNames(t, res.Error()))
	}
	assert.Equal(t, "@Test owner FYI", a.notesOn(admin.Token, "candidate", siti.Id)[0].Body, "a refused edit changes nothing")

	var activity api.ActivityList
	a.request(http.MethodGet, "/v1/activity?entityType=candidate&entityId="+siti.Id, owner.Token, nil).JSON(&activity)
	require.Equal(t, "note.updated", activity.Items[0].Action)
	assert.Equal(t, []any{"body", "mentions"}, activity.Items[0].Changes["changed"])
	assert.Equal(t, []any{sourcer.ID}, activity.Items[0].Changes["untagged"], "by id")
	assert.NotContains(t, activity.Items[0].Changes, "body")
}

// An owner who tags people in an edit of a note someone else wrote is named
// in their bell as who tagged them; the writer, tagged by the owner, is not
// told they tagged themselves.
func TestATagAddedInAnEditNamesWhoTagged(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleAdmin)
	owner, recruiter, admin := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id,
		"body": "@Test admin please call her", "mentions": []string{admin.ID}})

	a.mustEdit(owner.Token, n, map[string]any{"body": "@Test admin please call her, @Test recruiter and @Test owner FYI",
		"mentions": []string{admin.ID, recruiter.ID, owner.ID}})
	writer := mentionsIn(a, recruiter.Token)
	require.Len(t, writer, 1)
	assert.Equal(t, "Test owner mentioned you in a note on Siti Aminah", writer[0].Title, "the owner tagged the writer")
	mine := mentionsIn(a, owner.Token)
	require.Len(t, mine, 1)
	assert.Equal(t, "You tagged yourself in a note on Siti Aminah", mine[0].Title)
	before := mentionsIn(a, admin.Token)
	require.Len(t, before, 1)
	assert.Equal(t, "Test recruiter mentioned you in a note on Siti Aminah", before[0].Title, "tagged by the writer, before the edit")
}
