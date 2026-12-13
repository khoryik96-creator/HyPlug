package today

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the today operations of the contract.
type HTTP struct{ svc *Service }

// ListToday handles GET /v1/today.
func (h *HTTP) ListToday(ctx context.Context, _ api.ListTodayRequestObject) (api.ListTodayResponseObject, error) {
	items, err := h.svc.List(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListToday200JSONResponse{Items: make([]api.TodayMark, len(items))}
	for i, item := range items {
		out.Items[i] = toAPI(item)
	}
	return out, nil
}

// CreateTodayMark handles POST /v1/today.
func (h *HTTP) CreateTodayMark(ctx context.Context, req api.CreateTodayMarkRequestObject) (api.CreateTodayMarkResponseObject, error) {
	item, err := h.svc.Create(ctx, authz.MustFromContext(ctx), req.Body.Name)
	if err != nil {
		return nil, err
	}
	return api.CreateTodayMark201JSONResponse(toAPI(item)), nil
}

func toAPI(item TodayMark) api.TodayMark {
	return api.TodayMark{Id: item.ID, Name: item.Name, CreatedAt: item.CreatedAt}
}
