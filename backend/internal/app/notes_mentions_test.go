package app_test

// Tagging teammates with @ in a note (1.114.0): who can be tagged (active
// teammates who may read the note, checked as them), what the note keeps, and
// what the person tagged is told: a bell item that opens the record's notes,
// and a line in the morning email without the note's words.

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) mentionable(token, subjectType, subjectID string) map[string]bool {
	a.t.Helper()
	res := a.request(http.MethodGet, "/v1/notes/mentionable?subjectType="+subjectType+"&subjectId="+subjectID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var list api.MentionableList
	res.JSON(&list)
	out := map[string]bool{}
	for _, m := range list.Items {
		out[m.Id] = m.SeesSensitive
	}
	return out
}

func (a *testApp) noteWith(token string, body map[string]any) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/notes", token, body)
}

func mentionsIn(a *testApp, token string) []api.Notification {
	return kindsOf(a.notifications(token), api.NotificationKindMention)
}

func TestTaggingATeammateInANoteTellsThem(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	owner, recruiter, sourcer, viewer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer], tenant.Users[api.RoleViewer]
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})

	// Who can be tagged: the active teammates who may read its notes, you too (1.129.0).
	assert.Equal(t, map[string]bool{owner.ID: true, recruiter.ID: true, sourcer.ID: false, viewer.ID: false}, a.mentionable(recruiter.Token, "candidate", siti.Id))
	res := a.request(http.MethodGet, "/v1/notes/mentionable?subjectType=candidate&subjectId="+siti.Id, viewer.Token, nil)
	assert.Equal(t, http.StatusForbidden, res.Status, "only who may write notes asks")

	// Tagging the sourcer, and yourself (a reminder in your own bell).
	res = a.noteWith(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id,
		"body": "@Test sourcer please call   her about the SAP role.", "mentions": []string{sourcer.ID, recruiter.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var note api.Note
	res.JSON(&note)
	assert.Equal(t, []api.NoteMention{{Id: sourcer.ID, Name: "Test sourcer"}, {Id: recruiter.ID, Name: "Test recruiter"}}, note.Mentions)
	var list api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+siti.Id, owner.Token, nil).JSON(&list)
	require.Len(t, list.Items, 1)
	assert.ElementsMatch(t, note.Mentions, list.Items[0].Mentions, "the notes say who was tagged")

	bell := mentionsIn(a, sourcer.Token)
	require.Len(t, bell, 1)
	assert.Equal(t, "Test recruiter mentioned you in a note on Siti Aminah", bell[0].Title)
	assert.Equal(t, "@Test sourcer please call her about the SAP role.", bell[0].Detail)
	assert.Equal(t, "#/candidates/"+siti.Id+"?tab=activity&note="+note.Id, bell[0].Href, "opens the note")
	assert.True(t, bell[0].New)
	mine := mentionsIn(a, recruiter.Token)
	require.Len(t, mine, 1, "tagged yourself: a reminder")
	assert.Equal(t, "You tagged yourself in a note on Siti Aminah", mine[0].Title)
	assert.Empty(t, mentionsIn(a, viewer.Token))

	// Notes on a company, its contact and a job tag people the same way.
	company := a.createCompany(owner.Token, map[string]any{"name": "Maju Foods Berhad"})
	contact := a.createContact(owner.Token, map[string]any{"companyId": company.Id, "firstName": "Wei", "lastName": "Ling"})
	job := a.createJob(owner.Token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})
	for _, s := range []struct{ kind, id, name, href string }{
		{"company", company.Id, "Maju Foods Berhad", "#/companies/" + company.Id + "?tab=activity"},
		{"contact", contact.Id, "Wei Ling", "#/contacts/" + contact.Id + "?tab=activity"},
		{"job", job.Id, "Finance Manager", "#/jobs/" + job.Id + "?tab=activity"},
	} {
		assert.Contains(t, a.mentionable(owner.Token, s.kind, s.id), recruiter.ID, s.kind)
		res := a.noteWith(owner.Token, map[string]any{"subjectType": s.kind, "subjectId": s.id, "body": "Over to you.", "mentions": []string{recruiter.ID}})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var n api.Note
		res.JSON(&n)
		found := false
		for _, it := range mentionsIn(a, recruiter.Token) {
			if it.Href == s.href+"&note="+n.Id {
				found = true
				assert.Equal(t, "Test owner mentioned you in a note on "+s.name, it.Title)
			}
		}
		assert.True(t, found, "%s: %v", s.kind, mentionsIn(a, recruiter.Token))
	}

	// A sensitive note: only who may read sensitive notes can be tagged, and
	// the bell does not show its words.
	res = a.noteWith(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "body": "Wants 15k.", "sensitive": true, "mentions": []string{sourcer.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"mentions"}, fieldNames(t, res.Error()))
	assert.Contains(t, string(res.Body), "Test sourcer cannot read sensitive notes", "says who")
	res = a.noteWith(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "body": "Wants 15k.", "sensitive": true, "mentions": []string{owner.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	ownerBell := mentionsIn(a, owner.Token)
	require.Len(t, ownerBell, 1)
	assert.Equal(t, "A sensitive note: open it to read it", ownerBell[0].Detail)
	var hidden int
	require.NoError(t, database.InTx(context.Background(), testutil.Current.App, authz.NewPrincipal(tenant.ID, sourcer.ID, "", "", api.RoleSourcer), func(tx pgx.Tx) error {
		return tx.QueryRow(context.Background(), "SELECT count(*) FROM note_mention WHERE user_id = $1", owner.ID).Scan(&hidden)
	}))
	assert.Zero(t, hidden, "the database hides who was tagged in a note the reader may not read")

	// Only teammates: not someone of another company, nor an unknown id.
	elsewhere := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter]
	for _, id := range []string{elsewhere.ID, "usr_01jbz6w0m0k8q9x2r3s4t5v6w7"} {
		res = a.noteWith(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "body": "x", "mentions": []string{id}})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{"mentions"}, fieldNames(t, res.Error()))
	}

	// The note deleted: so is what the person tagged was told.
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+note.Id, recruiter.Token, nil).Status)
	assert.Empty(t, mentionsIn(a, sourcer.Token))

	// Turned off, like the other kinds (all of them at once may be).
	res = a.noteWith(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "body": "Again.", "mentions": []string{sourcer.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	require.Len(t, mentionsIn(a, sourcer.Token), 1)
	every := []string{"applicant", "task", "offer_approval", "interview", "cv_formatted", "profile_created", "job_created", "client_answer", "ai_limit", "stale_records", "mention", "blind_ad", "ad_published"}
	res = a.request(http.MethodPut, "/v1/notifications/settings", sourcer.Token, map[string]any{"morningEmail": false, "mutedKinds": every})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Empty(t, mentionsIn(a, sourcer.Token))
}

func TestOnlyTeammatesWhoSeeTheCandidateCanBeTagged(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	theirs := a.createCandidate(sourcer.Token, map[string]any{"firstName": "Theirs"})
	res := a.noteWith(sourcer.Token, map[string]any{"subjectType": "candidate", "subjectId": theirs.Id, "body": "Before.", "mentions": []string{recruiter.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	require.Len(t, mentionsIn(a, recruiter.Token), 1)

	// The recruiter now sees only their own candidates.
	a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	assert.Empty(t, mentionsIn(a, recruiter.Token), "a candidate they no longer see is not in their bell")
	assert.Equal(t, map[string]bool{owner.ID: true, sourcer.ID: false}, a.mentionable(sourcer.Token, "candidate", theirs.Id), "nor offered (only the owner, and yourself: 1.129.0)")
	res = a.noteWith(sourcer.Token, map[string]any{"subjectType": "candidate", "subjectId": theirs.Id, "body": "After.", "mentions": []string{recruiter.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Equal(t, []string{"mentions"}, fieldNames(t, res.Error()))
	assert.Contains(t, string(res.Body), "Test recruiter cannot see this candidate")

	// Companies have no such limit.
	company := a.createCompany(owner.Token, map[string]any{"name": "Maju Foods Berhad"})
	assert.Contains(t, a.mentionable(sourcer.Token, "company", company.Id), recruiter.ID)
	res = a.noteWith(sourcer.Token, map[string]any{"subjectType": "company", "subjectId": company.Id, "body": "Yours.", "mentions": []string{recruiter.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	assert.Len(t, mentionsIn(a, recruiter.Token), 1)
}

func TestTheMorningEmailListsNotesThatMentionYouWithoutTheirWords(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	res := a.request(http.MethodPut, "/v1/notifications/settings", sourcer.Token, map[string]any{"morningEmail": true, "mutedKinds": []string{}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti"})
	res = a.noteWith(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "body": "Call her at 3pm about the offer.", "mentions": []string{sourcer.ID}})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	digestDueNow(t, a, tenant.ID)
	msgs := mailServer.To("sourcer." + tenant.ID + "@test.local")
	require.Len(t, msgs, 1)
	data := strings.ReplaceAll(msgs[0].Data, "=\r\n", "")
	assert.Contains(t, data, "Today: 1 mention")
	assert.Contains(t, data, "Notes and meetings that tag you")
	assert.Contains(t, data, "Test recruiter mentioned you in a note on Siti")
	// A phrase with a space: a lone "3pm" can turn up inside a random note or candidate id in the link.
	assert.NotContains(t, data, "at 3pm about", "the note's words stay in HyPlug")
}
