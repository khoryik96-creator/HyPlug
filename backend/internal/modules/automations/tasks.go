package automations

// The recruiters' tasks: each user sees and ticks off their own.

import (
	"context"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// TaskView is a task as shown, with what it is about: an application, or
// the record a note's reminder is on (SubjectName; nil when not seen).
type TaskView struct {
	store.RecruiterTask
	App         *Application
	SubjectName *string
}

// Tasks returns p's open tasks and those done in the last 7 days.
func (s *Service) Tasks(ctx context.Context, p authz.Principal) ([]TaskView, error) {
	var out []TaskView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		rows, err := store.New(tx).ListTasks(ctx, p.UserID)
		if err != nil {
			return err
		}
		out, err = s.taskViews(ctx, tx, rows)
		return err
	})
	return out, err
}

// SetTaskDone ticks one of p's tasks off (or back on).
func (s *Service) SetTaskDone(ctx context.Context, p authz.Principal, id string, done bool) (TaskView, error) {
	var out TaskView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).SetTaskDone(ctx, store.SetTaskDoneParams{ID: id, UserID: p.UserID, Done: done})
		if database.IsNoRows(err) {
			return apperr.NotFound("task") // or someone else's
		}
		if err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "task.updated", EntityType: "task", EntityID: id, Changes: map[string]any{"done": done}}); err != nil {
			return err
		}
		views, err := s.taskViews(ctx, tx, []store.RecruiterTask{row})
		if err == nil {
			out = views[0]
		}
		return err
	})
	return out, err
}

// CreateTask adds a task of p's own for a day, on no record (Bola's Remind
// me, 1.234.0). The day is from a year ago to five years ahead. The audit
// entry has the day, never the words (they may say anything).
func (s *Service) CreateTask(ctx context.Context, p authz.Principal, title string, due time.Time) (TaskView, error) {
	title = strings.TrimSpace(title)
	var bad apperr.FieldErrors
	if title == "" || len([]rune(title)) > 200 {
		bad.Add("title", "must be 1 to 200 characters")
	}
	today := s.now().UTC().Truncate(24 * time.Hour)
	if due.Before(today.AddDate(-1, 0, 0)) || due.After(today.AddDate(5, 0, 0)) {
		bad.Add("dueOn", "must be from a year ago to five years ahead")
	}
	if len(bad) > 0 {
		return TaskView{}, apperr.Validation(bad)
	}
	var out TaskView
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		row, err := store.New(tx).InsertTask(ctx, store.InsertTaskParams{UserID: p.UserID, Title: title, DueOn: due})
		if err != nil {
			return err
		}
		if err := audit.Record(ctx, tx, audit.Entry{Action: "task.created", EntityType: "task", EntityID: row.ID,
			Changes: map[string]any{"dueOn": due.Format(time.DateOnly)}}); err != nil {
			return err
		}
		out = TaskView{RecruiterTask: row}
		return nil
	})
	return out, err
}

func (s *Service) taskViews(ctx context.Context, tx pgx.Tx, rows []store.RecruiterTask) ([]TaskView, error) {
	ids := []string{}
	for _, r := range rows {
		if r.ApplicationID != nil {
			ids = append(ids, *r.ApplicationID)
		}
	}
	apps := map[string]Application{}
	if len(ids) > 0 {
		var err error
		if apps, err = s.deps.Applications.Applications(ctx, tx, ids); err != nil {
			return nil, err
		}
	}
	names, err := s.recordNames(ctx, tx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]TaskView, len(rows))
	for i, r := range rows {
		out[i] = TaskView{RecruiterTask: r}
		if r.SubjectType != nil && r.SubjectID != nil {
			if name, ok := names[*r.SubjectType][*r.SubjectID]; ok {
				out[i].SubjectName = &name
			}
		}
		if r.ApplicationID != nil {
			if a, ok := apps[*r.ApplicationID]; ok {
				out[i].App = &a
			}
		}
	}
	return out, nil
}
