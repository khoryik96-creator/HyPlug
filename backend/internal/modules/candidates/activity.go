package candidates

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
)

// CallMade is a screening call as reports count it: who made it, the day
// it was, and the note written with it (nil when none).
type CallMade struct {
	ID, CandidateID string
	CalledBy        string
	CalledOn        time.Time
	NoteID          *string
}

// ForgetCallOf marks removed the screening call whose note was deleted (or,
// with no note, its whole recording), in the notes module's transaction: it
// no longer counts as a call made or shows among the candidate's calls, but
// is kept, so its salary snapshot and the date the salary follows stay.
func (m *Module) ForgetCallOf(ctx context.Context, tx pgx.Tx, noteID string) error {
	removed, err := store.New(tx).RemoveScreeningCallOfNote(ctx, noteID)
	if err != nil {
		return err
	}
	for _, r := range removed {
		if err := audit.Record(ctx, tx, audit.Entry{
			Action: "candidate.screening_call_removed", EntityType: "candidate", EntityID: r.CandidateID,
			Changes: map[string]any{"callId": r.ID, "noteId": noteID},
		}); err != nil {
			return err
		}
	}
	return nil
}

// ScreeningCallsBetween returns the screening calls made between two days
// (inclusive), in the caller's transaction.
func (m *Module) ScreeningCallsBetween(ctx context.Context, tx pgx.Tx, fromDay, toDay time.Time) ([]CallMade, error) {
	rows, err := store.New(tx).ScreeningCallsBetween(ctx, store.ScreeningCallsBetweenParams{
		FromDay: pgtype.Date{Time: fromDay, Valid: true}, ToDay: pgtype.Date{Time: toDay, Valid: true},
	})
	out := make([]CallMade, len(rows))
	for i, r := range rows {
		out[i] = CallMade{ID: r.ID, CandidateID: r.CandidateID, CalledBy: r.CalledBy, CalledOn: r.CalledOn.Time, NoteID: r.NoteID}
	}
	return out, err
}

// ScreeningCallNotes returns those of some notes that were written with a
// screening call, in the caller's transaction.
func (m *Module) ScreeningCallNotes(ctx context.Context, tx pgx.Tx, noteIDs []string) ([]string, error) {
	return store.New(tx).ScreeningCallNoteIDs(ctx, noteIDs)
}
