package automations

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
)

// DueTask is a task of a user's (TasksByID: open or done; else open).
type DueTask struct {
	ID, Title     string
	DueOn         time.Time // a day (midnight UTC)
	ApplicationID *string
	CreatedAt     time.Time
	// A note's reminder: the note and the record it is on.
	NoteID, SubjectType, SubjectID *string
	Done                           bool // ticked off
	// Unlinked: an automation's, about an application that has gone since
	// (ForgetApplications). Its title still names the candidate.
	Unlinked bool
}

func dueTask(r store.RecruiterTask) DueTask {
	return DueTask{ID: r.ID, Title: r.Title, DueOn: r.DueOn, ApplicationID: r.ApplicationID, CreatedAt: r.CreatedAt,
		NoteID: r.NoteID, SubjectType: r.SubjectType, SubjectID: r.SubjectID, Done: r.DoneAt != nil,
		Unlinked: r.AutomationName != nil && r.ApplicationID == nil}
}

// DueTasks returns a user's open tasks due on or before day, most recently due first
// (at most 50), in the caller's transaction.
func (m *Module) DueTasks(ctx context.Context, tx pgx.Tx, userID string, day time.Time) ([]DueTask, error) {
	rows, err := store.New(tx).DueTasks(ctx, store.DueTasksParams{UserID: userID, Day: day})
	if err != nil {
		return nil, err
	}
	out := make([]DueTask, len(rows))
	for i, r := range rows {
		out[i] = dueTask(r)
	}
	return out, nil
}

// OpenTasks returns a user's open tasks, soonest due first (at most 200, any
// day), in the caller's transaction: the assistant's Catch me up (those on a
// record, 1.189.0) and the dashboard's Today list (1.191.0).
func (m *Module) OpenTasks(ctx context.Context, tx pgx.Tx, userID string) ([]DueTask, error) {
	rows, err := store.New(tx).ListTasks(ctx, userID)
	if err != nil {
		return nil, err
	}
	var out []DueTask
	for _, r := range rows {
		if r.DoneAt == nil {
			out = append(out, dueTask(r))
		}
	}
	return out, nil
}
