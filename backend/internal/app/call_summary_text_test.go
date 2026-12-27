package app_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/jobqueue"
	"github.com/khoryik96-creator/hiringplug/backend/internal/testutil"
)

// summaryAsked is what the AI is asked to summarise of a full call, and how
// urgent that is.
func summaryAsked(t *testing.T, noteID string) (text string, rank int) {
	t.Helper()
	require.NoError(t, testutil.Current.Admin.QueryRow(context.Background(),
		`SELECT payload->>'text', priority FROM job WHERE kind = 'call_summary.write' AND payload->>'noteId' = $1`, noteID).Scan(&text, &rank))
	return text, rank
}

// However a whole call is kept (with a screening call, a colleague's here;
// beside a note; as a note of its own; by a module), its summary is asked
// for as what someone waits for on screen, from the same text: without the
// line saying who made the call.
func TestASummaryIsAskedForFromTheSameTextHoweverTheCallIsKept(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	tenant := testutil.Current.NewTenant(t, api.RoleRecruiter, api.RoleAdmin)
	token := tenant.Users[api.RoleRecruiter].Token
	dana := a.createCandidate(token, map[string]any{"firstName": "Dana", "lastName": "Lim"})
	want := notes.SummaryText(summaryCall)
	require.Contains(t, want, "My notice is 1 month.")
	require.NotContains(t, want, "9,500")

	res := a.request(http.MethodPost, "/v1/candidates/"+dana.Id+"/screening-calls", token, map[string]any{"version": dana.Version,
		"notes": "RFL: No growth since the merger.", "transcript": summaryCall, "calledBy": tenant.Users[api.RoleAdmin].ID,
		"calledOn": time.Now().UTC().AddDate(0, 0, -1).Format(time.DateOnly)})
	require.Equal(t, http.StatusOK, res.Status, "%s", res.Body)
	a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "call", "body": "Called about the role", "transcript": summaryCall})
	a.mustNote(token, map[string]any{"subjectType": "candidate", "subjectId": dana.Id, "kind": "transcript", "body": summaryCall})
	recruiter := authz.NewPrincipal(tenant.ID, tenant.Users[api.RoleRecruiter].ID, "", "Arif Rahman", api.RoleRecruiter)
	add := func(forSummary string) (id string) { // as a module keeps one, in its own transaction
		t.Helper()
		require.NoError(t, database.InTx(t.Context(), a.deps.Pool, recruiter, func(tx pgx.Tx) (err error) {
			id, err = a.modules.Notes.AddCall(t.Context(), tx, recruiter, "candidate", dana.Id, "Call on 8 Nov 2026 by Arif Rahman\n\n"+summaryCall, forSummary)
			return err
		}))
		return id
	}
	add("")

	whole := 0
	for _, n := range a.notesOn(token, "candidate", dana.Id) {
		if n.Kind != api.NoteKindTranscript {
			continue
		}
		whole++
		assert.Equal(t, want, notes.SummaryText(n.Body), "the line over it does not count")
		text, rank := summaryAsked(t, n.Id)
		assert.Equal(t, want, text, n.Body[:20])
		assert.Equal(t, jobqueue.RankHigh, rank, "someone waits for it")
	}
	assert.Equal(t, 4, whole)

	text, _ := summaryAsked(t, add("Made beforehand."))
	assert.Equal(t, "Made beforehand.", text, "never made again in the transaction")
}

// poolAsked are the notes as the screening call uses them, saying how many
// database connections were in use when the call's text for its summary was
// made.
type poolAsked struct {
	*notes.Module
	inUse func() int32
	seen  []int32
}

func (p *poolAsked) CallForSummary(transcript string) string {
	p.seen = append(p.seen, p.inUse())
	return p.Module.CallForSummary(transcript) + " Made beforehand."
}

// A long call's text for its summary takes a tenth of a second of processor:
// a screening call makes it once, before its transaction, holding no
// database connection meanwhile.
func TestAScreeningCallMakesItsSummarysTextBeforeItsTransaction(t *testing.T) {
	t.Parallel()
	a := newTestApp(t, matchingOn)
	asked := &poolAsked{Module: a.modules.Notes, inUse: func() int32 { return a.deps.Pool.Stat().AcquiredConns() }}
	a.modules.Candidates.WriteNotesWith(asked)
	token := testutil.Current.NewTenant(t, api.RoleRecruiter).Users[api.RoleRecruiter].Token
	call := fullCallOf(t, a, token, "Dana")
	assert.Equal(t, []int32{0}, asked.seen)
	text, _ := summaryAsked(t, call.Id)
	assert.Equal(t, notes.SummaryText(summaryCall)+" Made beforehand.", text)
}
