package privacy

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/privacy/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// requests by id; the duplicate's consent and the kept candidate's before,
// whole, with the kept candidate's version after (when the merge changed it).
type mergeMoved struct {
	Requests   []string        `json:"requests,omitempty"`
	Consent    json.RawMessage `json:"consent,omitempty"`
	KeptBefore json.RawMessage `json:"keptBefore,omitempty"`
	KeptAfter  *int32          `json:"keptAfter,omitempty"`
}

// MoveCandidateKeeping moves as MoveCandidate does and returns what moved
// (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	q := store.New(tx)
	var mv mergeMoved
	var err error
	if mv.Requests, err = q.MoveRequestsNoted(ctx, store.MoveRequestsNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if mv.Consent, err = q.ConsentSnapshot(ctx, fromID); database.IsNoRows(err) {
		mv.Consent = nil
	} else if err != nil {
		return nil, err
	}
	if mv.KeptBefore, err = q.ConsentSnapshot(ctx, toID); database.IsNoRows(err) {
		mv.KeptBefore = nil
	} else if err != nil {
		return nil, err
	}
	changed, err := m.moveConsent(ctx, q, fromID, toID)
	if err != nil {
		return nil, err
	}
	if changed {
		row, err := q.GetConsent(ctx, toID)
		if err != nil {
			return nil, err
		}
		mv.KeptAfter = &row.Version
	}
	if len(mv.Requests) == 0 && mv.Consent == nil {
		return nil, nil
	}
	return json.Marshal(mv)
}

// moveConsent takes the duplicate's consent and gives it to the candidate
// who stays when it changes theirs (withdrawn consent wins).
func (m *Module) moveConsent(ctx context.Context, q *store.Queries, fromID, toID string) (bool, error) {
	moving, err := q.TakeConsent(ctx, fromID)
	if database.IsNoRows(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	var staying *Consent
	if row, err := q.GetConsent(ctx, toID); err == nil {
		c := consentFromRow(row)
		staying = &c
	} else if !database.IsNoRows(err) {
		return false, err
	}
	out, changed := Merged(consentFromRow(moving), staying)
	if !changed {
		return false, nil
	}
	return true, q.PutConsent(ctx, store.PutConsentParams{
		CandidateID: toID, Status: out.Status, Method: out.Method, Day: toDate(out.Day), Note: out.Note, RecordedBy: out.RecordedBy,
	})
}

// MoveCandidateBack puts the requests a merge moved back on fromID, gives
// each their consent back as it was, or says what changed since
// (candidates.UndoableMover): a request deleted, or the kept candidate's
// consent recorded again.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	q := store.New(tx)
	back, err := q.MoveRequestsBack(ctx, store.MoveRequestsBackParams{FromID: toID, ToID: fromID, Ids: mv.Requests})
	if err != nil {
		return "", err
	}
	if len(back) < len(mv.Requests) {
		return "a privacy request that moved was deleted", nil
	}
	if mv.KeptAfter != nil {
		row, err := q.GetConsent(ctx, toID)
		switch {
		case database.IsNoRows(err):
			return "the consent of the candidate kept was recorded again", nil
		case err != nil:
			return "", err
		case row.Version != *mv.KeptAfter:
			return "the consent of the candidate kept was recorded again", nil
		}
		if _, err := q.TakeConsent(ctx, toID); err != nil {
			return "", err
		}
		if mv.KeptBefore != nil {
			if err := q.RestoreConsent(ctx, mv.KeptBefore); err != nil {
				return "", err
			}
		}
	}
	if mv.Consent != nil {
		return "", q.RestoreConsent(ctx, mv.Consent)
	}
	return "", nil
}
