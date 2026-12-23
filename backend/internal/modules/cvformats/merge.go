package cvformats

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/cvformats/internal/store"
)

// MoveCandidate moves a merged duplicate's formatting runs (and what is
// known of how their CVs were made) to the candidate kept, in the merge's
// transaction.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// CV Studio runs by id, formatted CVs and Word-like edits by document.
type mergeMoved struct {
	Runs      []string `json:"runs,omitempty"`
	Formatted []string `json:"formatted,omitempty"`
	Edits     []string `json:"edits,omitempty"`
	Leaks     []string `json:"leaks,omitempty"` // CVs that showed contact details, by document
}

// MoveCandidateKeeping moves as MoveCandidate does and returns what moved
// (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	q := store.New(tx)
	var mv mergeMoved
	var err error
	if mv.Runs, err = q.MoveStudioCvsNoted(ctx, store.MoveStudioCvsNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if mv.Formatted, err = q.MoveFormattedCvsNoted(ctx, store.MoveFormattedCvsNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if mv.Edits, err = q.MoveOfficeEditsNoted(ctx, store.MoveOfficeEditsNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if mv.Leaks, err = q.MoveContactLeaksNoted(ctx, store.MoveContactLeaksNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if len(mv.Runs)+len(mv.Formatted)+len(mv.Edits)+len(mv.Leaks) == 0 {
		return nil, nil
	}
	return json.Marshal(mv)
}

// MoveCandidateBack puts what a merge moved back on fromID, or says what was
// deleted since (candidates.UndoableMover).
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	q := store.New(tx)
	runs, err := q.MoveStudioCvsBack(ctx, store.MoveStudioCvsBackParams{FromID: toID, ToID: fromID, Ids: mv.Runs})
	if err != nil {
		return "", err
	}
	formatted, err := q.MoveFormattedCvsBack(ctx, store.MoveFormattedCvsBackParams{FromID: toID, ToID: fromID, DocumentIds: mv.Formatted})
	if err != nil {
		return "", err
	}
	edits, err := q.MoveOfficeEditsBack(ctx, store.MoveOfficeEditsBackParams{FromID: toID, ToID: fromID, DocumentIds: mv.Edits})
	if err != nil {
		return "", err
	}
	if _, err := q.MoveContactLeaksBack(ctx, store.MoveContactLeaksBackParams{FromID: toID, ToID: fromID, DocumentIds: mv.Leaks}); err != nil {
		return "", err
	}
	if len(runs) < len(mv.Runs) || len(formatted) < len(mv.Formatted) || len(edits) < len(mv.Edits) {
		return "a formatted CV that moved was deleted", nil
	}
	return "", nil
}
