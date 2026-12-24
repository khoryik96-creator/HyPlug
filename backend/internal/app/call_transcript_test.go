package app_test

// A recorded call (both sides): sorted into short notes, and kept whole as a
// sensitive note beside the call's own.

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/oapi-codegen/nullable"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// call is an invented call, long enough to be more than a person's own notes
// may be (20,000 characters), with its salary said in words and in figures.
func call() string {
	talk := strings.Repeat("Okay, and how was the weekend? It was fine, we went to the beach with the kids. ", 300)
	return "So what made you look? No growth since the merger. And now? I'm on eight thousand two hundred, " +
		"with 2 months bonus. Expecting around RM 9,500. " + talk
}

func (a *testApp) notesFor(token, candidateID string) api.NoteList {
	a.t.Helper()
	var notes api.NoteList
	res := a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+candidateID, token, nil)
	require.Equal(a.t, http.StatusOK, res.Status, "%s", res.Body)
	res.JSON(&notes)
	return notes
}

// A recorded call is sorted into short notes: it may be far longer than notes,
// no amount reaches the AI (in figures or words), and the small talk's numbers
// may be left out of the answer.
func TestARecordedCallIsSortedIntoShortNotesWithoutItsAmounts(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	aiConn := aiConnFor(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	text := call()
	require.Greater(t, len(text), 20000)

	tooLong := a.sortNotes(token, text)
	require.Equal(t, http.StatusBadRequest, tooLong.Status, "a person's own notes stay at 20,000 characters")
	assert.Contains(t, string(tooLong.Body), "too long to sort at once")

	res := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": text, "sections": callSections, "kind": "call"})
	require.Equal(t, http.StatusAccepted, res.Status, "%s", res.Body)
	var started api.DictationSort
	res.JSON(&started)

	job := claimAIJobWhere(t, aiConn, "sortId", started.Id)
	var asked api.DictationSortJob
	require.NoError(t, json.Unmarshal(job.Payload, &asked))
	require.NotNil(t, asked.Kind)
	assert.Equal(t, api.DictationNotesKindCall, *asked.Kind, "the AI is told it is a recorded call")
	for _, amount := range []string{"eight thousand two hundred", "9,500"} {
		assert.NotContains(t, asked.Text, amount, "no amount reaches the AI")
	}
	assert.Contains(t, asked.Text, "I'm on ⟨1⟩, with ⟨2⟩ months bonus. Expecting around RM ⟨3⟩.")

	answerAIJob(t, a, aiConn, job, api.JobKindDictationSorted, api.DictationSortedJob{
		SortId: started.Id,
		Sections: []api.DictationSortedText{
			{Key: "rfl", Text: "No growth since the merger."}, {Key: "current_salary", Text: "⟨1⟩ basic"},
			{Key: "expected_salary", Text: "Around RM ⟨3⟩."},
		},
		Other: nullable.NewNullNullable[string](), Error: nullable.NewNullNullable[string](), Model: nullable.NewNullNullable[string](),
	})
	got := a.notesSort(token, started.Id)
	require.Equal(t, api.DictationSortStatusDone, got.Status, "the bonus months were left out of the short notes: still sorted")
	assert.Equal(t, []api.DictationSortedText{
		{Key: "rfl", Text: "No growth since the merger."}, {Key: "current_salary", Text: "eight thousand two hundred basic"},
		{Key: "expected_salary", Text: "Around RM 9,500."},
	}, got.Sections)

	var kind string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT changes->>'kind' FROM audit_log WHERE entity_id = $1`, started.Id).Scan(&kind))
	assert.Equal(t, "call", kind)
}

// A screening call keeps the whole call as its own sensitive note, in the
// same step as the call's notes; roles that may not see sensitive notes may
// not keep one, and do not see one kept.
func TestAScreeningCallKeepsTheWholeCallAsASensitiveNote(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleSourcer)
	recruiter, sourcer := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleSourcer]
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Nurul"})
	path := "/v1/candidates/" + c.Id + "/screening-calls"
	whole := call()
	require.Greater(t, len(whole), 10000, "longer than other notes may be")

	res := a.request(http.MethodPost, path, recruiter.Token, map[string]any{"version": c.Version, "notes": "RFL: No growth since the merger.", "transcript": whole})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var out api.ScreeningCallResult
	res.JSON(&out)
	require.True(t, out.TranscriptNoteId.IsSpecified() && !out.TranscriptNoteId.IsNull())

	notes := a.notesFor(recruiter.Token, c.Id).Items
	require.Len(t, notes, 2)
	byKind := map[api.NoteKind]api.Note{}
	for _, n := range notes {
		byKind[n.Kind] = n
	}
	assert.False(t, byKind[api.NoteKindScreening].Sensitive, "the call's notes are as asked")
	kept := byKind[api.NoteKindTranscript]
	assert.True(t, kept.Sensitive, "the whole call is always sensitive")
	assert.Equal(t, strings.TrimSpace(whole), kept.Body)
	assert.Equal(t, out.TranscriptNoteId.MustGet(), kept.Id)

	// The call names its full call, so Notes and activity shows it under the call's own note.
	listed := a.request(http.MethodGet, path, recruiter.Token, nil)
	require.Equal(t, http.StatusOK, listed.Status, "%s", listed.Body)
	var calls api.ScreeningCallList
	listed.JSON(&calls)
	require.Len(t, calls.Items, 1)
	assert.Equal(t, byKind[api.NoteKindScreening].Id, calls.Items[0].NoteId.MustGet())
	assert.Equal(t, kept.Id, calls.Items[0].TranscriptNoteId.MustGet(), "the call's full call")

	other := a.notesFor(sourcer.Token, c.Id)
	assert.Len(t, other.Items, 1, "a role without sensitive notes does not see the call")
	assert.Equal(t, 1, other.HiddenSensitive)

	var audit string
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT string_agg(changes::text, ' ') FROM audit_log WHERE entity_id = $1`, c.Id).Scan(&audit))
	assert.NotContains(t, audit, "eight thousand", "the call is never copied into the audit log")
	assert.Contains(t, audit, `"transcript": true`)

	refused := a.request(http.MethodPost, path, sourcer.Token, map[string]any{"version": out.Candidate.Version, "notes": "Spoke again", "transcript": "Hello"})
	require.Equal(t, http.StatusForbidden, refused.Status, "%s", refused.Body)
	assert.Len(t, a.notesFor(recruiter.Token, c.Id).Items, 2, "nothing of a refused call is saved")
}

// A reference check keeps its whole call the same way, both notes or neither.
func TestAReferenceCheckKeepsItsWholeCallOrNothing(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	c := a.createCandidate(token, map[string]any{"firstName": "Aina"})
	note := func(transcript string) *response {
		return a.request(http.MethodPost, "/v1/notes", token, map[string]any{
			"subjectType": "candidate", "subjectId": c.Id, "kind": "reference", "body": "Would rehire: yes", "transcript": transcript,
		})
	}

	tooLong := note(strings.Repeat("a", 100001))
	require.Equal(t, http.StatusBadRequest, tooLong.Status, "%s", tooLong.Body)
	assert.Empty(t, a.notesFor(token, c.Id).Items, "the reference note is not saved without its call")

	res := note("Hi, I'm calling about Aina. She reported to me for three years. Would you rehire her? Yes.")
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var saved api.Note
	res.JSON(&saved)
	assert.Equal(t, api.NoteKindReference, saved.Kind)
	notes := a.notesFor(token, c.Id).Items
	require.Len(t, notes, 2)
	kinds := []api.NoteKind{notes[0].Kind, notes[1].Kind}
	assert.ElementsMatch(t, []api.NoteKind{api.NoteKindReference, api.NoteKindTranscript}, kinds)
}

// A business development or update call with a client's contact is a note
// of its own kind on the contact, and keeps its whole recorded call beside it
// as a reference check does.
func TestAContactsCallKeepsItsWholeCall(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	company := a.createCompany(token, map[string]any{"name": "Maju Foods Sdn Bhd"})
	hr := a.createContact(token, map[string]any{"companyId": company.Id, "firstName": "Aisyah", "lastName": "Rahman"})
	for _, kind := range []api.NoteKind{api.NoteKindBdCall, api.NoteKindUpdateCall} {
		res := a.request(http.MethodPost, "/v1/notes", token, map[string]any{
			"subjectType": "contact", "subjectId": hr.Id, "kind": kind, "body": "Hiring needs (roles, headcount, seniority): two finance managers",
			"transcript": "How many roles this quarter? Two finance managers, by March.",
		})
		require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
		var saved api.Note
		res.JSON(&saved)
		assert.Equal(t, kind, saved.Kind)
	}
	var notes api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=contact&subjectId="+hr.Id, token, nil).JSON(&notes)
	kinds := map[api.NoteKind]int{}
	for _, n := range notes.Items {
		kinds[n.Kind]++
	}
	assert.Equal(t, map[api.NoteKind]int{api.NoteKindBdCall: 1, api.NoteKindUpdateCall: 1, api.NoteKindTranscript: 2}, kinds)
}

// A candidate's update call: its own sections, which a company can change
// in Settings (the list is new in 1.102.0), saved on the candidate as an
// update call with the whole call kept.
func TestACandidatesUpdateCall(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	res := a.request(http.MethodPut, "/v1/settings/fields/lists/candidate_update_call", owner, map[string]any{"options": []map[string]any{
		{"key": "interest", "label": "Interest and motivation", "hidden": false},
		{"key": "interviews", "label": "Interviews elsewhere", "hidden": false},
		{"key": "availability", "label": "Availability and notice", "hidden": false},
		{"key": "feedback", "label": "Feedback", "hidden": true},
		{"key": "next_steps", "label": "Next steps", "hidden": false},
		{"label": "Counter-offer risk", "hidden": false},
	}})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var fields api.FieldSettings
	a.request(http.MethodGet, "/v1/settings/fields", token, nil).JSON(&fields)
	var sections []string
	for _, l := range fields.Lists {
		if l.Name == api.FieldListNameCandidateUpdateCall {
			for _, o := range l.Options {
				if !o.Hidden {
					sections = append(sections, o.Label)
				}
			}
		}
	}
	assert.Equal(t, []string{"Interest and motivation", "Interviews elsewhere", "Availability and notice", "Next steps", "Counter-offer risk"}, sections,
		"renamed, hidden and added like any other list")

	nurul := a.createCandidate(token, map[string]any{"firstName": "Nurul", "lastName": "Huda"})
	res = a.request(http.MethodPost, "/v1/notes", token, map[string]any{
		"subjectType": "candidate", "subjectId": nurul.Id, "kind": api.NoteKindUpdateCall, "body": "Interviews elsewhere: final round at a bank on Friday",
		"transcript": "Any other interviews? A final round at a bank on Friday.",
	})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)
	var notes api.NoteList
	a.request(http.MethodGet, "/v1/notes?subjectType=candidate&subjectId="+nurul.Id, token, nil).JSON(&notes)
	kinds := map[api.NoteKind]int{}
	for _, n := range notes.Items {
		kinds[n.Kind]++
	}
	assert.Equal(t, map[api.NoteKind]int{api.NoteKindUpdateCall: 1, api.NoteKindTranscript: 1}, kinds)
}

// A kept call holds the salary talk: a role with sensitive notes but not
// salaries neither keeps one nor sees one kept, and the database holds it so.
func TestAKeptCallNeedsTheSalaryPermissionToo(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleAdmin)
	owner, recruiter, admin := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	c := a.createCandidate(admin.Token, map[string]any{"firstName": "Nurul"})
	res := a.request(http.MethodPost, "/v1/notes", admin.Token, map[string]any{
		"subjectType": "candidate", "subjectId": c.Id, "kind": "screening", "body": "RFL: no growth", "transcript": "I'm on 8,200 basic.",
	})
	require.Equal(t, http.StatusCreated, res.Status, "%s", res.Body)

	noSalaries := a.namedRole(owner.Token, "Recruiter without salaries", "recruiter",
		withoutPerms(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionPlacementsFeesRead))
	moved := a.request(http.MethodPatch, "/v1/team/"+recruiter.ID, owner.Token, map[string]any{"namedRoleId": noSalaries.Id})
	require.Equal(t, http.StatusOK, moved.Status, "%s", moved.Body)
	require.Contains(t, a.me(recruiter.Token).Permissions, api.PermissionNotesSensitiveRead)

	seen := a.notesFor(recruiter.Token, c.Id)
	require.Len(t, seen.Items, 1, "the kept call is not shown")
	assert.Equal(t, api.NoteKindScreening, seen.Items[0].Kind)
	assert.Equal(t, 1, seen.HiddenSensitive, "and is counted as hidden")

	refused := a.request(http.MethodPost, "/v1/notes", recruiter.Token, map[string]any{
		"subjectType": "candidate", "subjectId": c.Id, "kind": "reference", "body": "Would rehire", "transcript": "Expecting 9,500.",
	})
	require.Equal(t, http.StatusForbidden, refused.Status, "%s", refused.Body)
	direct := a.request(http.MethodPost, "/v1/notes", recruiter.Token, map[string]any{
		"subjectType": "candidate", "subjectId": c.Id, "kind": "transcript", "body": "Expecting 9,500.",
	})
	require.Equal(t, http.StatusForbidden, direct.Status, "%s", direct.Body)
	screened := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", recruiter.Token,
		map[string]any{"version": c.Version, "notes": "Spoke again", "transcript": "Expecting 9,500."})
	require.Equal(t, http.StatusForbidden, screened.Status, "%s", screened.Body)
	assert.Len(t, a.notesFor(admin.Token, c.Id).Items, 2, "nothing more was saved")
}

// A call logged for a colleague keeps its whole 100,000 characters: the line
// saying who made the call and when does not push it over.
func TestAWholeCallAtItsLimitIsKeptWithWhoMadeIt(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	recruiter, colleague := tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	c := a.createCandidate(recruiter.Token, map[string]any{"firstName": "Nurul"})
	whole := strings.Repeat("a", 100000)
	res := a.request(http.MethodPost, "/v1/candidates/"+c.Id+"/screening-calls", recruiter.Token,
		map[string]any{"version": c.Version, "transcript": whole, "calledBy": colleague.ID})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var kept api.Note
	for _, n := range a.notesFor(recruiter.Token, c.Id).Items {
		if n.Kind == api.NoteKindTranscript {
			kept = n
		}
	}
	assert.True(t, strings.HasPrefix(kept.Body, "Call on "), "says who made the call")
	assert.True(t, strings.HasSuffix(kept.Body, whole))
}

// A recorded call cannot be sorted in parts, so it may hide more numbers
// than a person's own notes.
func TestARecordedCallMayHideMoreNumbers(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter)
	token := tenant.Users[api.RoleRecruiter].Token
	text := strings.Repeat("Call me at 012 345 6789. ", 200) // 600 numbers
	notes := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": text, "sections": callSections})
	require.Equal(t, http.StatusBadRequest, notes.Status, "%s", notes.Body)
	asCall := a.request(http.MethodPost, "/v1/dictations/sorts", token, map[string]any{"text": text, "sections": callSections, "kind": "call"})
	require.Equal(t, http.StatusAccepted, asCall.Status, "%s", asCall.Body)
}

// Merging a duplicate moves its kept call too, even for someone who may
// merge but not read it: it is not left on the duplicate, deleted with it.
func TestAMergeMovesAKeptCallItsMergerCannotRead(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleAdmin)
	owner, recruiter, admin := tenant.Users[api.RoleOwner], tenant.Users[api.RoleRecruiter], tenant.Users[api.RoleAdmin]
	keep := a.createCandidate(admin.Token, map[string]any{"firstName": "Nurul", "lastName": "Hidayah"})
	dup := a.createCandidate(admin.Token, map[string]any{"firstName": "Nurul", "lastName": "H."})
	res := a.request(http.MethodPost, "/v1/candidates/"+dup.Id+"/screening-calls", admin.Token,
		map[string]any{"version": dup.Version, "notes": "RFL: no growth", "transcript": "I'm on 8,200 basic."})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)

	noSalaries := a.namedRole(owner.Token, "Merger without salaries", "recruiter",
		withoutPerms(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionCandidatesCompensationRead, api.PermissionPlacementsFeesRead))
	require.Equal(t, http.StatusOK, a.request(http.MethodPatch, "/v1/team/"+recruiter.ID, owner.Token, map[string]any{"namedRoleId": noSalaries.Id}).Status)
	merged := a.request(http.MethodPost, "/v1/candidates/"+keep.Id+"/merge", recruiter.Token, map[string]any{"duplicateId": dup.Id, "version": keep.Version})
	require.Equal(t, http.StatusOK, merged.Status, "%s", merged.Body)

	kinds := []api.NoteKind{}
	for _, n := range a.notesFor(admin.Token, keep.Id).Items {
		kinds = append(kinds, n.Kind)
	}
	assert.ElementsMatch(t, []api.NoteKind{api.NoteKindScreening, api.NoteKindTranscript}, kinds, "the kept call came with the merge")
}
