package pipeline

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Attached reports which of some applications carry records of another
// module (interviews, offers, a placement), so merging candidates never
// deletes them.
type Attached func(ctx context.Context, tx pgx.Tx, applicationIDs []string) (map[string]bool, error)

// KeepRecordsWith registers what tells whether an application carries
// records (the interviews, offers and placements modules).
func (m *Module) KeepRecordsWith(checks ...Attached) { m.service.attached = checks }

// Overlap is a job both merged candidates are on: the duplicate's
// application there and the kept candidate's, and whether each carries
// records.
type Overlap struct {
	FromID, ToID   string
	FromHas, ToHas bool
}

// Drop is which of the two applications goes when candidates are merged (a
// candidate is on a job once), or ok false when neither may: both carry
// records. An application with interviews, offers or a placement is never
// the one dropped for a bare one; between two bare ones the kept candidate's
// stays, with its fit score and the emails linked to it.
func (o Overlap) Drop() (id string, ok bool) {
	switch {
	case o.FromHas && o.ToHas:
		return "", false
	case o.FromHas:
		return o.ToID, true
	}
	return o.FromID, true
}

// MoveCandidate moves this module's records about candidate fromID to toID,
// inside the transaction merging two duplicate candidates. On a job both are
// on, one application stays (see Overlap.Drop); when both carry records the
// merge is refused, so nothing is lost.
func (m *Module) MoveCandidate(ctx context.Context, tx pgx.Tx, fromID, toID string) error {
	_, err := m.MoveCandidateKeeping(ctx, tx, fromID, toID)
	return err
}

// mergeMoved is what a candidate merge moved here, to be put back (1.192.0):
// the applications moved, by id, and those dropped on a job both were on,
// kept whole with their stage history.
type mergeMoved struct {
	Moved   []string        `json:"moved,omitempty"`
	Dropped json.RawMessage `json:"dropped,omitempty"`
	Changes json.RawMessage `json:"changes,omitempty"`
	DropIDs []string        `json:"dropIds,omitempty"`
}

// MoveCandidateKeeping moves as MoveCandidate does and returns what moved
// and what was dropped (candidates.UndoableMover). Places on jobs in the Bin
// (hidden with their job) move too: left with the duplicate, they would be
// lost from the job when it is restored, and keep the duplicate from being
// deleted for good once the merge can no longer be undone.
func (m *Module) MoveCandidateKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	var out json.RawMessage
	err := withBinned(ctx, store.New(tx), func() error {
		var err error
		out, err = m.moveKeeping(ctx, tx, fromID, toID)
		return err
	})
	return out, err
}

// withBinned runs fn seeing applications in the Bin too, then sees as before.
func withBinned(ctx context.Context, q *store.Queries, fn func() error) error {
	was, err := q.ShowBinnedSetting(ctx)
	if err != nil {
		return err
	}
	if err := q.SetShowBinned(ctx, "on"); err != nil {
		return err
	}
	if err := fn(); err != nil {
		return err
	}
	return q.SetShowBinned(ctx, was)
}

func (m *Module) moveKeeping(ctx context.Context, tx pgx.Tx, fromID, toID string) (json.RawMessage, error) {
	q := store.New(tx)
	drop, err := m.dropOverlaps(ctx, tx, fromID, toID)
	if err != nil {
		return nil, err
	}
	var mv mergeMoved
	if len(drop) > 0 {
		kept, err := q.ApplicationsSnapshot(ctx, drop)
		if err != nil {
			return nil, err
		}
		mv.Dropped, mv.Changes, mv.DropIDs = kept.Apps, kept.Changes, drop
		if err := m.service.deleteApplications(ctx, tx, drop); err != nil {
			return nil, err
		}
	}
	if mv.Moved, err = q.MoveApplicationsToCandidateNoted(ctx, store.MoveApplicationsToCandidateNotedParams{FromID: fromID, ToID: toID}); err != nil {
		return nil, err
	}
	if len(mv.Moved) == 0 && len(drop) == 0 {
		return nil, nil
	}
	return json.Marshal(mv)
}

// dropOverlaps returns the applications to drop on the jobs both are on (see
// Overlap.Drop), or refuses the merge when both carry records.
func (m *Module) dropOverlaps(ctx context.Context, tx pgx.Tx, fromID, toID string) ([]string, error) {
	rows, err := store.New(tx).OverlappingApplications(ctx, store.OverlappingApplicationsParams{FromID: fromID, ToID: toID})
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	ids := make([]string, 0, 2*len(rows))
	for _, r := range rows {
		ids = append(ids, r.FromID, r.ToID)
	}
	has := map[string]bool{}
	for _, check := range m.service.attached {
		found, err := check(ctx, tx, ids)
		if err != nil {
			return nil, err
		}
		for id, yes := range found {
			has[id] = has[id] || yes
		}
	}
	drop := make([]string, 0, len(rows))
	for _, r := range rows {
		id, ok := Overlap{FromID: r.FromID, ToID: r.ToID, FromHas: has[r.FromID], ToHas: has[r.ToID]}.Drop()
		if !ok {
			title := "a job"
			if jobs, err := m.service.jobs.Info(ctx, tx, []string{r.JobOrderID}); err != nil {
				return nil, err
			} else if j, found := jobs[r.JobOrderID]; found {
				title = j.Title
			}
			return nil, apperr.New(api.ErrorCodeAPPLICATIONSOVERLAP,
				"Both are on "+title+", each with interviews, offers or a placement. Remove one of the two from that job first, then merge: nothing is deleted for you.").
				WithDetail("jobId", r.JobOrderID)
		}
		drop = append(drop, id)
	}
	return drop, nil
}

// MoveCandidateBack puts the applications a merge moved back on fromID, then
// those it dropped as they were (with their stage history), or says one was
// removed since (candidates.UndoableMover). An application moved on since
// (another stage) goes back as it is now.
func (m *Module) MoveCandidateBack(ctx context.Context, tx pgx.Tx, fromID, toID string, moved json.RawMessage) (string, error) {
	var mv mergeMoved
	if err := json.Unmarshal(moved, &mv); err != nil {
		return "", err
	}
	q := store.New(tx)
	if len(mv.Moved) > 0 {
		back, err := q.MoveApplicationsBack(ctx, store.MoveApplicationsBackParams{FromID: toID, ToID: fromID, Ids: mv.Moved})
		if err != nil {
			return "", err
		}
		if len(back) < len(mv.Moved) {
			return "a job they were on was removed or deleted", nil
		}
	}
	if len(mv.DropIDs) == 0 {
		return "", nil
	}
	// The kept candidate's place on that job may have been dropped: it is
	// free again once the duplicate's went back above.
	if _, err := q.RestoreApplications(ctx, mv.Dropped); err != nil {
		if database.IsForeignKeyViolation(err) || database.IsUniqueViolation(err, "application_tenant_id_job_order_id_candidate_id_key") {
			return "a job they were both on was deleted or changed", nil
		}
		return "", err
	}
	if err := q.ClearStageChanges(ctx, mv.DropIDs); err != nil {
		return "", err
	}
	return "", q.RestoreStageChanges(ctx, mv.Changes)
}
