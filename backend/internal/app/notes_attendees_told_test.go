package app_test

// A colleague listed as having joined a client meeting or an internal
// interview (1.296.0) is told in their bell and the morning email, by whoever
// listed them, once: a later change of the meeting does not tell them again.

import (
	"net/http"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// mustSetAttendees changes who joined a note and returns it.
func (a *testApp) mustSetAttendees(token, noteID string, ids ...string) api.Note {
	a.t.Helper()
	res := a.setAttendees(token, noteID, append([]string{}, ids...))
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var n api.Note
	res.JSON(&n)
	return n
}

// lookAtBell opens the bell: what is in it is no longer new.
func (a *testApp) lookAtBell(token string) {
	a.t.Helper()
	asOf := a.notifications(token).AsOf
	require.Equal(a.t, http.StatusNoContent, a.request(http.MethodPost, "/v1/notifications/seen", token, map[string]any{"upTo": asOf}).Status)
}

func TestColleaguesListedOnAClientMeetingAreToldOnce(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	company := a.createCompany(owner.Token, map[string]any{"name": "Maju Foods Berhad"})
	hr := a.createContact(owner.Token, map[string]any{"companyId": company.Id, "firstName": "Wei", "lastName": "Ling"})
	meeting := a.mustNote(recruiter.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting",
		"body": "Agenda: the brief\nNext steps: send   two profiles", "attendees": []string{sourcer.ID}})

	bell := mentionsIn(a, sourcer.Token)
	require.Len(t, bell, 1)
	assert.Equal(t, "Test recruiter tagged you on a client meeting with Wei Ling", bell[0].Title)
	assert.Equal(t, "Agenda: the brief Next steps: send two profiles", bell[0].Detail)
	assert.Equal(t, "#/contacts/"+hr.Id+"?tab=activity&note="+meeting.Id, bell[0].Href, "opens the meeting")
	assert.True(t, bell[0].New)
	for _, who := range []testutil.User{owner, admin, recruiter} {
		assert.Empty(t, mentionsIn(a, who.Token), "nobody else, nor its writer")
	}

	// An admin adds themselves and the owner, before the sourcer: only the owner is told, by the admin.
	a.lookAtBell(sourcer.Token)
	changed := a.mustSetAttendees(admin.Token, meeting.Id, admin.ID, owner.ID, sourcer.ID)
	assert.Equal(t, []string{admin.ID, owner.ID, sourcer.ID}, attendeeIDs(changed), "in the order listed")
	told := mentionsIn(a, owner.Token)
	require.Len(t, told, 1)
	assert.Equal(t, "Test admin tagged you on a client meeting with Wei Ling", told[0].Title, "who added them, not its writer")
	assert.Empty(t, mentionsIn(a, admin.Token), "they listed themselves")

	// Nor is anyone on it told again when its words change with who joined.
	a.lookAtBell(owner.Token)
	edited := a.mustEdit(recruiter.Token, changed, map[string]any{"body": "Agenda: the brief, final", "attendees": []string{owner.ID, sourcer.ID}})
	assert.Equal(t, []string{owner.ID, sourcer.ID}, attendeeIDs(edited))
	for who, before := range map[testutil.User]api.Notification{sourcer: bell[0], owner: told[0]} {
		again := mentionsIn(a, who.Token)
		require.Len(t, again, 1)
		assert.False(t, again[0].New, "told once")
		assert.True(t, before.At.Equal(again[0].At), "when they were listed: %s, %s", before.At, again[0].At)
		assert.Equal(t, before.Title, again[0].Title)
		assert.Equal(t, "Agenda: the brief, final", again[0].Detail, "what it says now")
	}

	// Taken off: nothing to tell. Listed again: told again, by whoever did.
	a.mustSetAttendees(recruiter.Token, meeting.Id, owner.ID)
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	a.mustSetAttendees(admin.Token, meeting.Id, owner.ID, sourcer.ID)
	bell = mentionsIn(a, sourcer.Token)
	require.Len(t, bell, 1)
	assert.True(t, bell[0].New)
	assert.Equal(t, "Test admin tagged you on a client meeting with Wei Ling", bell[0].Title)

	// Listed before 1.296.0 (nobody kept by whom): not told of old meetings.
	todaySQL(t, `UPDATE note_attendee SET added_by = NULL, added_by_name = NULL WHERE note_id = $1 AND user_id = $2`, meeting.Id, sourcer.ID)
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	assert.Len(t, mentionsIn(a, owner.Token), 1)

	// The meeting deleted: so is what they were told.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+meeting.Id, recruiter.Token, nil).Status)
	assert.Empty(t, mentionsIn(a, owner.Token))
}

func TestColleaguesListedOnAnInternalInterviewAreTold(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	siti := a.createCandidate(sourcer.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	interview := func(token string, more map[string]any) api.Note {
		body := map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "internal_interview", "body": "Strengths: SAP FICO"}
		for k, v := range more {
			body[k] = v
		}
		return a.mustNote(token, body)
	}
	first := interview(sourcer.Token, map[string]any{"attendees": []string{recruiter.ID}})
	bell := mentionsIn(a, recruiter.Token)
	require.Len(t, bell, 1)
	assert.Equal(t, "Test sourcer tagged you on an internal interview with Siti Aminah", bell[0].Title)
	assert.Equal(t, "Strengths: SAP FICO", bell[0].Detail)
	assert.Equal(t, "#/candidates/"+siti.Id+"?tab=activity&note="+first.Id, bell[0].Href)
	assert.NotContains(t, todayKinds(a.today(recruiter.Token, "")), api.TodayKindMention, "they were there: nothing for them to do on Today")

	// Tagged with @ in the same note as well: told once, of the tag. Tagged later: told of that too.
	both := interview(owner.Token, map[string]any{"body": "@Test recruiter call her back", "attendees": []string{recruiter.ID}, "mentions": []string{recruiter.ID}})
	bell = mentionsIn(a, recruiter.Token)
	require.Len(t, bell, 2)
	assert.Equal(t, "Test owner mentioned you in a note on Siti Aminah", bell[0].Title, "newest first")
	assert.Equal(t, "mention:"+both.Id, bell[0].Id)
	assert.Contains(t, todayKinds(a.today(recruiter.Token, "")), api.TodayKindMention, "a tag with @ is")
	a.mustEdit(owner.Token, first, map[string]any{"body": "Strengths: SAP FICO. @Test recruiter call her back", "mentions": []string{recruiter.ID}})
	bell = mentionsIn(a, recruiter.Token)
	require.Len(t, bell, 2)
	assert.Equal(t, "mention:"+first.Id, bell[0].Id, "the tag tells them already")
	a.mustSetAttendees(owner.Token, both.Id)
	a.mustSetAttendees(owner.Token, both.Id, recruiter.ID)
	bell = mentionsIn(a, recruiter.Token)
	require.Len(t, bell, 3, "listed after they were tagged: told of both")
	assert.Equal(t, "mention:"+both.Id+":joined", bell[0].Id)

	// A sensitive interview's words are not in the bell.
	interview(recruiter.Token, map[string]any{"body": "Wants 15k", "sensitive": true, "attendees": []string{owner.ID}})
	mine := mentionsIn(a, owner.Token)
	require.Len(t, mine, 1)
	assert.Equal(t, "Test recruiter tagged you on an internal interview with Siti Aminah", mine[0].Title)
	assert.Equal(t, "A sensitive note: open it to read it", mine[0].Detail)

	// Turned off with the notes that tag them; and a candidate they no longer see is not in their bell.
	res := a.request(http.MethodPut, "/v1/notifications/settings", owner.Token, map[string]any{"morningEmail": false, "mutedKinds": []string{"mention"}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, mentionsIn(a, owner.Token))
	a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	assert.Empty(t, mentionsIn(a, recruiter.Token))
}

func TestTheMorningEmailTellsOfAMeetingYouAreListedOnWithoutItsWords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	res := a.request(http.MethodPut, "/v1/notifications/settings", sourcer.Token, map[string]any{"morningEmail": true, "mutedKinds": []string{}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti"})
	a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "internal_interview",
		"body": "Ready to start in a month", "attendees": []string{sourcer.ID}})

	digestDueNow(t, a, tenant.ID)
	msgs := mailServer.To("sourcer." + tenant.ID + "@test.local")
	require.Len(t, msgs, 1)
	data := strings.ReplaceAll(msgs[0].Data, "=\r\n", "")
	assert.Contains(t, data, "Notes and meetings that tag you")
	assert.Contains(t, data, "Test recruiter tagged you on an internal interview with Siti")
	assert.NotContains(t, data, "start in a month", "its words stay in HyPlug")
}
