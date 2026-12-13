package intake

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/intake/internal/store"
)

// MoveCandidate points the import files that made a merged duplicate to the
// candidate kept, in the merge's transaction.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// the import files, and those already marked merged before.
type mergeMoved struct {
	Items     []string `json:"items,omitempty"`
	WasMerged []string `json:"wasMerged,omitempty"`
}

// MoveCandidateKeeping moves as MoveCandidate does and returns which import
// files moved (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	rows, err := store.New(tx).MoveImportItemsNoted(ctx, store.MoveImportItemsNotedParams{FromID: fromID, ToID: toID})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	var mv mergeMoved
	for _, r := range rows {
		mv.Items = append(mv.Items, r.ID)
		if r.WasMerged {
			mv.WasMerged = append(mv.WasMerged, r.ID)
		}
	}
	return json.Marshal(mv)
}

// MoveCandidateBack points the import files a merge moved back to fromID, as
// they were (candidates.UndoableMover). An import file deleted since (its
// import cleared) changes nothing about the candidate: not a reason to refuse.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	if mv.WasMerged == nil {
		mv.WasMerged = []string{}
	}
	_, err := store.New(tx).MoveImportItemsBack(ctx, store.MoveImportItemsBackParams{FromID: toID, ToID: fromID, Ids: mv.Items, WasMerged: mv.WasMerged})
	return "", err
}
