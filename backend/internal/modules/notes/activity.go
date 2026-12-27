package notes

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
)

// CallNote is a call logged as a note (a screening call, a reference check, a
// note of a call, a business development or update call, an internal
// interview or a client meeting), for each user's activity in reports.
type CallNote struct {
	ID, Kind, AuthorID     string   // kind: the note's
	Attendees              []string // who else joined (a client meeting or internal interview): credited too
	At                     time.Time
	SubjectType, SubjectID string // who it was with: a candidate, contact, company or job
}

// MaxReportCalls is the most calls one report read takes (the query's LIMIT):
// enough for a team's year and more, as the performance report covers years
// (1.146.1).
const MaxReportCalls = 200000

// ErrTooManyCalls is returned when a period holds more calls than one read
// takes (MaxReportCalls): the caller asks for a shorter period instead of
// counting some of them.
var ErrTooManyCalls = errors.New("notes: too many calls in the period")

// CallsLogged returns the calls logged as notes in [from, to) by these
// people (everyone's when none: written by one of them, or one of them joined
// it), each with who joined it, in the caller's transaction (sensitive ones
// only for those who may read them).
func (m *Module) CallsLogged(ctx context.Context, tx pgx.Tx, from, to time.Time, authors []string) ([]CallNote, error) {
	rows, err := store.New(tx).CallNotesBetween(ctx, store.CallNotesBetweenParams{FromTime: from, ToTime: to, AuthorIds: authors})
	if err == nil && len(rows) >= MaxReportCalls {
		return nil, ErrTooManyCalls
	}
	out := make([]CallNote, len(rows))
	for i, r := range rows {
		out[i] = CallNote{ID: r.ID, Kind: r.Kind, AuthorID: r.AuthorID, Attendees: r.AttendeeIds, At: r.CreatedAt, SubjectType: r.SubjectType, SubjectID: r.SubjectID}
	}
	return out, err
}

// PlainNote is a note that is not sensitive: its kind, words, when, and
// how a call ended ("" for none).
type PlainNote struct {
	ID, Kind, Body string
	At             time.Time
	Outcome        string
}

// RecentPlain returns a record's notes since a moment that are not
// sensitive (never a call's transcript), newest first (at most limit), in
// the caller's transaction: what the assistant's Catch me up reads (1.189.0).
// Sensitive notes are left out even for those who may read them.
func (m *Module) RecentPlain(ctx context.Context, tx pgx.Tx, subjectType, subjectID string, since time.Time, limit int32) ([]PlainNote, error) {
	rows, err := store.New(tx).RecentPlainNotes(ctx, store.RecentPlainNotesParams{SubjectType: subjectType, SubjectID: subjectID, Since: since, MaxRows: limit})
	out := make([]PlainNote, len(rows))
	for i, r := range rows {
		out[i] = PlainNote{ID: r.ID, Kind: r.Kind, Body: r.Body, At: r.CreatedAt, Outcome: deref(r.Outcome)}
	}
	return out, err
}

// LastContacts returns when someone was last in touch with each of these
// candidates, by the notes the user may read (calls, meetings, WhatsApp and
// plain notes, as the candidate page's Last contact counts them; none: left
// out), in the caller's transaction (who is worth a call again, 1.278.0).
func (m *Module) LastContacts(ctx context.Context, tx pgx.Tx, candidateIDs []string) (map[string]time.Time, error) {
	rows, err := store.New(tx).LastContactNotes(ctx, candidateIDs)
	out := make(map[string]time.Time, len(rows))
	for _, r := range rows {
		out[r.CandidateID] = r.At
	}
	return out, err
}
