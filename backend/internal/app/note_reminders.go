package app

// A note's reminders (/date in it, 1.131.0): kept as tasks of its author's
// by the automations module, gone with the note; a task names the record its
// note is on as the user may see it.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes"
)

func useNoteReminders(m *Modules) {
	m.Notes.RemindWith(func(ctx context.Context, tx pgx.Tx, r notes.Reminder) error {
		return m.Automations.Remind(ctx, tx, automations.Reminder{
			UserID: r.UserID, Title: r.Title, DueOn: r.DueOn, NoteID: r.NoteID, SubjectType: r.SubjectType, SubjectID: r.SubjectID,
		})
	})
	m.Notes.RemindedWith(m.Automations.NoteReminderDays) // an edit adds only the days it does not remind of yet (1.184.1)
	m.Notes.RetitleWith(m.Automations.RetitleNote)
	m.Notes.WhenDeleted(m.Automations.ForgetNote)
}

// recordNamer names records by kind and id for the automations module (the
// records notes' reminders are on).
type recordNamer struct{ m *Modules }

func (r recordNamer) RecordNames(ctx context.Context, tx pgx.Tx, ids map[string][]string) (map[string]map[string]string, error) {
	return notificationSources(r).recordNames(ctx, tx, ids)
}
