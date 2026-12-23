package pipeline

// What the dashboard's Today list reads (1.191.0): who applied to some
// jobs and has not been moved, and who has sat at one stage since then.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// Sitting is an application at a stage: when it got there, and its version
// (to move it from the list, e.g. Not a fit).
type Sitting struct {
	ID, JobID, CandidateID string
	Version                int
	Channel                *string
	CreatedAt, Since       time.Time // added; at this stage since
}

// NewApplicants returns who applied themselves to some jobs after since
// and is still at applied, newest first (at most 50), in the caller's
// transaction.
func (m *Module) NewApplicants(ctx context.Context, tx pgx.Tx, jobIDs []string, since time.Time) ([]Sitting, error) {
	if len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).TodayApplicants(ctx, store.TodayApplicantsParams{JobIds: jobIDs, Since: since})
	return sittings(rows), err
}

// AtStageSince returns the applications on some jobs that have been at a
// stage since before then, the longest first (at most 200), in the
// caller's transaction.
func (m *Module) AtStageSince(ctx context.Context, tx pgx.Tx, jobIDs []string, stage string, before time.Time) ([]Sitting, error) {
	if len(jobIDs) == 0 {
		return nil, nil
	}
	rows, err := store.New(tx).TodayAtStage(ctx, store.TodayAtStageParams{JobIds: jobIDs, Stage: stage, Before: before})
	return sittings(rows), err
}

func sittings(rows []store.Application) []Sitting {
	out := make([]Sitting, len(rows))
	for i, r := range rows {
		out[i] = Sitting{ID: r.ID, JobID: r.JobOrderID, CandidateID: r.CandidateID, Version: int(r.Version), Channel: r.Channel,
			CreatedAt: r.CreatedAt, Since: r.StageChangedAt}
	}
	return out
}

// NotAFit closes an application as not qualified, as a move to rejected on
// its job's page does, in the caller's transaction, for who may move
// applications (Not a fit on the Today list, 1.259.0).
func (m *Module) NotAFit(ctx context.Context, tx pgx.Tx, p authz.Principal, id string, version int) error {
	if !p.Can(api.PermissionPipelineUpdate) {
		return apperr.New(api.ErrorCodeFORBIDDEN, "You cannot move candidates.")
	}
	reason := string(api.CloseReasonNotQualified)
	_, err := m.service.moveIn(ctx, tx, id, version, Move{To: Rejected, Reason: &reason})
	return err
}
