package automations

import (
	"context"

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
	return moveReminders(ctx, tx, "candidate", fromID, toID)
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
