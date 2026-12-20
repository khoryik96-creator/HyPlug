package cvformats

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetOfficeEditing handles GET /v1/formatted-cvs/office-editing.
func (h *HTTP) GetOfficeEditing(_ context.Context, _ api.GetOfficeEditingRequestObject) (api.GetOfficeEditingResponseObject, error) {
	return api.GetOfficeEditing200JSONResponse(h.svc.OfficeEditing()), nil
}

// OpenOfficeEdit handles POST /v1/formatted-cvs/{documentId}/office-edit.
func (h *HTTP) OpenOfficeEdit(ctx context.Context, req api.OpenOfficeEditRequestObject) (api.OpenOfficeEditResponseObject, error) {
	out, err := h.svc.OpenOfficeEdit(ctx, authz.MustFromContext(ctx), req.DocumentId)
	if err != nil {
		return nil, err
	}
	return api.OpenOfficeEdit200JSONResponse(out), nil
}

// GetOfficeEdit handles GET /v1/formatted-cvs/{documentId}/office-edit.
func (h *HTTP) GetOfficeEdit(ctx context.Context, req api.GetOfficeEditRequestObject) (api.GetOfficeEditResponseObject, error) {
	out, err := h.svc.GetOfficeEdit(ctx, authz.MustFromContext(ctx), req.DocumentId, req.Params.Key)
	if err != nil {
		return nil, err
	}
	return api.GetOfficeEdit200JSONResponse(out), nil
}
