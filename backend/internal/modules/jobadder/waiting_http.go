package jobadder

import (
	"context"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// ListJobadderWaiting handles GET /v1/jobadder/transfer/waiting.
func (h *HTTP) ListJobadderWaiting(ctx context.Context, req api.ListJobadderWaitingRequestObject) (api.ListJobadderWaitingResponseObject, error) {
	wq := WaitingQuery{Entity: string(req.Params.Entity)}
	if req.Params.Bucket != nil {
		wq.Bucket = string(*req.Params.Bucket)
	}
	if req.Params.Q != nil {
		wq.Q = *req.Params.Q
	}
	if req.Params.After != nil {
		wq.After = *req.Params.After
	}
	page, err := h.svc.Waiting(ctx, authz.MustFromContext(ctx), wq)
	if err != nil {
		return nil, err
	}
	out := api.ListJobadderWaiting200JSONResponse{Items: make([]api.JobadderWaitingItem, len(page.Items)), Matched: page.Matched, Next: orNull(page.Next),
		Counts: api.JobadderWaitingCounts{Companies: page.Counts["companies"], Contacts: page.Counts["contacts"], Jobs: page.Counts["jobs"],
			Placements: page.Counts["placements"]},
		Buckets: api.JobadderWaitingBuckets{Keep: page.Buckets[BucketKeep], Check: page.Buckets[BucketCheck], Moved: page.Buckets[BucketMoved],
			Dead: page.Buckets[BucketDead], Unsorted: page.Buckets[Unsorted]}}
	for i, w := range page.Items {
		out.Items[i] = waitingToAPI(w)
	}
	return out, nil
}

// GetJobadderWaiting handles GET /v1/jobadder/transfer/waiting/{recordId}.
func (h *HTTP) GetJobadderWaiting(ctx context.Context, req api.GetJobadderWaitingRequestObject) (api.GetJobadderWaitingResponseObject, error) {
	w, fields, err := h.svc.WaitingRecord(ctx, authz.MustFromContext(ctx), req.RecordId)
	if err != nil {
		return nil, err
	}
	return api.GetJobadderWaiting200JSONResponse{Item: waitingToAPI(w), Fields: fieldsToAPI(fields)}, nil
}

func waitingToAPI(w Waiting) api.JobadderWaitingItem {
	out := api.JobadderWaitingItem{Id: w.ID, JobadderId: w.JobadderID, Entity: api.JobadderWaitingEntity(w.Entity), Name: w.Name,
		Company: orNull(w.Company), Position: orNull(w.Position), Email: orNull(w.Email), Phone: orNull(w.Phone), Website: orNull(w.Website),
		Industry: orNull(w.Industry), Location: orNull(w.Location), Status: orNull(w.Status), Date: orNull(w.Date), Job: orNull(w.Job),
		Jobs: orNull(w.Jobs), Placements: orNull(w.Placements), Score: orNull(w.Score), Reasons: w.Reasons, KeptBack: w.KeptBack, Forgotten: w.Forgotten,
		LastActive: nullable.NewNullNullable[openapi_types.Date](), Bucket: nullable.NewNullNullable[api.JobadderContactBucket](),
		Stays: nullable.NewNullNullable[api.JobadderWaitingStays]()}
	if w.Reasons == nil {
		out.Reasons = []string{}
	}
	if w.LastActive != nil {
		out.LastActive = nullable.NewNullableWithValue(openapi_types.Date{Time: *w.LastActive})
	}
	if w.Stays != "" {
		out.Stays = nullable.NewNullableWithValue(api.JobadderWaitingStays(w.Stays))
	}
	if w.Bucket != nil {
		out.Bucket = nullable.NewNullableWithValue(api.JobadderContactBucket(*w.Bucket))
	}
	return out
}
