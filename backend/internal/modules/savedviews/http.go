package savedviews

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the saved_views operations of the contract.
type HTTP struct{ svc *Service }

// ListSavedViews handles GET /v1/saved-views.
func (h *HTTP) ListSavedViews(ctx context.Context, req api.ListSavedViewsRequestObject) (api.ListSavedViewsResponseObject, error) {
	items, err := h.svc.List(ctx, authz.MustFromContext(ctx), string(req.Params.Kind))
	if err != nil {
		return nil, err
	}
	out := api.ListSavedViews200JSONResponse{Items: make([]api.SavedView, len(items))}
	for i, item := range items {
		out.Items[i] = toAPI(item)
	}
	return out, nil
}

// CreateSavedView handles POST /v1/saved-views.
func (h *HTTP) CreateSavedView(ctx context.Context, req api.CreateSavedViewRequestObject) (api.CreateSavedViewResponseObject, error) {
	item, err := h.svc.Create(ctx, authz.MustFromContext(ctx), string(req.Body.Kind), req.Body.Name, req.Body.Query)
	if err != nil {
		return nil, err
	}
	return api.CreateSavedView201JSONResponse(toAPI(item)), nil
}

// UpdateSavedView handles PATCH /v1/saved-views/{savedViewId}.
func (h *HTTP) UpdateSavedView(ctx context.Context, req api.UpdateSavedViewRequestObject) (api.UpdateSavedViewResponseObject, error) {
	item, err := h.svc.Update(ctx, authz.MustFromContext(ctx), req.SavedViewId, req.Body.Name, (*map[string]any)(req.Body.Query))
	if err != nil {
		return nil, err
	}
	return api.UpdateSavedView200JSONResponse(toAPI(item)), nil
}

// DeleteSavedView handles DELETE /v1/saved-views/{savedViewId}.
func (h *HTTP) DeleteSavedView(ctx context.Context, req api.DeleteSavedViewRequestObject) (api.DeleteSavedViewResponseObject, error) {
	if err := h.svc.Delete(ctx, authz.MustFromContext(ctx), req.SavedViewId); err != nil {
		return nil, err
	}
	return api.DeleteSavedView204Response{}, nil
}

func toAPI(item SavedView) api.SavedView {
	return api.SavedView{Id: item.ID, Kind: api.SavedViewKind(item.Kind), Name: item.Name, Query: item.Query, CreatedAt: item.CreatedAt}
}
