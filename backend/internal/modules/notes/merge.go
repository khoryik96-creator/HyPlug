package notes

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
)

// MoveCandidate moves the notes about candidate fromID to toID (sensitive
// ones and kept calls too, whoever merges: 00232), inside the transaction
// merging two duplicate candidates.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0).
type mergeMoved struct {
	Notes []string `json:"notes,omitempty"`
}

// MoveCandidateKeeping moves as MoveCandidate does and returns which notes
// moved (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	ids, err := store.New(tx).MoveCandidateNotesNoted(ctx, store.MoveCandidateNotesNotedParams{FromID: fromID, ToID: toID})
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Notes: ids})
}

// MoveCandidateBack puts the notes a merge moved back on fromID (sensitive
// ones too, whoever undoes it), or says one was deleted since
// (candidates.UndoableMover). A note edited since goes back as it is now.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	if len(mv.Notes) == 0 {
		return "", nil
	}
	back, err := store.New(tx).MoveCandidateNotesNoted(ctx, store.MoveCandidateNotesNotedParams{FromID: toID, ToID: fromID, OnlyIds: mv.Notes})
	if err != nil || len(back) == len(mv.Notes) {
		return "", err
	}
	return "a note that moved was deleted", nil
}

// MoveNotes moves some of candidate fromID's notes to toID (sensitive ones
// too), in the caller's transaction; one deleted since is passed over.
func (m *Module) MoveNotes(ctx context.Context, tx pgx.Tx, fromID, toID string, ids []string) error {
	_, err := store.New(tx).MoveCandidateNotesNoted(ctx, store.MoveCandidateNotesNotedParams{FromID: fromID, ToID: toID, OnlyIds: ids})
	return err
}

// MoveCompany moves the notes about company fromID to toID (sensitive ones
// too), inside the transaction merging two duplicate companies.
func (m *Module) MoveCompany(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return store.New(tx).MoveSubjectNotes(ctx, store.MoveSubjectNotesParams{SubjectType: "company", FromID: fromID, ToID: toID})
}

// MoveContact moves the notes about contact fromID to toID, inside the
// transaction merging two duplicate contacts.
func (m *Module) MoveContact(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return store.New(tx).MoveSubjectNotes(ctx, store.MoveSubjectNotesParams{SubjectType: "contact", FromID: fromID, ToID: toID})
}
