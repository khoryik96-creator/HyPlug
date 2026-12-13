package scheduling

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/scheduling/internal/store"
)

// MoveCandidate moves a merged duplicate's booking links to the candidate
// kept, in the merge's transaction: a link already sent keeps working.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0).
type mergeMoved struct {
	Links []string `json:"links,omitempty"`
}

// MoveCandidateKeeping moves as MoveCandidate does and returns which booking
// links moved (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	ids, err := store.New(tx).MoveBookingLinksNoted(ctx, store.MoveBookingLinksNotedParams{FromID: fromID, ToID: toID})
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Links: ids})
}

// MoveCandidateBack puts the booking links a merge moved back on fromID, or
// says one was deleted since (candidates.UndoableMover).
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	back, err := store.New(tx).MoveBookingLinksBack(ctx, store.MoveBookingLinksBackParams{FromID: toID, ToID: fromID, Ids: mv.Links})
	if err != nil || len(back) == len(mv.Links) {
		return "", err
	}
	return "a booking link that moved was deleted", nil
}
