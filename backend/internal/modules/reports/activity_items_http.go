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
	r, err := h.svc.ActivityItems(ctx, authz.MustFromContext(ctx), period, day(req.Params.Day), day(req.Params.From), day(req.Params.To), req.Params.Activity, req.Params.UserId)
	if err != nil {
		return nil, err
	}
	out := api.ActivityItems{
		Period: reportPeriod(r.Period), Activity: r.Activity, Total: r.Total,
		From: openapi_types.Date{Time: r.From}, To: openapi_types.Date{Time: r.To}, Items: itemsToAPI(r.Items),
	}
	return api.GetActivityItems200JSONResponse(out), nil
}

// itemsToAPI is a list's items as the contract has them (activity and
// performance lists alike).
func itemsToAPI(views []ItemView) []api.ActivityItem {
	out := make([]api.ActivityItem, len(views))
	for i, v := range views {
		it := api.ActivityItem{At: v.At, DayOnly: v.DayOnly, Subject: recordToAPI(v.Subject), Job: recordToAPI(v.Job),
			By: nullable.NewNullNullable[api.ActivityPerson](), Kind: nullable.NewNullNullable[string](),
			InterviewAt: nullable.NewNullNullable[time.Time](), StartDate: nullable.NewNullNullable[openapi_types.Date](),
			Fee: nullable.NewNullNullable[api.MoneyTotal](), With: make([]api.ActivityPerson, len(v.With))}
		for j, id := range v.With {
			it.With[j] = api.ActivityPerson{Id: id, Name: v.WithNames[j]}
		}
		if v.By != "" { // a placement credited to no one has no one
			it.By = nullable.NewNullableWithValue(api.ActivityPerson{Id: v.By, Name: v.ByName})
		}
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
		if v.Fee != nil {
			it.Fee = nullable.NewNullableWithValue(api.MoneyTotal{Currency: v.Fee.Currency, Amount: v.Fee.Amount})
		}
		out[i] = it
	}
	return out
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
