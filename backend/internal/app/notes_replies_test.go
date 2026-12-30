package app_test

// Replies under a note (1.305.0), on any record and whatever its kind: who
// may write, change and delete one, what it may hold, and what the audit log
// says of it. Who is told is in notes_replies_told_test.go.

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

func (a *testApp) replyTo(token, noteID string, body map[string]any) *response {
	a.t.Helper()
	return a.request(http.MethodPost, "/v1/notes/"+noteID+"/replies", token, body)
}

// mustReply replies to a note as token, tagging these teammates.
func (a *testApp) mustReply(token, noteID, body string, tagged ...string) api.NoteReply {
	a.t.Helper()
	res := a.replyTo(token, noteID, map[string]any{"body": body, "mentions": append([]string{}, tagged...)})
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var out api.NoteReply
	res.JSON(&out)
	return out
}

func (a *testApp) editReply(token, noteID, replyID string, body map[string]any) *response {
	a.t.Helper()
	return a.request(http.MethodPatch, "/v1/notes/"+noteID+"/replies/"+replyID, token, body)
}

func (a *testApp) deleteReply(token, noteID, replyID string) *response {
	a.t.Helper()
	return a.request(http.MethodDelete, "/v1/notes/"+noteID+"/replies/"+replyID, token, nil)
}

// repliesOn is what is replied under a note of a record, as token sees it.
func (a *testApp) repliesOn(token, subjectType, subjectID, noteID string) []api.NoteReply {
	a.t.Helper()
	for _, n := range a.notesOn(token, subjectType, subjectID) {
		if n.Id == noteID {
			if n.Replies == nil {
				return nil
			}
			return *n.Replies
		}
	}
	a.t.Fatalf("the note %s is not on %s %s", noteID, subjectType, subjectID)
	return nil
}

func saidIn(replies []api.NoteReply) []string {
	out := make([]string, len(replies))
	for i, r := range replies {
		out[i] = r.AuthorName + ": " + r.Body
	}
	return out
}

func TestANoteOnEveryRecordTakesReplies(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleHiringManager, api.RoleViewer)
	owner, recruiter, sourcer, viewer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer], tenant.Users[api.RoleViewer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	company := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Foods Bhd"})
	hr := a.createContact(recruiter.Token, map[string]any{"companyId": company.Id, "firstName": "Mei", "lastName": "Tan"})
	job := a.createJob(recruiter.Token, map[string]any{"companyId": company.Id, "title": "Finance Manager"})

	for _, on := range []struct{ kind, subject, id string }{
		{"general", "candidate", dana.Id}, {"screening", "candidate", dana.Id}, {"general", "company", company.Id},
		{"client_meeting", "contact", hr.Id}, {"bd_call", "contact", hr.Id}, {"general", "job", job.Id},
	} {
		n := a.mustNote(recruiter.Token, map[string]any{"subjectType": on.subject, "subjectId": on.id, "kind": on.kind, "body": "Agenda: the brief"})
		assert.Nil(t, n.Replies, "none yet")
		first := a.mustReply(sourcer.Token, n.Id, "  Shall I send two profiles?\n")
		assert.Equal(t, "Shall I send two profiles?", first.Body, "trimmed")
		assert.Equal(t, sourcer.ID, first.AuthorId)
		assert.Equal(t, "Test sourcer", first.AuthorName)
		assert.Equal(t, 1, first.Version)
		assert.Nil(t, first.EditedAt)
		assert.Empty(t, first.Mentions)
		a.mustReply(recruiter.Token, n.Id, "Yes please.")
		assert.Equal(t, []string{"Test sourcer: Shall I send two profiles?", "Test recruiter: Yes please."},
			saidIn(a.repliesOn(owner.Token, on.subject, on.id, n.Id)), "%s on a %s: oldest first", on.kind, on.subject)
		assert.Equal(t, "Agenda: the brief", a.notesOn(owner.Token, on.subject, on.id)[0].Body, "the note is as it was")
	}

	// Each under its own note, and none of them is a note.
	assert.Len(t, a.notesOn(owner.Token, "candidate", dana.Id), 2)

	// Reading them needs only the notes; writing needs the right to write notes.
	n := a.notesOn(owner.Token, "job", job.Id)[0]
	assert.Equal(t, http.StatusForbidden, a.replyTo(viewer.Token, n.Id, map[string]any{"body": "x"}).Status, "a viewer writes no notes")
	elsewhere := testutil.Current.NewTenant(t, api.RoleOwner)
	other := elsewhere.Users[api.RoleOwner]
	assert.Equal(t, http.StatusNotFound, a.replyTo(other.Token, n.Id, map[string]any{"body": "x"}).Status, "another company's note")
	assert.Equal(t, http.StatusNotFound, a.replyTo(owner.Token, "note_01jbz6w0m0k8q9x2r3s4t5v6w7", map[string]any{"body": "x"}).Status)

	// The database hides another company's replies whatever asks.
	var seen int
	require.NoError(t, database.InTx(context.Background(), testutil.Current.App, authz.NewPrincipal(elsewhere.ID, other.ID, "", "", api.RoleOwner), func(tx pgx.Tx) error {
		return tx.QueryRow(context.Background(), "SELECT count(*) FROM note_reply").Scan(&seen)
	}))
	assert.Zero(t, seen)
}

func TestWhatAReplyMayHold(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})

	for _, body := range []string{"", "  \n ", strings.Repeat("x", 10_001)} {
		res := a.replyTo(recruiter.Token, n.Id, map[string]any{"body": body})
		require.Equal(t, http.StatusBadRequest, res.Status, "%d characters: %s", len(body), res.Body)
		assert.Equal(t, []string{"body"}, fieldNames(t, res.Error()))
	}
	long := a.mustReply(recruiter.Token, n.Id, strings.Repeat("林", 10_000))
	assert.Len(t, []rune(long.Body), 10_000)
	for _, body := range []string{"  ", strings.Repeat("x", 10_001)} {
		res := a.editReply(recruiter.Token, n.Id, long.Id, map[string]any{"version": 1, "body": body})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{"body"}, fieldNames(t, res.Error()))
	}

	// One note takes 200; more is a new note's.
	todaySQL(t, `INSERT INTO note_reply (tenant_id, note_id, body, author_id, author_name) SELECT $1, $2, 'More.', $3, 'Test sourcer' FROM generate_series(1, 198)`, tenant.ID, n.Id, sourcer.ID)
	a.mustReply(sourcer.Token, n.Id, "The last one.")
	res := a.replyTo(sourcer.Token, n.Id, map[string]any{"body": "One too many."})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "this note has 200 replies already: write a new note")
	assert.Len(t, a.repliesOn(recruiter.Token, "candidate", dana.Id, n.Id), 200)
}

func TestAReplyIsChangedAndDeletedAsNotesAre(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer, api.RoleViewer)
	owner, recruiter, sourcer, viewer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer], tenant.Users[api.RoleViewer]
	dana := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	elsewhere := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Notice: a month."})
	r := a.mustReply(sourcer.Token, n.Id, "I will ring her.")

	edit := func(token string, version int, body string) (api.NoteReply, *response) {
		res := a.editReply(token, n.Id, r.Id, map[string]any{"version": version, "body": body})
		var out api.NoteReply
		if res.Status == http.StatusOK {
			res.JSON(&out)
		}
		return out, res
	}
	// Its writer, and nobody else but who may change anyone's notes.
	same, _ := edit(sourcer.Token, 1, " I will ring her. ")
	assert.Equal(t, 1, same.Version, "nothing changed, nothing written")
	assert.Nil(t, same.EditedAt)
	mine, res := edit(sourcer.Token, 1, "I rang her.")
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	assert.Equal(t, 2, mine.Version)
	assert.Equal(t, &api.NoteMention{Id: sourcer.ID, Name: "Test sourcer"}, mine.EditedBy)
	require.NotNil(t, mine.EditedAt)
	_, res = edit(recruiter.Token, 2, "Mine now")
	require.Equal(t, http.StatusForbidden, res.Status, "not the note's writer either")
	assert.Contains(t, res.Error().Error.Message, "someone else's reply")
	_, res = edit(viewer.Token, 2, "x")
	assert.Equal(t, http.StatusForbidden, res.Status)
	_, res = edit(sourcer.Token, 1, "Too late")
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCONFLICTSTALEVERSION, res.Error().Error.Code)
	theirs, res := edit(owner.Token, 2, "She was rung.")
	require.Equal(t, http.StatusOK, res.Status, "an owner may change anyone's: %s", res.Body)
	assert.Equal(t, sourcer.ID, theirs.AuthorId, "its writer stays")
	assert.Equal(t, "Test owner", theirs.EditedBy.Name)
	got := a.repliesOn(viewer.Token, "candidate", dana.Id, n.Id)
	require.Len(t, got, 1)
	assert.Equal(t, theirs, got[0], "as everyone reads it")

	// Only under its own note.
	assert.Equal(t, http.StatusNotFound, a.editReply(owner.Token, elsewhere.Id, r.Id, map[string]any{"version": 3, "body": "x"}).Status)
	assert.Equal(t, http.StatusNotFound, a.deleteReply(owner.Token, elsewhere.Id, r.Id).Status)
	other := testutil.Current.NewTenant(t, api.RoleOwner).Users[api.RoleOwner]
	assert.Equal(t, http.StatusNotFound, a.deleteReply(other.Token, n.Id, r.Id).Status, "another company")

	second := a.mustReply(recruiter.Token, n.Id, "Thanks.")
	res = a.deleteReply(sourcer.Token, n.Id, second.Id)
	require.Equal(t, http.StatusForbidden, res.Status, "%s", res.Body)
	assert.Contains(t, res.Error().Error.Message, "someone else's reply")
	assert.Equal(t, http.StatusForbidden, a.deleteReply(viewer.Token, n.Id, second.Id).Status)
	require.Equal(t, http.StatusNoContent, a.deleteReply(owner.Token, n.Id, r.Id).Status, "an owner may delete anyone's")
	require.Equal(t, http.StatusNoContent, a.deleteReply(recruiter.Token, n.Id, second.Id).Status, "their own")
	assert.Equal(t, http.StatusNotFound, a.deleteReply(recruiter.Token, n.Id, second.Id).Status, "gone")
	assert.Empty(t, a.repliesOn(owner.Token, "candidate", dana.Id, n.Id))

	// The audit log says who did what, on the record, and never the words.
	made := auditChanges(t, dana.Id, "note.reply_created")
	require.Len(t, made, 2)
	assert.Equal(t, map[string]any{"noteId": n.Id, "replyId": r.Id, "kind": "general"}, made[0])
	changed := auditChanges(t, dana.Id, "note.reply_updated")
	require.Len(t, changed, 2)
	assert.Equal(t, map[string]any{"noteId": n.Id, "replyId": r.Id, "kind": "general", "changed": []any{"body"}}, changed[0])
	gone := auditChanges(t, dana.Id, "note.reply_deleted")
	require.Len(t, gone, 2)
	assert.Equal(t, map[string]any{"noteId": n.Id, "replyId": second.Id, "kind": "general"}, gone[1])
	assert.Zero(t, todayCount(t, `SELECT count(*) FROM audit_log WHERE tenant_id = $1 AND (changes::text LIKE '%rang%' OR changes::text LIKE '%rung%' OR changes::text LIKE '%Thanks%')`, tenant.ID))
}

// Changing anyone's and deleting anyone's are two rights, as they are for
// notes; and an edit says only what it changes.
func TestAReplyOfSomeoneElseTakesTheRightForIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(sourcer.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := a.mustNote(sourcer.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	r := a.mustReply(sourcer.Token, n.Id, "@Test owner I will ring her.", owner.ID)
	may := func(version int, more api.Permission) int {
		return a.setRole(owner.Token, "recruiter", map[string]any{"version": version, "candidateScope": "all", "jobCandidates": true,
			"permissions": append(without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesAnyUpdate, api.PermissionNotesAnyDelete), more)}, http.StatusOK).Version
	}

	version := may(0, api.PermissionNotesAnyDelete)
	res := a.editReply(recruiter.Token, n.Id, r.Id, map[string]any{"version": 1, "body": "x"})
	require.Equal(t, http.StatusForbidden, res.Status, "deleting is not changing: %s", res.Body)
	may(version, api.PermissionNotesAnyUpdate)
	require.Equal(t, http.StatusForbidden, a.deleteReply(recruiter.Token, n.Id, r.Id).Status, "nor the other way round")

	edited := func(changes map[string]any) (out api.NoteReply) {
		res := a.editReply(recruiter.Token, n.Id, r.Id, changes)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		res.JSON(&out)
		return out
	}
	tagged := []api.NoteMention{{Id: owner.ID, Name: "Test owner"}}
	got := edited(map[string]any{"version": 1, "body": "@Test owner I rang her."})
	assert.Equal(t, tagged, got.Mentions, "nothing said of the tags: they stay")
	got = edited(map[string]any{"version": 2, "mentions": []string{}})
	assert.Equal(t, "@Test owner I rang her.", got.Body, "nor of the words")
	assert.Empty(t, got.Mentions)
	assert.Equal(t, got, a.repliesOn(owner.Token, "candidate", dana.Id, n.Id)[0])
}

// A reply is as visible as its note, and goes with it.
func TestARepliesNoteHidesAndTakesItAlong(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	dana := a.createCandidate(sourcer.Token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	plain := a.mustNote(sourcer.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Keen."})
	secret := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Wants 15k.", "sensitive": true})
	theirs := a.mustReply(recruiter.Token, secret.Id, "Offer her 14k.")
	a.mustReply(recruiter.Token, plain.Id, "Good.")

	// A sourcer reads no sensitive note: nor what is replied under one.
	require.Len(t, a.notesOn(sourcer.Token, "candidate", dana.Id), 1)
	assert.Equal(t, http.StatusNotFound, a.replyTo(sourcer.Token, secret.Id, map[string]any{"body": "x"}).Status)
	assert.Equal(t, http.StatusNotFound, a.editReply(sourcer.Token, secret.Id, theirs.Id, map[string]any{"version": 1, "body": "x"}).Status)
	assert.Equal(t, http.StatusNotFound, a.deleteReply(sourcer.Token, secret.Id, theirs.Id).Status)
	var seen int
	require.NoError(t, database.InTx(context.Background(), testutil.Current.App, authz.NewPrincipal(tenant.ID, sourcer.ID, "", "", api.RoleSourcer), func(tx pgx.Tx) error {
		return tx.QueryRow(context.Background(), "SELECT count(*) FROM note_reply").Scan(&seen)
	}))
	assert.Equal(t, 1, seen, "the database hides the other whatever asks")

	// Nor does a recruiter who sees only their own candidates reach a colleague's.
	a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": authz.PermissionsForRole(api.RoleRecruiter), "candidateScope": "own", "jobCandidates": false}, http.StatusOK)
	assert.Equal(t, http.StatusNotFound, a.replyTo(recruiter.Token, plain.Id, map[string]any{"body": "x"}).Status)
	assert.Equal(t, http.StatusNotFound, a.editReply(recruiter.Token, secret.Id, theirs.Id, map[string]any{"version": 1, "body": "x"}).Status, "their own reply either")

	// In the Bin nobody replies; restored, everything is as it was.
	require.Equal(t, http.StatusCreated, a.bin(owner.Token, map[string]any{"kind": "candidate", "id": dana.Id}).Status)
	assert.Equal(t, http.StatusNotFound, a.replyTo(owner.Token, plain.Id, map[string]any{"body": "x"}).Status)
	entry := a.binEntryOf(owner.Token, dana.Id)
	require.NotNil(t, entry)
	require.Equal(t, http.StatusNoContent, a.request(http.MethodPost, "/v1/bin/"+entry.Id+"/restore", owner.Token, nil).Status)
	assert.Equal(t, []string{"Test recruiter: Good."}, saidIn(a.repliesOn(owner.Token, "candidate", dana.Id, plain.Id)))

	// The note deleted: its replies are gone, and the audit log says how many.
	a.mustReply(owner.Token, plain.Id, "Noted.")
	require.Equal(t, http.StatusNoContent, a.request(http.MethodDelete, "/v1/notes/"+plain.Id, sourcer.Token, nil).Status)
	assert.Zero(t, todayCount(t, `SELECT count(*) FROM note_reply WHERE note_id = $1`, plain.Id))
	deleted := auditChanges(t, dana.Id, "note.deleted")
	require.Len(t, deleted, 1)
	assert.EqualValues(t, 2, deleted[0]["replies"])
}

// Two profiles of one person merged: the notes come along with what was
// replied, and go back with it when the merge is undone.
func TestRepliesFollowTheirNoteThroughAMerge(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner)
	owner := tenant.Users[api.RoleOwner].Token
	keep := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	twice := a.createCandidate(owner, map[string]any{"firstName": "Dana", "lastName": "Lim Mei Ling"})
	n := a.mustNote(owner, map[string]any{"subjectType": "candidate", "subjectId": twice.Id, "body": "Keen."})
	a.mustReply(owner, n.Id, "Rang her.")

	merge := a.mergeAway(owner, keep.Id, twice.Id)
	assert.Equal(t, []string{"Test owner: Rang her."}, saidIn(a.repliesOn(owner, "candidate", keep.Id, n.Id)))
	a.mustReply(owner, n.Id, "She is the same person.")
	a.undone(owner, merge)
	assert.Equal(t, []string{"Test owner: Rang her.", "Test owner: She is the same person."}, saidIn(a.repliesOn(owner, "candidate", twice.Id, n.Id)))
}
