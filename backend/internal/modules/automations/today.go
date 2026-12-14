package automations

// What the dashboard's Today list reads and does (1.191.0): a user's open
// tasks (ticked off from the list too), and the automation emails waiting
// for an OK, with who must give it (1.196.4).

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/automations/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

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
	Approver                     string // who must give the OK (Approver); "" for any approver
	At                           time.Time
}

// WaitingForOK returns the automation runs whose emails wait for an OK,
// about candidates the user sees, newest first (at most 200), each with who
// must give it, in the caller's transaction.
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
	may := map[string]bool{} // who may approve, each asked once
	var failed error
	mayApprove := func(id string) bool {
		ok, seen := may[id]
		if !seen && failed == nil {
			p, active, err := m.service.deps.Users.PrincipalFor(ctx, tx, id)
			ok, failed = active && p.Can(api.PermissionAutomationsApprove), err
			may[id] = ok
		}
		return ok
	}
	out := make([]Waiting, len(views))
	for i, v := range views {
		forWhom, err := m.service.runFor(ctx, tx, v)
		if err != nil {
			return nil, err
		}
		out[i] = Waiting{ID: v.ID, AutomationID: v.AutomationID, Automation: v.AutomationName, ApplicationID: v.ApplicationID,
			JobID: v.App.JobID, JobTitle: v.App.JobTitle, CompanyName: v.App.CompanyName,
			Approver: Approver([]*string{forWhom, &v.AutomationBy}, mayApprove), At: v.CreatedAt}
	}
	return out, failed
}

// runFor is whom a run is for, as when it runs (recheck): the job's owner,
// or for a placement's run its credited recruiter; nil for nobody.
func (s *Service) runFor(ctx context.Context, tx pgx.Tx, v RunView) (*string, error) {
	if v.SubjectType != OnPlacement {
		return v.App.RecruiterID, nil
	}
	pl, ok, err := s.deps.Placements.Placement(ctx, tx, v.SubjectID)
	if err != nil || !ok || pl.RecruiterID == nil {
		return v.App.RecruiterID, err
	}
	return pl.RecruiterID, nil
}
