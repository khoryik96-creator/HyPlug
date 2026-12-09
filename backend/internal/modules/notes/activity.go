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
