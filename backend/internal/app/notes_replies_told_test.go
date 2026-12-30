package app_test

// Who is told of a reply under a note (1.305.0): everyone in the note's
// conversation (who wrote it, is tagged in it, joined the meeting it is about
// or replied before), in one line of their bell for each note until they
// reply themselves; a reply that tags someone tells them as a tag in a note
// does, on their Today list too.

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

func repliesIn(a *testApp, token string) []api.Notification {
	return kindsOf(a.notifications(token), api.NotificationKindNoteReply)
}

// toldOf is the bell's lines about replies, newest first.
func toldOf(a *testApp, token string) []string {
	out := []string{}
	for _, it := range repliesIn(a, token) {
		out = append(out, it.Title)
	}
	return out
}

func TestEveryoneInANotesConversationIsToldOfAReply(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleSourcer, api.RoleHiringManager, api.RoleViewer)
	owner, admin, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	manager, viewer := tenant.Users[api.RoleHiringManager], tenant.Users[api.RoleViewer]
	company := a.createCompany(owner.Token, map[string]any{"name": "Maju Foods Bhd"})
	hr := a.createContact(owner.Token, map[string]any{"companyId": company.Id, "firstName": "Mei", "lastName": "Tan"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "contact", "subjectId": hr.Id, "kind": "client_meeting", "body": "@Test viewer Agenda: the brief",
		"attendees": []string{admin.ID}, "mentions": []string{viewer.ID}})

	first := a.mustReply(sourcer.Token, n.Id, "I can   send\ntwo profiles.")
	mine := repliesIn(a, recruiter.Token)
	require.Len(t, mine, 1)
	assert.Equal(t, "Test sourcer replied to your note on Mei Tan", mine[0].Title)
	assert.Equal(t, "I can send two profiles.", mine[0].Detail)
	assert.Equal(t, "#/contacts/"+hr.Id+"?tab=activity&note="+n.Id+"&reply="+first.Id, mine[0].Href, "opens the note at the reply")
	assert.True(t, mine[0].New)
	assert.Equal(t, []string{"Test sourcer replied to a note on Mei Tan"}, toldOf(a, admin.Token), "who joined the meeting")
	assert.Equal(t, []string{"Test sourcer replied to a note on Mei Tan"}, toldOf(a, viewer.Token), "who is tagged in it")
	assert.Empty(t, toldOf(a, sourcer.Token), "never who replied")
	assert.Empty(t, toldOf(a, owner.Token), "nor anyone else")
	assert.Empty(t, toldOf(a, manager.Token))

	// Who replied before is in the conversation from then on, and what was
	// said before they were is no news to them.
	a.mustReply(owner.Token, n.Id, "Send three.")
	assert.Equal(t, []string{"Test owner replied to a note on Mei Tan"}, toldOf(a, sourcer.Token))
	assert.Empty(t, toldOf(a, owner.Token))
	assert.Equal(t, []string{"Test owner and Test sourcer replied to your note on Mei Tan"}, toldOf(a, recruiter.Token), "one line a note")
	assert.Equal(t, "Send three.", repliesIn(a, recruiter.Token)[0].Detail, "the newest's words")

	// Looked at, it is no longer new; another reply is.
	a.lookAtBell(recruiter.Token)
	assert.False(t, repliesIn(a, recruiter.Token)[0].New)
	a.mustReply(admin.Token, n.Id, "And a fourth.")
	it := repliesIn(a, recruiter.Token)
	require.Len(t, it, 1)
	assert.Equal(t, "Test admin and 2 others replied to your note on Mei Tan", it[0].Title)
	assert.True(t, it[0].New)

	// Their own reply answers them all, for them alone.
	a.mustReply(recruiter.Token, n.Id, "Agreed, four it is.")
	assert.Empty(t, toldOf(a, recruiter.Token))
	assert.Equal(t, []string{"Test recruiter and Test admin replied to a note on Mei Tan"}, toldOf(a, owner.Token), "those since their own")
	last := a.mustReply(sourcer.Token, n.Id, "Sent.")
	assert.Equal(t, []string{"Test sourcer replied to your note on Mei Tan"}, toldOf(a, recruiter.Token), "only what came since")

	// A reply taken back is told no longer; nor any once the note is gone.
	require.Equal(t, http.StatusNoContent, a.deleteReply(sourcer.Token, n.Id, last.Id).Status)
	assert.Empty(t, toldOf(a, recruiter.Token))
	require.NotEmpty(t, toldOf(a, admin.Token))
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+n.Id, recruiter.Token, nil).Status)
	assert.Empty(t, toldOf(a, admin.Token))
}

func TestATagInAReplyTellsThemAsATagInANoteDoes(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})

	r := a.mustReply(owner.Token, n.Id, "@Test sourcer @Test recruiter please send her the brief.", sourcer.ID, recruiter.ID)
	assert.ElementsMatch(t, []api.NoteMention{{Id: sourcer.ID, Name: "Test sourcer"}, {Id: recruiter.ID, Name: "Test recruiter"}}, r.Mentions)
	assert.ElementsMatch(t, r.Mentions, a.repliesOn(owner.Token, "candidate", dana.Id, n.Id)[0].Mentions)
	assert.Equal(t, []any{sourcer.ID, recruiter.ID}, auditChanges(t, dana.Id, "note.reply_created")[0]["mentions"])
	for _, who := range []testutil.User{sourcer, recruiter} {
		bell := mentionsIn(a, who.Token)
		require.Len(t, bell, 1)
		assert.Equal(t, "Test owner mentioned you in a reply on Dana Lim", bell[0].Title)
		assert.Equal(t, "@Test sourcer @Test recruiter please send her the brief.", bell[0].Detail)
		assert.Equal(t, "#/candidates/"+dana.Id+"?tab=activity&note="+n.Id+"&reply="+r.Id, bell[0].Href)
		assert.Empty(t, toldOf(a, who.Token), "said once, not as a reply too")
	}

	// Changed to tag someone else: they are told, and who is no longer tagged is not.
	res := a.editReply(owner.Token, n.Id, r.Id, map[string]any{"version": 1, "body": "@Test sourcer please send her the brief.", "mentions": []string{sourcer.ID}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var edited api.NoteReply
	res.JSON(&edited)
	assert.Equal(t, []api.NoteMention{{Id: sourcer.ID, Name: "Test sourcer"}}, edited.Mentions)
	assert.Empty(t, mentionsIn(a, recruiter.Token))
	assert.Equal(t, []string{"Test owner replied to your note on Dana Lim"}, toldOf(a, recruiter.Token), "still a reply to their note")
	require.Len(t, mentionsIn(a, sourcer.Token), 1)

	// Now in the conversation, they are told of what follows.
	a.mustReply(recruiter.Token, n.Id, "On it.")
	assert.Equal(t, []string{"Test recruiter replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))

	// Tags switched off, a reply with one is a reply like the others; both off, nothing.
	mute := func(kinds ...string) {
		res := a.request(http.MethodPut, "/v1/notifications/settings", sourcer.Token, map[string]any{"morningEmail": false, "mutedKinds": append([]string{}, kinds...)})
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	}
	mute("mention")
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	assert.Equal(t, []string{"Test recruiter and Test owner replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))
	mute("note_reply")
	assert.Len(t, mentionsIn(a, sourcer.Token), 1)
	assert.Empty(t, toldOf(a, sourcer.Token))
	mute("mention", "note_reply")
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	assert.Empty(t, toldOf(a, sourcer.Token))
	mute()

	// Only teammates who may read the note can be tagged, as in a note.
	secret := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Wants 15k.", "sensitive": true})
	elsewhere := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter]
	for id, says := range map[string]string{sourcer.ID: "Test sourcer cannot read sensitive notes", elsewhere.ID: "", "usr_01jbz6w0m0k8q9x2r3s4t5v6w7": ""} {
		res := a.replyTo(owner.Token, secret.Id, map[string]any{"body": "@someone", "mentions": []string{id}})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{"mentions"}, fieldNames(t, res.Error()))
		assert.Contains(t, string(res.Body), says)
	}
	assert.Empty(t, a.repliesOn(owner.Token, "candidate", dana.Id, secret.Id), "and nothing was written")
	a.mustReply(owner.Token, secret.Id, "Offer her 14k.")
	told := repliesIn(a, recruiter.Token)
	require.Len(t, told, 1)
	assert.Equal(t, "A sensitive note: open it to read it", told[0].Detail, "its words stay in the note")

	// A candidate they no longer see is not in their bell, nor what is replied there.
	a.setRole(owner.Token, "sourcer", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleSourcer), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	assert.Empty(t, toldOf(a, sourcer.Token))
}

// A note that came with the JobAdder import is not whoever ran the import's
// to answer for; and what someone replied before others were in the
// conversation is not told to them.
func TestWhoIsNotToldOfAReply(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	copied := a.mustNote(owner.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Left her a message."})
	todaySQL(t, `UPDATE note SET imported_from = 'jobadder' WHERE id = $1`, copied.Id)
	a.mustReply(recruiter.Token, copied.Id, "Does she still look?")
	assert.Empty(t, toldOf(a, owner.Token))
	a.mustReply(owner.Token, copied.Id, "She does.")
	assert.Len(t, toldOf(a, recruiter.Token), 1, "who replied is told, whoever wrote the note")
	a.mustReply(recruiter.Token, copied.Id, "Good.")
	assert.Equal(t, []string{"Test recruiter replied to a note on Dana Lim"}, toldOf(a, owner.Token), "in the conversation now, but it is not their note")

	// Tagged in the note afterwards: from then on.
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	a.mustReply(owner.Token, n.Id, "Send her the brief.")
	a.mustEdit(recruiter.Token, n, map[string]any{"body": "@Test sourcer Keen.", "mentions": []string{sourcer.ID}})
	assert.Empty(t, toldOf(a, sourcer.Token))
	a.mustReply(owner.Token, n.Id, "Today, please.")
	assert.Equal(t, []string{"Test owner replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))
	assert.Equal(t, "Today, please.", repliesIn(a, sourcer.Token)[0].Detail)

	// Someone whose role no longer reads notes is told of none.
	a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesRead),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Empty(t, toldOf(a, recruiter.Token))
}

func TestTheMorningEmailNamesNotesWithRepliesWithoutTheirWords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	res := a.request(http.MethodPut, "/v1/notifications/settings", recruiter.Token, map[string]any{"morningEmail": true, "mutedKinds": []string{}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	a.mustReply(sourcer.Token, n.Id, "She asks about the car allowance.")

	digestDueNow(t, a, tenant.ID)
	msgs := mailServer.To("recruiter." + tenant.ID + "@test.local")
	require.Len(t, msgs, 1)
	data := strings.ReplaceAll(msgs[0].Data, "=\r\n", "")
	assert.Contains(t, data, "Today: 1 note with replies")
	assert.Contains(t, data, "Test sourcer replied to your note on Dana Lim")
	assert.NotContains(t, data, "car allowance", "the words stay in HyPlug")
}

// On the Today list a tag in a reply is a tag: one row a note, by who did
// last, until they reply. A reply that tags nobody asks nothing of anyone.
func TestATagInAReplyIsOnTodayUntilAnswered(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "@Test sourcer Keen.", "mentions": []string{sourcer.ID}})
	rows := func(token string) []string {
		out := []string{}
		for _, it := range a.today(token, "").Items {
			if it.Kind == api.TodayKindMention {
				out = append(out, words(it.Title))
			}
		}
		return out
	}
	require.Equal(t, []string{"Test recruiter tagged you in a note on Dana Lim"}, rows(sourcer.Token))

	a.mustReply(owner.Token, n.Id, "Good.")
	assert.Equal(t, []string{"Test recruiter tagged you in a note on Dana Lim"}, rows(sourcer.Token))
	assert.Empty(t, rows(recruiter.Token), "a reply to their note is in the bell only")
	r := a.mustReply(owner.Token, n.Id, "@Test sourcer today please.", sourcer.ID)
	require.Equal(t, []string{"Test owner tagged you in a reply on Dana Lim"}, rows(sourcer.Token), "still one row")
	row := todayItem(t, a.today(sourcer.Token, ""), api.TodayKindMention)
	assert.Equal(t, "#/candidates/"+dana.Id+"?tab=activity&note="+n.Id+"&reply="+r.Id, row.Action.Href)

	// Done keeps it off until they are tagged once more; the Archive says who had.
	a.pressDone(sourcer.Token, row)
	assert.Empty(t, rows(sourcer.Token))
	archive := a.todayArchive(sourcer.Token, "").Items
	require.Len(t, archive, 1)
	assert.Equal(t, "Test owner tagged you in a reply on Dana Lim", words(archive[0].Title))
	require.NotNil(t, archive[0].Href)
	assert.Equal(t, row.Action.Href, *archive[0].Href, "opens it at that reply")
	a.mustReply(recruiter.Token, n.Id, "@Test owner noted.", owner.ID) // someone else's tag is not theirs
	assert.Equal(t, "Test owner tagged you in a reply on Dana Lim", words(a.todayArchive(sourcer.Token, "").Items[0].Title))
	a.mustReply(recruiter.Token, n.Id, "@Test sourcer once more.", sourcer.ID)
	require.Equal(t, []string{"Test recruiter tagged you in a reply on Dana Lim"}, rows(sourcer.Token))

	a.mustReply(sourcer.Token, n.Id, "Rang her just now.")
	assert.Empty(t, rows(sourcer.Token), "answered")
	a.mustReply(owner.Token, n.Id, "@Test sourcer thanks, now the brief.", sourcer.ID)
	assert.Equal(t, []string{"Test owner tagged you in a reply on Dana Lim"}, rows(sourcer.Token), "asked again")
}

// What the bell looks at: the last seven days, the newest first where there is
// more than it reads, and never what someone said to themselves.
func TestTheBellTellsOfAWeeksRepliesNewestFirst(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	arif := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Arif", "lastName": "Rahman"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	first := a.mustReply(sourcer.Token, n.Id, "Good.")
	aged := func(table, days string) {
		todaySQL(t, `UPDATE `+table+` SET created_at = now() - $2::interval WHERE reply_id = $1`, first.Id, days)
	}
	aged("note_reply_told", "6 days 23 hours")
	assert.Equal(t, []string{"Test sourcer replied to your note on Dana Lim"}, toldOf(a, recruiter.Token))
	aged("note_reply_told", "7 days 1 hour")
	assert.Empty(t, toldOf(a, recruiter.Token))

	// More than it reads: the newest are the ones told.
	todaySQL(t, `WITH r AS (
		INSERT INTO note_reply (id, tenant_id, note_id, body, author_id, author_name, created_at)
		SELECT new_id('nrep'), $1, $2, 'More.', $3, 'Test sourcer', now() - interval '2 days' + i * interval '1 second' FROM generate_series(1, 200) i
		RETURNING id, created_at)
		INSERT INTO note_reply_told (tenant_id, reply_id, user_id, created_at) SELECT $1, id, $4, created_at FROM r`,
		tenant.ID, n.Id, sourcer.ID, recruiter.ID)
	other := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": arif.Id, "body": "Rang."})
	a.mustReply(sourcer.Token, other.Id, "He is back on Monday.")
	a.mustReply(sourcer.Token, other.Id, "At ten.")
	assert.Equal(t, []string{"Test sourcer replied to your note on Arif Rahman", "Test sourcer replied to your note on Dana Lim"}, toldOf(a, recruiter.Token))

	// A tag in a reply is told for a week too, as a tag and, with those
	// switched off, as a reply; one's own reminder to oneself is no reply.
	theirs := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Asks for a call."})
	first = a.mustReply(recruiter.Token, theirs.Id, "@Test sourcer @Test recruiter tomorrow.", sourcer.ID, recruiter.ID)
	mute := func(kinds ...string) {
		for _, who := range []testutil.User{recruiter, sourcer} {
			res := a.request(http.MethodPut, "/v1/notifications/settings", who.Token, map[string]any{"morningEmail": false, "mutedKinds": append([]string{}, kinds...)})
			require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		}
	}
	assert.Len(t, mentionsIn(a, sourcer.Token), 1)
	assert.Len(t, mentionsIn(a, recruiter.Token), 1)
	mute("mention")
	assert.Equal(t, []string{"Test recruiter replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))
	for _, line := range toldOf(a, recruiter.Token) {
		assert.NotContains(t, line, "Test recruiter")
	}
	aged("note_reply_mention", "7 days 1 hour")
	assert.Empty(t, toldOf(a, sourcer.Token))

	// Tagged more often than it reads: the newest are the ones told.
	todaySQL(t, `WITH r AS (
		INSERT INTO note_reply (id, tenant_id, note_id, body, author_id, author_name, created_at)
		SELECT new_id('nrep'), $1, $2, '@Test sourcer more.', $3, 'Test recruiter', now() - interval '2 days' + i * interval '1 second' FROM generate_series(1, 200) i
		RETURNING id, created_at)
		INSERT INTO note_reply_mention (tenant_id, reply_id, user_id, tagged_by, tagged_by_name, created_at) SELECT $1, id, $4, $3, 'Test recruiter', created_at FROM r`,
		tenant.ID, theirs.Id, recruiter.ID, sourcer.ID)
	other = a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": arif.Id, "body": "Rang again."})
	newest := a.mustReply(recruiter.Token, other.Id, "@Test sourcer he agrees.", sourcer.ID)
	assert.Equal(t, []string{"Test recruiter replied to a note on Arif Rahman", "Test recruiter replied to a note on Dana Lim"}, toldOf(a, sourcer.Token))
	todaySQL(t, `DELETE FROM note_reply WHERE note_id = $1 OR id = $2`, theirs.Id, newest.Id)
	mute()
	assert.Empty(t, mentionsIn(a, sourcer.Token))
	assert.Empty(t, mentionsIn(a, recruiter.Token))
}

// Tagged in the note itself, a reply under it answers that too.
func TestATagInANoteLeavesTodayOnceAnsweredUnderIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "@Test sourcer send her the brief.", "mentions": []string{sourcer.ID}})
	require.Contains(t, todayKinds(a.today(sourcer.Token, "")), api.TodayKindMention)
	a.mustReply(recruiter.Token, n.Id, "By noon, please.")
	require.Contains(t, todayKinds(a.today(sourcer.Token, "")), api.TodayKindMention, "someone else's reply answers nothing")
	a.mustReply(sourcer.Token, n.Id, "Sent.")
	assert.NotContains(t, todayKinds(a.today(sourcer.Token, "")), api.TodayKindMention)

	// Tagged once more after that, they are asked again.
	n = a.mustEdit(recruiter.Token, n, map[string]any{"body": "Send her the brief.", "mentions": []string{}})
	a.mustEdit(recruiter.Token, n, map[string]any{"body": "@Test sourcer and the salary guide.", "mentions": []string{sourcer.ID}})
	assert.Contains(t, todayKinds(a.today(sourcer.Token, "")), api.TodayKindMention)
}
