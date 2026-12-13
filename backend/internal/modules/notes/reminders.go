package notes

// A note's reminders (/date in it, 1.131.0), kept as tasks by the
// automations module: set when the note is written, and from 1.184.1 when it
// is edited too (only the days it does not remind of yet).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/notes/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// reminderDays checks the days p asked to be reminded of a note on (as
// CheckReminders: days, sorted, once each): a role that does not see tasks
// may not ask, as a reminder is a task. The same when writing a note and
// when editing one.
func (s *Service) reminderDays(p authz.Principal, asked []time.Time) ([]time.Time, apperr.FieldErrors, error) {
	days, errs := CheckReminders(asked, time.Now().UTC())
	if len(days) > 0 && !p.Can(api.PermissionAutomationsTasksRead) { // never seen without them
		errs.Add("reminders", "your role does not see tasks, so it cannot be reminded (it needs automations.tasks:read)")
	}
	if len(days) > 0 && s.remind == nil {
		return nil, nil, apperr.New(api.ErrorCodeINTERNAL, "reminders are not available")
	}
	return days, errs, nil
}

// newReminderDays is the days of an edit's (through reminderDays) the note
// does not remind of yet: a day it reminds of, anyone's, done or not, is
// never set twice. At most MaxReminders in all. Edits adding reminders take
// turns on the note (its row locked till the edit is saved), so two saved at
// once never set a day twice nor go past the limit together; one deleted
// meanwhile is not found (no reminder is left without its note).
func (s *Service) newReminderDays(ctx context.Context, tx pgx.Tx, noteID string, days []time.Time) ([]time.Time, error) {
	if len(days) == 0 {
		return nil, nil
	}
	if s.reminded == nil {
		return nil, apperr.New(api.ErrorCodeINTERNAL, "reminders are not available")
	}
	_, err := store.New(tx).LockNote(ctx, noteID)
	if database.IsNoRows(err) {
		return nil, apperr.NotFound("note")
	}
	if err != nil {
		return nil, err
	}
	set, err := s.reminded(ctx, tx, noteID)
	if err != nil {
		return nil, err
	}
	add, errs := NewReminders(days, set)
	return add, errs.Err()
}

// remindOf sets the note's reminders for p on these days, titled with its
// words as they are; it returns the days (YYYY-MM-DD) for the audit log.
func (s *Service) remindOf(ctx context.Context, tx pgx.Tx, p authz.Principal, n Note, days []time.Time) ([]string, error) {
	out := make([]string, len(days))
	for i, day := range days {
		out[i] = day.Format(time.DateOnly)
		r := Reminder{UserID: p.UserID, Title: ReminderTitleOf(n.Body, n.Sensitive, n.Outcome), DueOn: day, NoteID: n.ID, SubjectType: n.SubjectType, SubjectID: n.SubjectID}
		if err := s.remind(ctx, tx, r); err != nil {
			return nil, err
		}
	}
	return out, nil
}
