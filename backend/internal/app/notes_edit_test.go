package app_test

// Editing a saved note in place (1.156.0): what was written, who is tagged
// and who joined change; its id, kind, date, writer and record stay. Its
// writer may, or an owner or admin; a whole call as recorded and WhatsApp
// messages brought in may not be edited; a stale version is refused; the
// record's Activity says it was edited, never what it said.

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

func (a *testApp) editNote(token, noteID string, body map[string]any) *response {
	a.t.Helper()
	return a.request(http.MethodPatch, "/v1/notes/"+noteID, token, body)
}

// mustEdit edits a note as token and returns it as it is now.
func (a *testApp) mustEdit(token string, n api.Note, body map[string]any) api.Note {
	a.t.Helper()
	body["version"] = n.Version
	res := a.editNote(token, n.Id, body)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.Note
	res.JSON(&out)
	return out
}

func (a *testApp) mustNote(token string, body map[string]any) api.Note {
	a.t.Helper()
	res := a.noteWith(token, body)
	require.Equal(a.t, http.StatusCreated, res.Status, "%s", res.Body)
	var out api.Note
	res.JSON(&out)
	return out
}

func (a *testApp) notesOn(token, subjectType, subjectID string) []api.Note {
	a.t.Helper()
	var list api.NoteList
	res := a.request(http.MethodGet, "/v1/notes?subjectType="+subjectType+"&subjectId="+subjectID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&list)
	return list.Items
}

func TestEveryWrittenKindOfNoteIsEditedInPlace(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter]
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	company := a.createCompany(recruiter.Token, map[string]any{"name": "Maju Logistik Sdn Bhd"})
	hr := a.createContact(recruiter.Token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman"})

	kinds := map[string]string{"general": "candidate", "call": "candidate", "screening": "candidate", "reference": "candidate",
		"interview": "candidate", "update_call": "contact", "bd_call": "contact", "internal_interview": "candidate", "client_meeting": "contact"}
	for kind, on := range kinds {
		subject := siti.Id
		if on == "contact" {
			subject = hr.Id
		}
		n := a.mustNote(recruiter.Token, map[string]any{"subjectType": on, "subjectId": subject, "kind": kind, "body": "Notice period: 1 month"})
		require.Equal(t, 1, n.Version, kind)
		assert.Nil(t, n.EditedAt, "%s: never edited", kind)
		time.Sleep(5 * time.Millisecond)
		got := a.mustEdit(recruiter.Token, n, map[string]any{"body": "  Notice period: 2 months\n\nOther: open to Penang  "})
		assert.Equal(t, n.Id, got.Id, kind)
		assert.Equal(t, n.Kind, got.Kind, "%s: its kind stays", kind)
		assert.Equal(t, n.CreatedAt, got.CreatedAt, "%s: its date stays", kind)
		assert.Equal(t, n.AuthorId, got.AuthorId, kind)
		assert.Equal(t, "Notice period: 2 months\n\nOther: open to Penang", got.Body, kind)
		assert.Equal(t, 2, got.Version, kind)
		require.NotNil(t, got.EditedAt, kind)
		assert.True(t, got.EditedAt.After(n.CreatedAt), kind)
		assert.Equal(t, &api.NoteMention{Id: recruiter.ID, Name: "Test recruiter"}, got.EditedBy, kind)
		// Sending what it says already changes nothing.
		same := a.mustEdit(recruiter.Token, got, map[string]any{"body": got.Body})
		assert.Equal(t, 2, same.Version, "%s: nothing changed, nothing written", kind)
	}
	notes := a.notesOn(owner.Token, "candidate", siti.Id)
	assert.Len(t, notes, 6, "edited in place: no note added")
	for _, n := range notes {
		assert.Equal(t, "Notice period: 2 months\n\nOther: open to Penang", n.Body)
		assert.Equal(t, "Test recruiter", n.EditedBy.Name)
	}
	assert.Len(t, a.notesOn(owner.Token, "contact", hr.Id), 3)
}

func TestWhoMayEditANoteAndWhichNotes(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleAdmin, api.RoleRecruiter, api.RoleViewer)
	owner, admin, recruiter, viewer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleAdmin], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleViewer]
	other := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter]
	siti := a.createCandidate(admin.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	n := a.mustNote(admin.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "update_call", "body": "Status: still interviewing"})

	for who, token := range map[string]string{"another recruiter": recruiter.Token, "a viewer": viewer.Token} {
		res := a.editNote(token, n.Id, map[string]any{"version": n.Version, "body": "Mine now"})
		assert.Equal(t, http.StatusForbidden, res.Status, "%s: %s", who, res.Body)
	}
	assert.Equal(t, http.StatusNotFound, a.editNote(other.Token, n.Id, map[string]any{"version": 1, "body": "x"}).Status, "another company")
	assert.Equal(t, http.StatusNotFound, a.editNote(owner.Token, "note_01jbz6w0m0k8q9x2r3s4t5v6w7", map[string]any{"version": 1, "body": "x"}).Status)
	edited := a.mustEdit(owner.Token, n, map[string]any{"body": "Status: offer from another agency"})
	assert.Equal(t, "Test owner", edited.EditedBy.Name, "an owner may edit anyone's (notes.any:update)")
	assert.Equal(t, admin.ID, edited.AuthorId, "the writer stays")

	// A stale version: someone else saved meanwhile.
	res := a.editNote(admin.Token, n.Id, map[string]any{"version": n.Version, "body": "Status: placed elsewhere"})
	require.Equal(t, http.StatusConflict, res.Status, "%s", res.Body)
	assert.Equal(t, api.ErrorCodeCONFLICTSTALEVERSION, res.Error().Error.Code)
	assert.Equal(t, "Status: offer from another agency", a.notesOn(admin.Token, "candidate", siti.Id)[0].Body, "not overwritten")

	// What stays as logged cannot be sent; an empty or too long body is refused.
	for _, body := range []map[string]any{{"kind": "general"}, {"sensitive": true}, {"createdAt": "2026-01-01T00:00:00Z"}, {"subjectId": siti.Id}} {
		body["version"] = edited.Version
		assert.Equal(t, http.StatusBadRequest, a.editNote(admin.Token, n.Id, body).Status, "%v", body)
	}
	for _, body := range []string{"   ", fmt.Sprintf("%0*d", 30201, 0)} {
		res = a.editNote(admin.Token, n.Id, map[string]any{"version": edited.Version, "body": body})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
		assert.Equal(t, []string{"body"}, fieldNames(t, res.Error()))
	}
	res = a.editNote(admin.Token, n.Id, map[string]any{"version": edited.Version, "attendees": []string{recruiter.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "only a meeting or interview has people who joined it: %s", res.Body)
	assert.Equal(t, []string{"attendees"}, fieldNames(t, res.Error()))

	// A whole call as recorded, and WhatsApp messages brought in, stay as kept.
	call := a.mustNote(admin.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "call", "body": "Called about the role", "transcript": "Hello, this is Hafiz..."})
	var transcript, whatsapp api.Note
	for _, x := range a.notesOn(admin.Token, "candidate", siti.Id) {
		if x.Kind == api.NoteKindTranscript {
			transcript = x
		}
	}
	require.NotEmpty(t, transcript.Id)
	whatsapp = a.mustNote(admin.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "whatsapp", "body": "Siti: ok noted"})
	for _, kept := range []api.Note{transcript, whatsapp} {
		res = a.editNote(admin.Token, kept.Id, map[string]any{"version": kept.Version, "body": "changed"})
		require.Equal(t, http.StatusConflict, res.Status, "%s: %s", kept.Kind, res.Body)
		assert.Equal(t, api.ErrorCodeNOTENOTEDITABLE, res.Error().Error.Code)
		// Who joined: none of these has people who joined it (400, as before edits).
		res = a.setAttendees(admin.Token, kept.Id, []string{recruiter.ID})
		require.Equal(t, http.StatusBadRequest, res.Status, "%s: %s", kept.Kind, res.Body)
		assert.Equal(t, []string{"attendees"}, fieldNames(t, res.Error()))
	}
	// Changing who joined is an edit (its version goes up): one saved at the
	// same moment by someone else is refused, and the contract says so.
	route, _, err := a.router.FindRoute(httptest.NewRequest(http.MethodPut, "/v1/notes/"+n.Id+"/attendees", nil))
	require.NoError(t, err)
	assert.NotNil(t, route.Operation.Responses.Status(http.StatusConflict), "PUT /v1/notes/{noteId}/attendees lists its 409")
	a.mustEdit(admin.Token, call, map[string]any{"body": "Called about the SAP role"}) // the call's own note may be

	// The record's Activity says it was edited and which part, never its words.
	var activity api.ActivityList
	a.request(http.MethodGet, "/v1/activity?entityType=candidate&entityId="+siti.Id, owner.Token, nil).JSON(&activity)
	var entries []api.ActivityEntry
	for _, e := range activity.Items {
		if e.Action == "note.updated" {
			entries = append(entries, e)
		}
	}
	require.Len(t, entries, 2)
	assert.Equal(t, "Test admin", entries[0].ActorName)
	assert.Equal(t, []any{"body"}, entries[1].Changes["changed"])
	assert.Equal(t, n.Id, entries[1].Changes["noteId"])
	assert.Equal(t, "update_call", entries[1].Changes["kind"])
	assert.NotContains(t, fmt.Sprint(entries), "offer", "never the note's words")
	assert.NotContains(t, fmt.Sprint(entries), "SAP")
}

// A call logged later, or made by someone else, starts "Call on … by …":
// its day and caller stay as logged whatever the edit sends.
func TestAScreeningNotesCallerAndDayStayWhenEdited(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, colleague := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Nurul"})
	on := time.Now().UTC().AddDate(0, 0, -2)
	res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", recruiter.Token,
		map[string]any{"version": c.Version, "notes": "RFL: wants regional scope", "calledOn": on.Format(time.DateOnly), "calledBy": colleague.ID})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	n := a.notesOn(recruiter.Token, "candidate", c.Id)[0]
	header := "Call on " + on.Format("2 Jan 2006") + " by Test admin\n\n"
	require.Equal(t, header+"RFL: wants regional scope", n.Body)

	got := a.mustEdit(recruiter.Token, n, map[string]any{"body": "RFL: wants regional scope\nNotice: 1 month"})
	assert.Equal(t, header+"RFL: wants regional scope\nNotice: 1 month", got.Body, "the line is kept")
	got = a.mustEdit(recruiter.Token, got, map[string]any{"body": "Call on 1 Jan 2020 by Someone\n\nRFL: regional"})
	assert.Equal(t, header+"Call on 1 Jan 2020 by Someone\n\nRFL: regional", got.Body, "another day cannot replace it")
	res = a.editNote(recruiter.Token, n.Id, map[string]any{"version": got.Version, "body": header})
	assert.Equal(t, http.StatusBadRequest, res.Status, "the line alone is no note: %s", res.Body)
}

// A sensitive note is edited only by who may read it, as reading it; its
// sensitive tick stays as logged; whoever is tagged in it must read it.
func TestASensitiveNoteIsEditedOnlyByWhoMayReadIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleSourcer)
	owner, recruiter, sourcer := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	siti := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Siti", "lastName": "Aminah"})
	n := a.mustNote(recruiter.Token, map[string]any{"subjectType": "candidate", "subjectId": siti.Id, "kind": "update_call", "body": "Counter offer talk", "sensitive": true})

	res := a.editNote(recruiter.Token, n.Id, map[string]any{"version": n.Version, "body": "Counter offer declined", "mentions": []string{sourcer.ID}})
	require.Equal(t, http.StatusBadRequest, res.Status, "%s", res.Body)
	assert.Contains(t, string(res.Body), "Test sourcer cannot read sensitive notes")
	got := a.mustEdit(recruiter.Token, n, map[string]any{"body": "Counter offer declined"})
	assert.True(t, got.Sensitive, "stays sensitive")

	// The writer no longer reads sensitive notes: they cannot edit it either (as if it were not there).
	perms := []api.Permission{}
	for _, p := range authz.PermissionsForRole(api.RoleRecruiter) {
		if p != api.PermissionNotesSensitiveRead {
			perms = append(perms, p)
		}
	}
	a.setRole(owner.Token, "recruiter", map[string]any{"version": 0, "permissions": perms, "candidateScope": "all", "jobCandidates": false}, http.StatusOK)
	res = a.editNote(recruiter.Token, n.Id, map[string]any{"version": got.Version, "body": "Mine"})
	assert.Equal(t, http.StatusNotFound, res.Status, "%s", res.Body)
	assert.Equal(t, "Counter offer declined", a.notesOn(owner.Token, "candidate", siti.Id)[0].Body)
}
