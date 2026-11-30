package reports

// GET /v1/reports/activity/items: what is behind one activity number.

import (
	"context"
	"time"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetActivityItems handles GET /v1/reports/activity/items.
func (h *HTTP) GetActivityItems(ctx context.Context, req api.GetActivityItemsRequestObject) (api.GetActivityItemsResponseObject, error) {
	period := Week
	if req.Params.Period != nil {
		period = string(*req.Params.Period)
	}
	r, err := h.svc.ActivityItems(ctx, authz.MustFromContext(ctx), period, day(req.Params.Day), req.Params.Activity, req.Params.UserId)
	if err != nil {
		return nil, err
	}
	out := api.ActivityItems{
		Period: api.ActivityPeriod(r.Period), Activity: r.Activity, Total: r.Total,
		From: openapi_types.Date{Time: r.From}, To: openapi_types.Date{Time: r.To}, Items: make([]api.ActivityItem, len(r.Items)),
	}
	for i, v := range r.Items {
		it := api.ActivityItem{At: v.At, DayOnly: v.DayOnly, Subject: recordToAPI(v.Subject), Job: recordToAPI(v.Job),
			Kind: nullable.NewNullNullable[string](), InterviewAt: nullable.NewNullNullable[time.Time](), StartDate: nullable.NewNullNullable[openapi_types.Date]()}
		it.By.Id, it.By.Name = v.By, v.ByName
		if v.Kind != "" {
			it.Kind = nullable.NewNullableWithValue(v.Kind)
		}
		if v.When != nil {
			switch v.Activity {
			case ActInterviews:
				it.InterviewAt = nullable.NewNullableWithValue(*v.When)
			case ActPlacements:
				it.StartDate = nullable.NewNullableWithValue(openapi_types.Date{Time: *v.When})
			}
		}
		out.Items[i] = it
	}
	return api.GetActivityItems200JSONResponse(out), nil
}

func recordToAPI(r *Record) nullable.Nullable[api.ActivityRecord] {
	if r == nil {
		return nullable.NewNullNullable[api.ActivityRecord]()
	}
	out := api.ActivityRecord{Type: api.ActivityRecordType(r.Type), Id: r.ID, Name: r.Name, Detail: nullable.NewNullNullable[string]()}
	if r.Detail != nil {
		out.Detail = nullable.NewNullableWithValue(*r.Detail)
	}
	return nullable.NewNullableWithValue(out)
}
