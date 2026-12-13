package claims

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/claims/internal/store"
)

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0).
type mergeMoved struct {
	Claims []string `json:"claims,omitempty"`
}

// MoveCandidateKeeping moves the claims tagged to a merged duplicate to the
// candidate kept (everyone's, whoever merges) and returns which
// (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	var ids []string
	err := asSystem(ctx, tx, func(q *store.Queries) error {
		var err error
		ids, err = q.MoveCandidateClaimsNoted(ctx, store.MoveCandidateClaimsNotedParams{FromID: &fromID, ToID: &toID})
		return err
	})
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Claims: ids})
}

// MoveCandidateBack tags the claims a merge moved to fromID again
// (everyone's) (candidates.UndoableMover). A claim deleted or re-tagged
// since is left as it is: a claim is its maker's, not the candidate's.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	return "", asSystem(ctx, tx, func(q *store.Queries) error {
		_, err := q.MoveCandidateClaimsBack(ctx, store.MoveCandidateClaimsBackParams{FromID: &toID, ToID: &fromID, Ids: mv.Claims})
		return err
	})
}
