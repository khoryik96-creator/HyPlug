package app_test

// What else reads the replies under a note (1.305.0): Catch me up, Bola's
// look-ups and a copy of a candidate's data. Being in touch and the reports
// do not: a reply is between colleagues.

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

func TestCatchMeUpReadsTheReplies(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, assistantOn)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter, api.RoleHiringManager)
	owner, token := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	r := a.catchUpRecord(token, tenant.ID, tenant.Users[api.RoleHiringManager].ID)
	before := a.plainCatchUp(token, "candidate", r.siti.Id, http.StatusOK)
	for _, n := range a.notesOn(owner, "candidate", r.siti.Id) {
		if n.Sensitive {
			a.mustReply(owner, n.Id, "Match the 7,431 she has.")
		} else if n.Kind == api.NoteKindCall {
			a.mustReply(owner, n.Id, "Ask Siti Tan about Shah Alam, on +60 12-345 6789. She wants 9000.")
		}
	}

	plain := a.plainCatchUp(token, "candidate", r.siti.Id, http.StatusOK)
	assert.Equal(t, 1, plain.Read.Replies, "not the one under a sensitive note")
	assert.Contains(t, plain.ReadText, "1 note, 1 call, 1 reply, 1 interview")
	assert.Equal(t, before.LastContact, plain.LastContact, "nobody was in touch")

	sent, answer := a.catchUpSent(token, "candidate", r.siti.Id)
	assert.Contains(t, catchUpPart(t, sent, "What colleagues replied under its notes"), "under: Call\n  Ask the candidate about Shah Alam, on [phone removed]. She wants [number].")
	assert.NotContains(t, sent, "7,431")
	assert.Contains(t, answer.Read.MustGet(), "1 reply")

	// Nor one under a whole recorded call, one older than what it reads, or
	// one under someone else's note.
	a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": r.siti.Id, "kind": "call", "body": "Rang again.", "transcript": "Hello, this is Siti."})
	kinds := []api.NoteKind{}
	for _, n := range a.notesOn(owner, "candidate", r.siti.Id) {
		if kinds = append(kinds, n.Kind); n.Kind == api.NoteKindTranscript {
			a.mustReply(owner, n.Id, "Listen from minute three.")
		} else if n.Body == "Rang again." {
			old := a.mustReply(owner, n.Id, "Long ago.")
			todaySQL(t, `UPDATE note_reply SET created_at = now() - interval '91 days' WHERE id = $1`, old.Id)
		}
	}
	require.Contains(t, kinds, api.NoteKindTranscript)
	other := a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": r.sj.candidates["Wei"].Id, "body": "Keen."})
	a.mustReply(owner, other.Id, "Ring him.")
	assert.Equal(t, 1, a.plainCatchUp(token, "candidate", r.siti.Id, http.StatusOK).Read.Replies)

	// Without the right to read notes, no replies either.
	a.setRole(owner, "recruiter", map[string]any{"version": 0, "permissions": without(authz.PermissionsForRole(api.RoleRecruiter), api.PermissionNotesRead),
		"candidateScope": "all", "jobCandidates": true}, http.StatusOK)
	assert.Zero(t, a.plainCatchUp(token, "candidate", r.siti.Id, http.StatusOK).Read.Replies)
	sent, _ = a.catchUpSent(token, "candidate", r.siti.Id)
	assert.NotContains(t, sent, "Shah Alam")
}

// Bola's look-up of notes gives what was replied under each, finds a note by
// a word of a reply, and tells the AI no name, phone or email of theirs.
func TestBolaLooksUpNotesWithTheirReplies(t *testing.T) {
	t.Parallel()
	d := newLookUpDesk(t)
	d.a.createCandidate(d.token, map[string]any{"firstName": "Hafiz", "lastName": "Ismail"}) // named in a reply, nowhere else
	var call api.Note
	for _, n := range d.a.notesOn(d.token, "candidate", d.dana.Id) {
		call = n
	}
	for i := range 6 {
		body := "Reply number " + string(rune('A'+i)) + "."
		if i == 0 {
			body += " Her passport, please: Hafiz Ismail has it."
		}
		d.a.mustReply(d.owner.Token, call.Id, body)
	}
	d.a.mustReply(d.owner.Token, call.Id, "Mei Tan rang: she would see her on Thursday.\nAsk her on +60 12-345 6789.")

	const by = `\n  Reply: [^;]+; By: Test owner: `
	thursday := by + `Contact \d+ rang: she would see her on Thursday\. Ask her on \[phone removed\]\.`
	latest := `\n  \(the latest 5 of 7 replies\)` + by + `Reply number C\.(?s:.*)` + by + `Reply number F\.` + thursday
	want := map[string]string{ // by what is searched for
		"":       latest,
		"keen":   latest, // said in the note itself
		"thursd": `\n  \(the latest 1 of 7 replies\)` + thursday,
		// The reply that says it, however many came after.
		"passport": `\n  \(1 of its 7 replies, with what was searched for\)` + by + `Reply number A\. Her passport, please: Candidate \d+ has it\.$`,
		"holiday":  `^[^\n]*: 0\.$`,
	}
	lines := []string{"notes | who: Dana Lim"}
	for search := range want {
		if search != "" {
			lines = append(lines, lines[0]+" | search: "+search)
		}
	}
	found, all := d.lookUp(t, d.token, lines...)
	require.Len(t, found, len(want))
	for line, text := range found {
		_, search, _ := strings.Cut(line, " | search: ")
		assert.Regexp(t, want[search], strings.TrimSpace(text), line)
		assert.NotContains(t, text, "Reply number B.", line)
	}
	for _, private := range []string{"Mei Tan", "345 6789", "Hafiz", "Ismail"} {
		assert.NotContains(t, all, private)
	}
}

func TestRepliesGoIntoACopyOfACandidatesData(t *testing.T) {
	t.Parallel()
	a := newTestApp(t)
	tenant := testutil.Current.NewTenant(t, api.RoleOwner, api.RoleRecruiter)
	owner, recruiter := tenant.Users[api.RoleOwner].Token, tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(recruiter, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	first := a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "screening", "body": "Strong IFRS."})
	a.mustNote(recruiter, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "body": "Notice: a month."})
	a.mustReply(owner, first.Id, "Put her forward.")
	a.mustReply(recruiter, first.Id, "Done.")

	res := a.request(http.MethodGet, "/v1/candidates/"+dana.Id+"/data-export", owner, nil)
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	var e api.CandidateDataExport
	res.JSON(&e)
	var got []string
	for _, s := range e.Sections {
		if s.Title != "Notes" {
			continue
		}
		for _, item := range s.Items {
			line := ""
			for _, f := range item.Fields[1:] { // after the day
				line += f.Label + ": " + f.Value + "; "
			}
			got = append(got, line)
		}
	}
	assert.Equal(t, []string{"By: Test recruiter; Kind: general; Note: Notice: a month.; ", "By: Test recruiter; Kind: screening; Note: Strong IFRS.; ",
		"By: Test owner; Kind: reply; Note: Put her forward.; ", "By: Test recruiter; Kind: reply; Note: Done.; "}, got, "each reply after the note it is under")
}

// A reply is no call and no being in touch: the lists' "last contact" and the
// reports stay as they were.
func TestAReplyIsNoCallAndNoBeingInTouch(t *testing.T) {
	t.Parallel()
	d := newListFacts(t)
	dana := d.createCandidate(d.token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	n := d.mustNote(d.token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "screening", "body": "Keen."})
	d.exec(`UPDATE note SET created_at = now() - interval '9 days' WHERE id = $1`, n.Id)
	report := func() string {
		res := d.request(http.MethodGet, "/v1/reports/performance?from="+klDay(t, 30)+"&to="+klDay(t, 0), d.tenant.Users[api.RoleOwner].Token, nil)
		require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
		return string(res.Body)
	}
	last, was := d.last(d.token, "candidate", dana.Id), report()
	require.Equal(t, map[string]string{dana.Id: "screening " + days(9)}, last)
	d.mustReply(d.tenant.Users[api.RoleOwner].Token, n.Id, "Put her forward.")
	d.mustReply(d.token, n.Id, "Done.")
	assert.Equal(t, last, d.last(d.token, "candidate", dana.Id))
	assert.Equal(t, was, report())
}
