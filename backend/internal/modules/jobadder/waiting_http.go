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
	wq.Companies = companiesFilter(req.Params.Category, req.Params.Linkedin)
	if req.Params.View != nil {
		wq.LeftOut = *req.Params.View == api.JobadderWaitingViewLeftOut
	}
	if req.Params.After != nil {
		wq.After = *req.Params.After
	}
	page, err := h.svc.Waiting(ctx, authz.MustFromContext(ctx), wq)
	if err != nil {
		return nil, err
	}
	out := api.ListJobadderWaiting200JSONResponse{Items: make([]api.JobadderWaitingItem, len(page.Items)), Matched: page.Matched, Next: orNull(page.Next),
		Counts: waitingCounts(page.Counts), LeftOut: waitingCounts(page.LeftOut),
		Buckets: waitingBuckets(page.Buckets), Companies: nullable.NewNullNullable[api.JobadderWaitingCompanies]()}
	if n := page.Companies; n != nil {
		of := api.JobadderWaitingCompanies{NoLinkedin: n.NoLinkedin, Categories: []struct {
			Category api.JobadderWaitingCategory `json:"category"`
			Count    int                         `json:"count"`
		}{}}
		for _, c := range n.Categories {
			of.Categories = append(of.Categories, struct {
				Category api.JobadderWaitingCategory `json:"category"`
				Count    int                         `json:"count"`
			}(c))
		}
		out.Companies = nullable.NewNullableWithValue(of)
	}
	for i, w := range page.Items {
		out.Items[i] = waitingToAPI(w)
	}
	return out, nil
}

// GetJobadderWaiting handles GET /v1/jobadder/transfer/waiting/{recordId}.
func (h *HTTP) GetJobadderWaiting(ctx context.Context, req api.GetJobadderWaitingRequestObject) (api.GetJobadderWaitingResponseObject, error) {
	w, err := h.svc.WaitingRecord(ctx, authz.MustFromContext(ctx), req.RecordId)
	if err != nil {
		return nil, err
	}
	out := api.GetJobadderWaiting200JSONResponse{Item: waitingToAPI(w.Waiting), Fields: fieldsToAPI(w.Fields), Version: w.Version,
		Editable: make([]api.JobadderWaitingField, len(w.Form)), InHyplug: nullable.NewNullNullable[api.JobadderWaitingInHyplug](),
		EditedBy: orNull(w.EditedBy), EditedAt: orNull(w.EditedAt), Files: make([]api.JobadderCompanyFile, len(w.Files))}
	for i, f := range w.Files {
		out.Files[i] = api.JobadderCompanyFile{Name: f.Name, Section: api.JobadderCompanyFileSection(f.Section), SizeBytes: f.Size}
	}
	for i, f := range w.Form {
		out.Editable[i] = api.JobadderWaitingField{Field: api.JobadderWaitingFieldName(f.Name), Value: orNull(f.Value), Sent: orNull(f.Sent),
			Shown: orNull(f.Shown), SentShown: orNull(f.SentShown), Changed: f.Changed, Required: f.Required, HidesMoney: f.HidesMoney, Locked: f.Locked}
	}
	if m := w.InHyPlug; m != nil {
		out.InHyplug = nullable.NewNullableWithValue(api.JobadderWaitingInHyplug{Id: m.ID, By: api.JobadderWaitingInHyplugBy(m.By)})
	}
	return out, nil
}

func waitingCounts(n map[string]int) api.JobadderWaitingCounts {
	return api.JobadderWaitingCounts{Companies: n["companies"], Contacts: n["contacts"], Jobs: n["jobs"], Placements: n["placements"]}
}

func waitingBuckets(n map[string]int) api.JobadderWaitingBuckets {
	return api.JobadderWaitingBuckets{Keep: n[BucketKeep], Check: n[BucketCheck], Moved: n[BucketMoved], Dead: n[BucketDead], Unsorted: n[Unsorted]}
}

func waitingToAPI(w Waiting) api.JobadderWaitingItem {
	out := api.JobadderWaitingItem{Id: w.ID, JobadderId: w.JobadderID, Entity: api.JobadderWaitingEntity(w.Entity), Name: w.Name,
		Company: orNull(w.Company), Position: orNull(w.Position), Email: orNull(w.Email), Phone: orNull(w.Phone), Website: orNull(w.Website),
		Industry: orNull(w.Industry), Location: orNull(w.Location), Status: orNull(w.Status), Date: orNull(w.Date), Job: orNull(w.Job),
		Jobs: orNull(w.Jobs), Placements: orNull(w.Placements), Score: orNull(w.Score), Reasons: w.Reasons, KeptBack: w.KeptBack, Forgotten: w.Forgotten, Edited: w.Edited,
		Category: orNull(w.Category), LinkedinUrl: orNull(w.LinkedinURL), Files: len(w.Files),
		LeftOut:    nullable.NewNullNullable[api.JobadderLeftOut](),
		LastActive: nullable.NewNullNullable[openapi_types.Date](), Bucket: nullable.NewNullNullable[api.JobadderContactBucket](),
		Stays: nullable.NewNullNullable[api.JobadderWaitingStays]()}
	if w.Reasons == nil {
		out.Reasons = []string{}
	}
	if w.LastActive != nil {
		out.LastActive = nullable.NewNullableWithValue(openapi_types.Date{Time: *w.LastActive})
	}
	if w.SetAt != nil {
		out.LeftOut = nullable.NewNullableWithValue(api.JobadderLeftOut{By: orNull(w.SetByName), At: *w.SetAt})
	}
	if w.Stays != "" {
		out.Stays = nullable.NewNullableWithValue(api.JobadderWaitingStays(w.Stays))
	}
	if w.Bucket != nil {
		out.Bucket = nullable.NewNullableWithValue(api.JobadderContactBucket(*w.Bucket))
	}
	return out
}
