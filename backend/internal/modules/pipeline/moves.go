package pipeline

// The timeline of stage moves: the dashboard's, and each candidate's.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/pipeline/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Users is what the timeline needs from the identity module.
type Users interface {
	UserNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error)
}

// NameUsersWith sets the identity module (called by internal/app).
func (m *Module) NameUsersWith(u Users) { m.service.users = u }

// StageMove is an application added (From nil) or moved to a stage.
type StageMove struct {
	ID, ApplicationID, CandidateID, CandidateName, JobID, JobTitle, CompanyName string
	From                                                                        *string
	To                                                                          string
	FromCategory, ToCategory                                                    *string // the rounds (category keys), when recorded
	FromStepName, ToStepName                                                    *string // the job's own stages, by their names now, when recorded and still on the job
	At                                                                          time.Time
	ByName                                                                      *string // nil when the app moved it
}

// Moves returns the latest stage moves of applications the user may see,
// newest first; only one candidate's when candidateID is set.
func (s *Service) Moves(ctx context.Context, p authz.Principal, candidateID *string, limit int) ([]StageMove, error) {
	var out []StageMove
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		var err error
		out, err = s.moves(ctx, tx, store.StageMovesParams{CandidateID: candidateID, MaxRows: int32(limit)}) //nolint:gosec // 1..100 per the contract
		return err
	})
	return out, err
}

// moves reads stage moves in the caller's transaction, with names.
func (s *Service) moves(ctx context.Context, tx pgx.Tx, params store.StageMovesParams) ([]StageMove, error) {
	rows, err := store.New(tx).StageMoves(ctx, params)
	if err != nil {
		return nil, err
	}
	apps := make([]store.Application, len(rows))
	var userIDs []string
	for i, r := range rows {
		apps[i] = store.Application{ID: r.ApplicationID, CandidateID: r.CandidateID, JobOrderID: r.JobOrderID}
		if r.ChangedBy != nil {
			userIDs = append(userIDs, *r.ChangedBy)
		}
	}
	views, err := s.views(ctx, tx, apps)
	if err != nil {
		return nil, err
	}
	names := map[string]string{}
	if s.users != nil && len(userIDs) > 0 {
		if names, err = s.users.UserNames(ctx, tx, userIDs); err != nil {
			return nil, err
		}
	}
	steps, err := s.stepsOfJobs(ctx, tx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]StageMove, len(rows))
	for i, r := range rows {
		v := views[i]
		out[i] = StageMove{
			ID: r.ID, ApplicationID: r.ApplicationID, CandidateID: r.CandidateID, CandidateName: v.CandidateName,
			JobID: r.JobOrderID, JobTitle: v.JobTitle, CompanyName: v.CompanyName, From: r.FromStage, To: r.ToStage, FromCategory: r.FromCategory, ToCategory: r.ToCategory, At: r.ChangedAt,
		}
		if r.FromStage != nil {
			out[i].FromStepName = StepName(steps[r.JobOrderID], *r.FromStage, r.FromStep)
		}
		out[i].ToStepName = StepName(steps[r.JobOrderID], r.ToStage, r.ToStep)
		if r.ChangedBy != nil {
			if n, ok := names[*r.ChangedBy]; ok {
				out[i].ByName = &n
			}
		}
	}
	return out, nil
}

// stepsOfJobs reads the stages of the jobs some moves recorded one of, in
// one query for all of them: a job without a plan of its own has the
// default template's (read once), else the standard stages.
func (s *Service) stepsOfJobs(ctx context.Context, tx pgx.Tx, rows []store.StageMovesRow) (map[string][]Step, error) {
	out := map[string][]Step{}
	var ids []string
	for _, r := range rows {
		if _, ok := out[r.JobOrderID]; ok || (r.FromStep == nil && r.ToStep == nil) {
			continue
		}
		out[r.JobOrderID], ids = nil, append(ids, r.JobOrderID)
	}
	if len(ids) == 0 {
		return out, nil
	}
	plans, err := store.New(tx).JobStagePlans(ctx, ids)
	if err != nil {
		return nil, err
	}
	planned := make(map[string]bool, len(plans))
	for _, p := range plans {
		out[p.JobOrderID], planned[p.JobOrderID] = decodeSteps(p.Steps), true
	}
	var fallback []Step
	for _, id := range ids {
		if planned[id] {
			continue
		}
		if fallback == nil {
			if fallback, err = stepsWithoutPlan(ctx, tx); err != nil {
				return nil, err
			}
		}
		out[id] = fallback
	}
	return out, nil
}

// stepsWithoutPlan are the stages of a job without a plan of its own: the
// default template's, else one per category, named by it.
func stepsWithoutPlan(ctx context.Context, tx pgx.Tx) ([]Step, error) {
	def, err := store.New(tx).DefaultStageTemplate(ctx)
	if err == nil {
		return decodeSteps(def.Steps), nil
	}
	if !database.IsNoRows(err) {
		return nil, err
	}
	cats, _, err := categories(ctx, tx)
	if err != nil {
		return nil, err
	}
	return StandardStepsOf(cats), nil
}

// ListStageMoves handles GET /v1/pipeline/moves.
func (h *HTTP) ListStageMoves(ctx context.Context, req api.ListStageMovesRequestObject) (api.ListStageMovesResponseObject, error) {
	limit := 30
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	moves, err := h.svc.Moves(ctx, authz.MustFromContext(ctx), req.Params.CandidateId, limit)
	if err != nil {
		return nil, err
	}
	out := api.StageMoveList{Items: make([]api.StageMove, len(moves))}
	for i, m := range moves {
		item := api.StageMove{
			Id: m.ID, ApplicationId: m.ApplicationID, CandidateId: m.CandidateID, CandidateName: m.CandidateName,
			JobId: m.JobID, JobTitle: m.JobTitle, CompanyName: m.CompanyName, ToStage: api.Stage(m.To),
			ChangedAt: m.At, ChangedByName: c.OrNull(m.ByName), FromCategory: c.OrNull(m.FromCategory), ToCategory: c.OrNull(m.ToCategory),
			FromStepName: c.OrNull(m.FromStepName), ToStepName: c.OrNull(m.ToStepName),
		}
		item.FromStage = c.OrNull(c.Convert[api.Stage](m.From))
		out.Items[i] = item
	}
	return api.ListStageMoves200JSONResponse(out), nil
}
