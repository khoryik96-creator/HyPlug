package jobadder

import (
	"context"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetJobadderBringAll handles GET /v1/jobadder/bring-all.
func (h *HTTP) GetJobadderBringAll(ctx context.Context, _ api.GetJobadderBringAllRequestObject) (api.GetJobadderBringAllResponseObject, error) {
	p := authz.MustFromContext(ctx)
	run, err := h.svc.BringAll(ctx, p)
	if err != nil {
		return nil, err
	}
	if run == nil {
		return api.GetJobadderBringAll200JSONResponse{Run: nullable.NewNullNullable[api.JobadderBringRun]()}, nil
	}
	return api.GetJobadderBringAll200JSONResponse{Run: nullable.NewNullableWithValue(bringRunToAPI(*run, p.UserID))}, nil
}

// PlanJobadderBringAll handles GET /v1/jobadder/bring-all/plan.
func (h *HTTP) PlanJobadderBringAll(ctx context.Context, _ api.PlanJobadderBringAllRequestObject) (api.PlanJobadderBringAllResponseObject, error) {
	p := authz.MustFromContext(ctx)
	plan, err := h.svc.PlanBringAll(ctx, p)
	if err != nil {
		return nil, err
	}
	r := plan.Room
	var free *int64
	if r.Free >= 0 {
		free = &r.Free
	}
	return api.PlanJobadderBringAll200JSONResponse{People: plan.People, WithResume: plan.WithResume, Files: plan.Files, FilesBytes: plan.FileBytes,
		NotChecked: plan.NotChecked, Checking: plan.Checking, FixesWaiting: plan.FixesWaiting, OwnerName: p.Name, PerMinute: plan.PerMinute,
		Minutes: plan.Minutes, CvMinutes: plan.CVMinutes, NeedBytes: r.Need, FreeBytes: orNull(free), KeepFreeBytes: r.Keep, EnoughRoom: r.Enough(), BackupBytes: r.Backup,
		BackupsKept: r.Backups, EnoughForBackup: r.ForBackup(), ImportRunning: plan.ImportRunning, ImportUnfinished: plan.ImportUnfinished}, nil
}

// StartJobadderBringAll handles POST /v1/jobadder/bring-all.
func (h *HTTP) StartJobadderBringAll(ctx context.Context, _ api.StartJobadderBringAllRequestObject) (api.StartJobadderBringAllResponseObject, error) {
	p := authz.MustFromContext(ctx)
	run, err := h.svc.StartBringAll(ctx, p)
	if err != nil {
		return nil, err
	}
	return api.StartJobadderBringAll202JSONResponse(bringRunToAPI(run, p.UserID)), nil
}

// PauseJobadderBringAll handles POST /v1/jobadder/bring-all/{runId}/pause.
func (h *HTTP) PauseJobadderBringAll(ctx context.Context, req api.PauseJobadderBringAllRequestObject) (api.PauseJobadderBringAllResponseObject, error) {
	p := authz.MustFromContext(ctx)
	run, err := h.svc.PauseBringAll(ctx, p, req.RunId)
	if err != nil {
		return nil, err
	}
	return api.PauseJobadderBringAll200JSONResponse(bringRunToAPI(run, p.UserID)), nil
}

// ResumeJobadderBringAll handles POST /v1/jobadder/bring-all/{runId}/resume.
func (h *HTTP) ResumeJobadderBringAll(ctx context.Context, req api.ResumeJobadderBringAllRequestObject) (api.ResumeJobadderBringAllResponseObject, error) {
	p := authz.MustFromContext(ctx)
	run, err := h.svc.ResumeBringAll(ctx, p, req.RunId)
	if err != nil {
		return nil, err
	}
	return api.ResumeJobadderBringAll200JSONResponse(bringRunToAPI(run, p.UserID)), nil
}

// StopJobadderBringAll handles POST /v1/jobadder/bring-all/{runId}/stop.
func (h *HTTP) StopJobadderBringAll(ctx context.Context, req api.StopJobadderBringAllRequestObject) (api.StopJobadderBringAllResponseObject, error) {
	p := authz.MustFromContext(ctx)
	run, err := h.svc.StopBringAll(ctx, p, req.RunId)
	if err != nil {
		return nil, err
	}
	return api.StopJobadderBringAll200JSONResponse(bringRunToAPI(run, p.UserID)), nil
}

// ListJobadderBringAllRefused handles GET /v1/jobadder/bring-all/{runId}/refused.
func (h *HTTP) ListJobadderBringAllRefused(ctx context.Context, req api.ListJobadderBringAllRefusedRequestObject) (api.ListJobadderBringAllRefusedResponseObject, error) {
	limit, after := 50, ""
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	if req.Params.After != nil {
		after = *req.Params.After
	}
	rows, next, err := h.svc.BringAllRefused(ctx, authz.MustFromContext(ctx), req.RunId, after, limit)
	if err != nil {
		return nil, err
	}
	out := api.ListJobadderBringAllRefused200JSONResponse{Items: make([]api.JobadderBringRefused, len(rows)), Next: orNull(next)}
	for i, r := range rows {
		out.Items[i] = api.JobadderBringRefused{Id: r.ID, PersonId: r.PersonID, FullName: r.FullName, Failed: r.Failed, Code: r.Code,
			Message: r.Message, CandidateId: orNull(r.CandidateID), At: r.CreatedAt}
	}
	return out, nil
}

func bringRunToAPI(r BringAllRun, me string) api.JobadderBringRun {
	person := func(id *string, name string) nullable.Nullable[api.JobadderBringPerson] {
		if id == nil {
			return nullable.NewNullNullable[api.JobadderBringPerson]()
		}
		return nullable.NewNullableWithValue(api.JobadderBringPerson{Id: *id, Name: name, You: *id == me})
	}
	row := r.JobadderBringRun
	owners := make([]api.JobadderBringOwner, len(r.Owned))
	for i, o := range r.Owned {
		owners[i] = api.JobadderBringOwner{Person: api.JobadderBringPerson{Id: o.ID, Name: o.Name, You: o.ID == me}, Made: o.Made}
	}
	return api.JobadderBringRun{Id: row.ID, Status: api.JobadderBringRunStatus(row.Status), People: int(row.People), Total: int(row.Total),
		Made: int(row.Made), Joined: int(row.Joined), Refused: int(row.Refused), Left: r.Left, FilesAdded: int(row.FilesAdded), CvsWaiting: r.CVsWaiting,
		ResumesLeft: int(row.ResumesLeft), ToReview: int(row.ToReview), Owners: owners,
		StartedBy: api.JobadderBringPerson{Id: row.StartedBy, Name: r.StartedName, You: row.StartedBy == me},
		RunsAs:    api.JobadderBringPerson{Id: row.RunsAs, Name: r.RunsAsName, You: row.RunsAs == me},
		StartedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt, WaitingFor: enumOrNull[api.JobadderBringRunWaitingFor](row.WaitingFor),
		PerMinute: orNull(r.PerMinute), MinutesLeft: orNull(r.MinutesLeft), PausedWhy: enumOrNull[api.JobadderBringPausedWhy](row.PausedWhy),
		PausedMessage: orNull(r.PausedMessage), PausedBy: person(row.PausedBy, r.PausedName), PausedAt: orNull(row.PausedAt),
		EndedAt: orNull(row.EndedAt), EndedBy: person(row.EndedBy, r.EndedName)}
}

func enumOrNull[E ~string](v *string) nullable.Nullable[E] {
	if v == nil {
		return nullable.NewNullNullable[E]()
	}
	return nullable.NewNullableWithValue(E(*v))
}
