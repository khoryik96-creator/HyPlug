package shortlists

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/shortlists/internal/store"
)

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0).
type mergeMoved struct {
	Places []string `json:"places,omitempty"`
}

// MoveCandidateKeeping moves a merged duplicate's places on links to the
// candidate kept and returns which (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	ids, err := store.New(tx).MoveShortlistCandidatesNoted(ctx, store.MoveShortlistCandidatesNotedParams{FromID: fromID, ToID: toID})
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Places: ids})
}

// MoveCandidateBack puts the places on links a merge moved back on fromID,
// or says one was removed since (candidates.UndoableMover).
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	back, err := store.New(tx).MoveShortlistCandidatesBack(ctx, store.MoveShortlistCandidatesBackParams{FromID: toID, ToID: fromID, Ids: mv.Places})
	if err != nil || len(back) == len(mv.Places) {
		return "", err
	}
	return "a client link they were on was changed", nil
}
