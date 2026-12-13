package emails

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/store"
)

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// emails by id, shortlist mentions by email, and the mentions dropped (a
// shortlist that named both) kept whole.
type mergeMoved struct {
	Emails     []string        `json:"emails,omitempty"`
	Shortlists []string        `json:"shortlists,omitempty"`
	Dropped    json.RawMessage `json:"dropped,omitempty"`
}

// MoveCandidateKeeping moves a merged duplicate's emails and shortlist
// mentions to the candidate kept (a shortlist that named both keeps the one
// kept, once) and returns what moved (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	q := store.New(tx)
	var mv mergeMoved
	var err error
	if mv.Emails, err = q.MoveEmailsToCandidateNoted(ctx, store.MoveEmailsToCandidateNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	dropped, err := q.DropShortlistDuplicatesNoted(ctx, store.DropShortlistDuplicatesNotedParams{FromID: fromID, ToID: toID})
	if err != nil {
		return nil, err
	}
	if string(dropped) != "[]" {
		mv.Dropped = dropped
	}
	if mv.Shortlists, err = q.MoveShortlistsToCandidateNoted(ctx, store.MoveShortlistsToCandidateNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if len(mv.Emails) == 0 && len(mv.Shortlists) == 0 && mv.Dropped == nil {
		return nil, nil
	}
	return json.Marshal(mv)
}

// MoveCandidateBack puts the emails and shortlist mentions a merge moved back
// on fromID, and the mentions it dropped, or says an email was deleted since
// (candidates.UndoableMover).
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	q := store.New(tx)
	back, err := q.MoveEmailsBack(ctx, store.MoveEmailsBackParams{FromID: toID, ToID: fromID, Ids: mv.Emails})
	if err != nil {
		return "", err
	}
	if len(back) < len(mv.Emails) {
		return "an email that moved was deleted", nil
	}
	if _, err := q.MoveShortlistsBack(ctx, store.MoveShortlistsBackParams{FromID: toID, ToID: fromID, EmailIds: mv.Shortlists}); err != nil {
		return "", err
	}
	if mv.Dropped != nil {
		if _, err := q.RestoreShortlistMentions(ctx, mv.Dropped); err != nil {
			return "", err
		}
	}
	return "", nil
}
