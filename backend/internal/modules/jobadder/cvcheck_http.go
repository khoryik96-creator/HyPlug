package jobadder

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetJobadderCvCheck handles GET /v1/jobadder/cv-check.
func (h *HTTP) GetJobadderCvCheck(ctx context.Context, _ api.GetJobadderCvCheckRequestObject) (api.GetJobadderCvCheckResponseObject, error) {
	c, err := h.svc.CheckSummary(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.GetJobadderCvCheck200JSONResponse{People: c.People, WithResume: c.WithResume, Read: c.Read, Reading: c.Reading,
		Failed: c.Failed, Groups: make([]api.JobadderCvGroup, len(c.Groups))}
	for i, g := range c.Groups {
		out.Groups[i] = api.JobadderCvGroup{Field: api.JobadderCvField(g.Field), Kind: api.JobadderCvKind(g.Kind),
			State: api.JobadderCvState(g.State), Count: g.Count}
	}
	return out, nil
}

// ReadJobadderCvs handles POST /v1/jobadder/cv-check/read.
func (h *HTTP) ReadJobadderCvs(ctx context.Context, req api.ReadJobadderCvsRequestObject) (api.ReadJobadderCvsResponseObject, error) {
	opts := ReadOptions{}
	if req.Body.Limit != nil {
		opts.Limit = *req.Body.Limit
	}
	if req.Body.Again != nil {
		opts.Again = *req.Body.Again
	}
	if req.Body.AiCvs != nil {
		opts.AICVs = *req.Body.AiCvs
	}
	c, err := h.svc.ReadCVs(ctx, authz.MustFromContext(ctx), opts)
	if err != nil {
		return nil, err
	}
	return api.ReadJobadderCvs200JSONResponse{Queued: c.Queued, AlreadyRead: c.AlreadyRead, NoResume: c.NoResume, TooLarge: c.TooLarge, WithAi: c.WithAI}, nil
}

// ListJobadderCvFixes handles GET /v1/jobadder/cv-check/fixes.
func (h *HTTP) ListJobadderCvFixes(ctx context.Context, req api.ListJobadderCvFixesRequestObject) (api.ListJobadderCvFixesResponseObject, error) {
	limit, after := 50, ""
	if req.Params.Limit != nil {
		limit = *req.Params.Limit
	}
	if req.Params.After != nil {
		after = *req.Params.After
	}
	fixes, more, err := h.svc.Fixes(ctx, authz.MustFromContext(ctx), string(req.Params.Field), string(req.Params.Kind),
		string(req.Params.State), after, limit)
	if err != nil {
		return nil, err
	}
	return api.ListJobadderCvFixes200JSONResponse{Items: fixesToAPI(fixes), More: more}, nil
}

// DecideJobadderCvFixes handles POST /v1/jobadder/cv-check/decide.
func (h *HTTP) DecideJobadderCvFixes(ctx context.Context, req api.DecideJobadderCvFixesRequestObject) (api.DecideJobadderCvFixesResponseObject, error) {
	d := Decision{Field: string(req.Body.Field), Kind: string(req.Body.Kind), State: string(req.Body.State), Accept: req.Body.Accept}
	if req.Body.PersonIds != nil {
		d.PersonIDs = *req.Body.PersonIds
	}
	n, err := h.svc.Decide(ctx, authz.MustFromContext(ctx), d)
	if err != nil {
		return nil, err
	}
	return api.DecideJobadderCvFixes200JSONResponse{Changed: n}, nil
}

// GetJobadderPersonCvCheck handles GET /v1/jobadder/people/{personId}/cv-check.
func (h *HTTP) GetJobadderPersonCvCheck(ctx context.Context, req api.GetJobadderPersonCvCheckRequestObject) (api.GetJobadderPersonCvCheckResponseObject, error) {
	c, err := h.svc.PersonCheck(ctx, authz.MustFromContext(ctx), req.PersonId)
	if err != nil {
		return nil, err
	}
	return api.GetJobadderPersonCvCheck200JSONResponse{Status: api.JobadderCvReadingStatus(c.Status), FileName: orNull(c.FileName),
		ReadAt: orNull(c.ReadAt), Error: orNull(c.Error), Reader: orNull(c.Reader), Fixes: fixesToAPI(c.Fixes)}, nil
}

func fixesToAPI(fixes []Fix) []api.JobadderCvFix {
	out := make([]api.JobadderCvFix, len(fixes))
	for i, f := range fixes {
		out[i] = api.JobadderCvFix{PersonId: f.PersonID, JobadderName: f.JobAdderName, Field: api.JobadderCvField(f.Field),
			Kind: api.JobadderCvKind(f.Kind), Reason: api.JobadderCvReason(f.Reason), JobadderValue: orNull(f.JobAdder),
			CvValue: f.CV, State: api.JobadderCvState(f.State), DecidedAt: orNull(f.DecidedAt)}
	}
	return out
}
