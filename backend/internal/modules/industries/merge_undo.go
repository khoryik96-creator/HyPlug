package industries

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/industries/internal/store"
)

// mergeMoved is what a candidate merge changed here, to be put back
// (1.192.0): the kept candidate's industries before and after (the
// duplicate keeps its own, so only the kept candidate's change).
type mergeMoved struct {
	Before api.IndustrySelections `json:"before"`
	After  api.IndustrySelections `json:"after"`
}

// MoveCandidateKeeping gives the candidate kept the duplicate's industries
// too, as MoveCandidate does, and returns theirs before and after
// (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	before, err := m.service.readIn(ctx, tx, "candidate", toID)
	if err != nil {
		return nil, err
	}
	if err := m.service.moveSubject(ctx, tx, "candidate", fromID, toID); err != nil {
		return nil, err
	}
	after, err := m.service.readIn(ctx, tx, "candidate", toID)
	if err != nil || sameSelections(before, after) {
		return nil, err
	}
	return json.Marshal(mergeMoved{Before: before, After: after})
}

// MoveCandidateBack gives the candidate kept their industries before the
// merge back, unless they were changed since (then theirs stay: the
// duplicate's own were never taken away) (candidates.UndoableMover).
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, _, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	now, err := m.service.readIn(ctx, tx, "candidate", toID)
	if err != nil || !sameSelections(now, mv.After) {
		return "", err
	}
	return "", writeSelections(ctx, store.New(tx), "candidate", toID, mv.Before)
}

func sameSelections(a, b api.IndustrySelections) bool {
	x, y := slices.Clone(a.Ids), slices.Clone(b.Ids)
	slices.Sort(x)
	slices.Sort(y)
	return slices.Equal(x, y) && (a.PrimaryId == nil) == (b.PrimaryId == nil) && (a.PrimaryId == nil || *a.PrimaryId == *b.PrimaryId)
}
