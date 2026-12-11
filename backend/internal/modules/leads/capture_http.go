package leads

import (
	"context"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// CaptureJobLeads handles POST /v1/job-leads/capture-batch (the jobs picked
// from a LinkedIn companion job search).
func (h *HTTP) CaptureJobLeads(ctx context.Context, req api.CaptureJobLeadsRequestObject) (api.CaptureJobLeadsResponseObject, error) {
	ads := make([]CapturedAd, len(req.Body.Items))
	for i, b := range req.Body.Items {
		ads[i] = CapturedAd{URL: b.Url, CompanyName: b.CompanyName, Title: b.Title, Location: b.Location, AdText: b.AdText, PostedAt: b.PostedAt, CompanyPage: b.CompanyUrl}
	}
	saved, err := h.svc.CaptureMany(ctx, authz.MustFromContext(ctx), ads)
	if err != nil {
		return nil, err
	}
	out := api.JobLeadCaptureOutcome{Items: make([]api.JobLeadCaptured, len(saved))}
	for i, c := range saved {
		out.Items[i] = api.JobLeadCaptured{JobLeadId: c.LeadID, Created: c.Created, Already: knownMatch(c.Already)}
		if c.Created {
			out.Created++
		} else {
			out.Already++
		}
	}
	return api.CaptureJobLeads200JSONResponse(out), nil
}

// KnownJobLeads handles POST /v1/job-leads/known.
func (h *HTTP) KnownJobLeads(ctx context.Context, req api.KnownJobLeadsRequestObject) (api.KnownJobLeadsResponseObject, error) {
	jobs := make([]KnownQuery, len(req.Body.Items))
	for i, b := range req.Body.Items {
		jobs[i] = KnownQuery{URL: b.Url, CompanyName: b.CompanyName, Title: b.Title}
	}
	known, err := h.svc.Known(ctx, authz.MustFromContext(ctx), jobs)
	if err != nil {
		return nil, err
	}
	out := api.JobLeadKnownList{Items: make([]api.JobLeadKnown, len(known))}
	for i, k := range known {
		out.Items[i] = api.JobLeadKnown{JobLeadId: nullable.NewNullNullable[api.JobLeadId](), By: knownMatch(k.By)}
		if k.LeadID != "" {
			out.Items[i].JobLeadId = nullable.NewNullableWithValue(k.LeadID)
		}
	}
	return api.KnownJobLeads200JSONResponse(out), nil
}

func knownMatch(by string) nullable.Nullable[api.JobLeadKnownMatch] {
	if by == "" {
		return nullable.NewNullNullable[api.JobLeadKnownMatch]()
	}
	return nullable.NewNullableWithValue(api.JobLeadKnownMatch(by))
}
