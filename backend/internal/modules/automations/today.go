package automations

// What the dashboard's Today list reads and does (1.191.0): a user's open
// tasks (ticked off from the list too), and the automation emails waiting
// for an OK.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// OpenTasks returns a user's open tasks, the soonest due first (at most
// 200, any day), in the caller's transaction.
func (m *Module) OpenTasks(ctx context.Context, tx pgx.Tx, userID string) ([]DueTask, error) {
	rows, err := store.New(tx).ListTasks(ctx, userID)
	if err != nil {
		return nil, err
	}
	out := make([]DueTask, 0, len(rows))
	for _, r := range rows {
		if r.DoneAt == nil {
			out = append(out, DueTask{ID: r.ID, Title: r.Title, DueOn: r.DueOn, ApplicationID: r.ApplicationID, CreatedAt: r.CreatedAt,
				NoteID: r.NoteID, SubjectType: r.SubjectType, SubjectID: r.SubjectID})
		}
	}
	return out, nil
}

// TickTask ticks one of a user's tasks off (or back on) in the caller's
// transaction, as the Your tasks list does; false when there is no such
// task of theirs.
func (m *Module) TickTask(ctx context.Context, tx pgx.Tx, userID, id string, done bool) (bool, error) {
	_, err := store.New(tx).SetTaskDone(ctx, store.SetTaskDoneParams{ID: id, UserID: userID, Done: done})
	if database.IsNoRows(err) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, audit.Record(ctx, tx, audit.Entry{Action: "task.updated", EntityType: "task", EntityID: id, Changes: map[string]any{"done": done}})
}

// Waiting is an automation's run whose emails wait for an OK.
type Waiting struct {
	ID, AutomationID, Automation string // the automation's name
	ApplicationID                string
	JobID, JobTitle, CompanyName string
	At                           time.Time
}

// WaitingForOK returns the automation runs whose emails wait for an OK,
// about candidates the user sees, newest first (at most 200), in the
// caller's transaction.
func (m *Module) WaitingForOK(ctx context.Context, tx pgx.Tx) ([]Waiting, error) {
	status := ToApprove
	rows, err := store.New(tx).ListRuns(ctx, &status)
	if err != nil {
		return nil, err
	}
	views, err := m.service.runViews(ctx, tx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]Waiting, len(views))
	for i, v := range views {
		out[i] = Waiting{ID: v.ID, AutomationID: v.AutomationID, Automation: v.AutomationName, ApplicationID: v.ApplicationID,
			JobID: v.App.JobID, JobTitle: v.App.JobTitle, CompanyName: v.App.CompanyName, At: v.CreatedAt}
	}
	return out, nil
}
