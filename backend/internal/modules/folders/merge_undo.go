package folders

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/folders/internal/store"
)

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// the folders whose place moved to the record kept, and the places dropped
// (folders that held both), kept whole.
type mergeMoved struct {
	Folders []string        `json:"folders,omitempty"`
	Dropped json.RawMessage `json:"dropped,omitempty"`
}

// MoveCandidateKeeping puts a merged duplicate's place in folders on the
// candidate kept (once in each folder) and returns what moved
// (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	q := store.New(tx)
	var mv mergeMoved
	var err error
	if mv.Folders, err = q.MoveItemsNoted(ctx, store.MoveItemsNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	dropped, err := q.DropItemNoted(ctx, fromID)
	if err != nil {
		return nil, err
	}
	if string(dropped) != "[]" {
		mv.Dropped = dropped
	}
	if len(mv.Folders) == 0 && mv.Dropped == nil {
		return nil, nil
	}
	return json.Marshal(mv)
}

// MoveCandidateBack puts the duplicate back in the folders a merge moved
// them out of (candidates.UndoableMover). A folder deleted since, or the
// candidate taken out of it since, is not a reason to refuse: they are in
// the folders still there.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	q := store.New(tx)
	if _, err := q.MoveItemsBack(ctx, store.MoveItemsBackParams{FromID: toID, ToID: fromID, FolderIds: mv.Folders}); err != nil {
		return "", err
	}
	if mv.Dropped != nil {
		if _, err := q.RestoreItems(ctx, mv.Dropped); err != nil {
			return "", err
		}
	}
	return "", nil
}
