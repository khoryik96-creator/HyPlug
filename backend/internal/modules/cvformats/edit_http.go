package cvformats

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetStudioCvContent handles GET /v1/studio-cvs/{studioCvId}/content.
func (h *HTTP) GetStudioCvContent(ctx context.Context, req api.GetStudioCvContentRequestObject) (api.GetStudioCvContentResponseObject, error) {
	out, err := h.svc.StudioContent(ctx, authz.MustFromContext(ctx), req.StudioCvId)
	if err != nil {
		return nil, err
	}
	return api.GetStudioCvContent200JSONResponse(out), nil
}

// SaveStudioCvContent handles PUT /v1/studio-cvs/{studioCvId}/content.
func (h *HTTP) SaveStudioCvContent(ctx context.Context, req api.SaveStudioCvContentRequestObject) (api.SaveStudioCvContentResponseObject, error) {
	out, err := h.svc.SaveStudioContent(ctx, authz.MustFromContext(ctx), req.StudioCvId, *req.Body)
	if err != nil {
		return nil, err
	}
	return api.SaveStudioCvContent202JSONResponse(out), nil
}
