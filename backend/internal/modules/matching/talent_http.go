package matching

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// StartTalentSearch handles POST /v1/talent-searches.
func (h *HTTP) StartTalentSearch(ctx context.Context, req api.StartTalentSearchRequestObject) (api.StartTalentSearchResponseObject, error) {
	p := authz.MustFromContext(ctx)
	row, err := h.svc.StartTalentSearch(ctx, p, *req.Body)
	if err != nil {
		return nil, err
	}
	out, err := h.svc.TalentSearch(ctx, p, row.ID)
	if err != nil {
		return nil, err
	}
	return api.StartTalentSearch202JSONResponse(out), nil
}

// GetTalentSearch handles GET /v1/talent-searches/{searchId}.
func (h *HTTP) GetTalentSearch(ctx context.Context, req api.GetTalentSearchRequestObject) (api.GetTalentSearchResponseObject, error) {
	out, err := h.svc.TalentSearch(ctx, authz.MustFromContext(ctx), req.SearchId)
	if err != nil {
		return nil, err
	}
	return api.GetTalentSearch200JSONResponse(out), nil
}

// ListTalentSearches handles GET /v1/talent-searches.
func (h *HTTP) ListTalentSearches(ctx context.Context, _ api.ListTalentSearchesRequestObject) (api.ListTalentSearchesResponseObject, error) {
	items, err := h.svc.TalentSearches(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.ListTalentSearches200JSONResponse{Items: items}, nil
}

// StartSearchWriting handles POST /v1/talent-searches/writings.
func (h *HTTP) StartSearchWriting(ctx context.Context, req api.StartSearchWritingRequestObject) (api.StartSearchWritingResponseObject, error) {
	out, err := h.svc.StartSearchWriting(ctx, authz.MustFromContext(ctx), *req.Body)
	if err != nil {
		return nil, err
	}
	return api.StartSearchWriting202JSONResponse(out), nil
}

// GetSearchWriting handles GET /v1/talent-searches/writings/{writingId}.
func (h *HTTP) GetSearchWriting(ctx context.Context, req api.GetSearchWritingRequestObject) (api.GetSearchWritingResponseObject, error) {
	out, err := h.svc.SearchWriting(ctx, authz.MustFromContext(ctx), req.WritingId)
	if err != nil {
		return nil, err
	}
	return api.GetSearchWriting200JSONResponse(out), nil
}

// StartTalentRound handles POST /v1/talent-searches/{searchId}/rounds.
func (h *HTTP) StartTalentRound(ctx context.Context, req api.StartTalentRoundRequestObject) (api.StartTalentRoundResponseObject, error) {
	p := authz.MustFromContext(ctx)
	if err := h.svc.StartTalentRound(ctx, p, req.SearchId, *req.Body); err != nil {
		return nil, err
	}
	out, err := h.svc.TalentSearch(ctx, p, req.SearchId)
	if err != nil {
		return nil, err
	}
	return api.StartTalentRound202JSONResponse(out), nil
}
