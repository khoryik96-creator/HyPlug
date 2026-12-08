package reports

// GET /v1/reports/performance/items: what is behind one performance number.

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetPerformanceItems handles GET /v1/reports/performance/items.
func (h *HTTP) GetPerformanceItems(ctx context.Context, req api.GetPerformanceItemsRequestObject) (api.GetPerformanceItemsResponseObject, error) {
	var users []string
	if req.Params.User != nil {
		users = *req.Params.User
	}
	r, err := h.svc.PerformanceItems(ctx, authz.MustFromContext(ctx), day(req.Params.From), day(req.Params.To), users, req.Params.Metric)
	if err != nil {
		return nil, err
	}
	out := api.PerformanceItems{From: openapi_types.Date{Time: r.From}, To: openapi_types.Date{Time: r.To}, Users: r.Users,
		Metric: r.Metric, Total: r.Total, Items: itemsToAPI(r.Items)}
	if out.Users == nil {
		out.Users = []string{}
	}
	return api.GetPerformanceItems200JSONResponse(out), nil
}
