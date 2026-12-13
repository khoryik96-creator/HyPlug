package automations

// A note's reminders (/date in a note, 1.131.0): tasks for the note's author,
// due on the day picked, linking to the note's record.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
)

// Reminder is a note's reminder to keep as a task.
type Reminder struct {
	UserID, Title          string
	DueOn                  time.Time // a day
	NoteID                 string
	SubjectType, SubjectID string
}

// Remind keeps a note's reminder as a task of its author's, in the caller's
// transaction (the note's).
func (m *Module) Remind(ctx context.Context, tx pgx.Tx, r Reminder) error {
	_, err := store.New(tx).InsertNoteReminder(ctx, store.InsertNoteReminderParams{
		UserID: r.UserID, Title: r.Title, DueOn: r.DueOn, NoteID: &r.NoteID, SubjectType: &r.SubjectType, SubjectID: &r.SubjectID,
	})
	return err
}

// RetitleNote gives a note's reminders not done yet the title of its words as
// edited, in the edit's transaction (its days stay as set).
func (m *Module) RetitleNote(ctx context.Context, tx pgx.Tx, noteID, title string) error {
	ids, err := store.New(tx).RetitleNoteReminders(ctx, store.RetitleNoteRemindersParams{NoteID: noteID, Title: title})
	if err != nil {
		return err
	}
	for _, id := range ids { // the title is the note's words: not copied into the audit log
		if err := audit.Record(ctx, tx, audit.Entry{Action: "task.updated", EntityType: "task", EntityID: id,
			Changes: map[string]any{"changed": []string{"title"}, "noteId": noteID}}); err != nil {
			return err
		}
	}
	return nil
}

// NoteReminderDays is the days a note reminds of (anyone, done or not), in
// the caller's transaction (an edit adds only the others, 1.184.1).
func (m *Module) NoteReminderDays(ctx context.Context, tx pgx.Tx, noteID string) ([]time.Time, error) {
	return store.New(tx).NoteReminderDays(ctx, noteID)
}

// ForgetNote deletes a deleted note's reminders, in its transaction.
func (m *Module) ForgetNote(ctx context.Context, tx pgx.Tx, noteID string) error {
	_, err := store.New(tx).DeleteNoteReminders(ctx, noteID)
	return err
}

// DeleteFor deletes the reminders of notes on records deleted for good (the
// Bin, or erased), whose notes go too: subjectType candidate, contact,
// company or job.
func (m *Module) DeleteFor(ctx context.Context, tx pgx.Tx, subjectType string, ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	return store.New(tx).DeleteSubjectReminders(ctx, store.DeleteSubjectRemindersParams{SubjectType: subjectType, SubjectIds: ids})
}

// recordNames names the records the tasks' reminders are on, as the user may
// see them (none without Records).
func (s *Service) recordNames(ctx context.Context, tx pgx.Tx, rows []store.RecruiterTask) (map[string]map[string]string, error) {
	ids := map[string][]string{}
	for _, r := range rows {
		if r.SubjectType != nil && r.SubjectID != nil {
			ids[*r.SubjectType] = append(ids[*r.SubjectType], *r.SubjectID)
		}
	}
	if len(ids) == 0 || s.deps.Records == nil {
		return map[string]map[string]string{}, nil
	}
	return s.deps.Records.RecordNames(ctx, tx, ids)
}
