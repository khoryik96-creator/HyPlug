package leads

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// ListLeadRuns handles GET /v1/lead-finder/runs.
func (h *HTTP) ListLeadRuns(ctx context.Context, req api.ListLeadRunsRequestObject) (api.ListLeadRunsResponseObject, error) {
	limit := 10
	if req.Params.Limit != nil {
		limit = min(50, max(1, *req.Params.Limit))
	}
	runs, err := h.svc.Runs(ctx, authz.MustFromContext(ctx), req.Params.CandidateId, limit)
	if err != nil {
		return nil, err
	}
	out := api.ListLeadRuns200JSONResponse{Items: make([]api.LeadRun, len(runs))}
	for i, r := range runs {
		out.Items[i] = runToAPI(r)
	}
	return out, nil
}

// CreateLeadRun handles POST /v1/lead-finder/runs.
func (h *HTTP) CreateLeadRun(ctx context.Context, req api.CreateLeadRunRequestObject) (api.CreateLeadRunResponseObject, error) {
	run, err := h.svc.CreateRun(ctx, authz.MustFromContext(ctx), *req.Body)
	if err != nil {
		return nil, err
	}
	return api.CreateLeadRun202JSONResponse(runToAPI(run)), nil
}

// GetLeadRun handles GET /v1/lead-finder/runs/{leadRunId}.
func (h *HTTP) GetLeadRun(ctx context.Context, req api.GetLeadRunRequestObject) (api.GetLeadRunResponseObject, error) {
	run, err := h.svc.Run(ctx, authz.MustFromContext(ctx), req.LeadRunId)
	if err != nil {
		return nil, err
	}
	return api.GetLeadRun200JSONResponse(runToAPI(run)), nil
}

// SaveLeadRunResults handles POST /v1/lead-finder/runs/{leadRunId}/saves.
func (h *HTTP) SaveLeadRunResults(ctx context.Context, req api.SaveLeadRunResultsRequestObject) (api.SaveLeadRunResultsResponseObject, error) {
	run, err := h.svc.SaveResults(ctx, authz.MustFromContext(ctx), req.LeadRunId, req.Body.LeadIds)
	if err != nil {
		return nil, err
	}
	return api.SaveLeadRunResults200JSONResponse(runToAPI(run)), nil
}

// IgnoreLeadRunResults handles POST /v1/lead-finder/runs/{leadRunId}/ignores.
func (h *HTTP) IgnoreLeadRunResults(ctx context.Context, req api.IgnoreLeadRunResultsRequestObject) (api.IgnoreLeadRunResultsResponseObject, error) {
	run, err := h.svc.IgnoreResults(ctx, authz.MustFromContext(ctx), req.LeadRunId, req.Body.LeadIds, req.Body.Ignored)
	if err != nil {
		return nil, err
	}
	return api.IgnoreLeadRunResults200JSONResponse(runToAPI(run)), nil
}

func runToAPI(v RunView) api.LeadRun {
	r := v.Run
	out := api.LeadRun{
		Id: r.ID, CandidateId: r.CandidateID, CandidateName: v.CandidateName, DocumentId: r.DocumentID, Input: v.Input,
		Status: api.LeadRunStatus(r.Status), Role: c.OrNull(r.Role), Titles: r.Titles, Warning: c.OrNull(r.Warning), Error: c.OrNull(r.Error),
		Looked: int(r.Looked), Found: int(r.Found), CreatedAt: r.CreatedAt, FinishedAt: c.OrNull(r.FinishedAt),
		Warnings: r.Warnings, Provider: providerOrNull(r.Provider), SearchCalls: int(r.SearchCalls),
	}
	if out.Titles == nil {
		out.Titles = []string{}
	}
	if out.Warnings == nil {
		out.Warnings = []string{}
	}
	if v.WebResults != nil {
		web := webResultsToAPI(v.WebResults)
		out.WebResults = &web
	}
	if v.Results != nil {
		results := make([]api.LeadRunResult, len(v.Results))
		for i, x := range v.Results {
			why := x.Why
			if why == nil {
				why = []string{}
			}
			results[i] = api.LeadRunResult{Lead: leadToAPI(x.Lead), Relevance: x.Relevance, Why: why, Saved: x.Saved, Ignored: x.Ignored}
		}
		out.Results = &results
	}
	return out
}
