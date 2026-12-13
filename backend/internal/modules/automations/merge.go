package automations

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
)

// MoveCompany makes the automations (and notes' reminders) about company
// fromID about toID, inside the transaction merging two duplicate companies.
func (m *Module) MoveCompany(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	if _, err := store.New(tx).MoveCompanyAutomations(ctx, store.MoveCompanyAutomationsParams{FromID: &fromID, ToID: &toID}); err != nil {
		return err
	}
	return moveReminders(ctx, tx, "company", fromID, toID)
}

// MoveCandidate makes the notes' reminders about candidate fromID about toID,
// inside the transaction merging two duplicate candidates.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0).
type mergeMoved struct {
	Reminders []string `json:"reminders,omitempty"`
}

// MoveCandidateKeeping moves as MoveCandidate does and returns which
// reminders moved (candidates.UndoableMover).
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	ids, err := store.New(tx).MoveSubjectRemindersNoted(ctx, store.MoveSubjectRemindersNotedParams{FromID: fromID, ToID: toID})
	if err != nil || len(ids) == 0 {
		return nil, err
	}
	return json.Marshal(mergeMoved{Reminders: ids})
}

// MoveCandidateBack puts the reminders a merge moved back on fromID
// (candidates.UndoableMover). A reminder done and cleared since changes
// nothing about the candidate: not a reason to refuse.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	_, err := store.New(tx).MoveSubjectRemindersBack(ctx, store.MoveSubjectRemindersBackParams{FromID: toID, ToID: fromID, Ids: mv.Reminders})
	return "", err
}

// MoveContact makes the notes' reminders about contact fromID about toID,
// inside the transaction merging two duplicate contacts.
func (m *Module) MoveContact(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	return moveReminders(ctx, tx, "contact", fromID, toID)
}

func moveReminders(ctx context.Context, tx pgx.Tx, subjectType, fromID, toID string) error {
	_, err := store.New(tx).MoveSubjectReminders(ctx, store.MoveSubjectRemindersParams{SubjectType: subjectType, FromID: fromID, ToID: toID})
	return err
}
