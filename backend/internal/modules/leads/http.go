package leads

import (
	"context"
	"time"

	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the leads operations of the contract.
type HTTP struct{ svc *Service }

// ListLeadSources handles GET /v1/lead-sources.
func (h *HTTP) ListLeadSources(ctx context.Context, _ api.ListLeadSourcesRequestObject) (api.ListLeadSourcesResponseObject, error) {
	rows, err := h.svc.Sources(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListLeadSources200JSONResponse{Items: make([]api.LeadSource, len(rows))}
	for i, r := range rows {
		out.Items[i] = sourceToAPI(r)
	}
	return out, nil
}

// CreateLeadSource handles POST /v1/lead-sources.
func (h *HTTP) CreateLeadSource(ctx context.Context, req api.CreateLeadSourceRequestObject) (api.CreateLeadSourceResponseObject, error) {
	b := req.Body
	name := ""
	if b.Name != nil {
		name = *b.Name
	}
	row, err := h.svc.CreateSource(ctx, authz.MustFromContext(ctx), string(b.Kind), b.Identifier, name, b.CompanyId)
	if err != nil {
		return nil, err
	}
	return api.CreateLeadSource201JSONResponse(sourceToAPI(row)), nil
}

// UpdateLeadSource handles PATCH /v1/lead-sources/{leadSourceId}.
func (h *HTTP) UpdateLeadSource(ctx context.Context, req api.UpdateLeadSourceRequestObject) (api.UpdateLeadSourceResponseObject, error) {
	b := req.Body
	row, err := h.svc.UpdateSource(ctx, authz.MustFromContext(ctx), req.LeadSourceId, b.Version, SourcePatch{
		Name: c.Required(b.Name), CompanyID: c.Optional(b.CompanyId, c.Same[string]), Active: c.Required(b.Active),
	})
	if err != nil {
		return nil, err
	}
	return api.UpdateLeadSource200JSONResponse(sourceToAPI(row)), nil
}

// DeleteLeadSource handles DELETE /v1/lead-sources/{leadSourceId}.
func (h *HTTP) DeleteLeadSource(ctx context.Context, req api.DeleteLeadSourceRequestObject) (api.DeleteLeadSourceResponseObject, error) {
	if err := h.svc.DeleteSource(ctx, authz.MustFromContext(ctx), req.LeadSourceId); err != nil {
		return nil, err
	}
	return api.DeleteLeadSource204Response{}, nil
}

// CheckLeadSource handles POST /v1/lead-sources/{leadSourceId}/checks.
func (h *HTTP) CheckLeadSource(ctx context.Context, req api.CheckLeadSourceRequestObject) (api.CheckLeadSourceResponseObject, error) {
	row, err := h.svc.CheckNow(ctx, authz.MustFromContext(ctx), req.LeadSourceId)
	if err != nil {
		return nil, err
	}
	return api.CheckLeadSource202JSONResponse(sourceToAPI(row)), nil
}

// ListJobLeads handles GET /v1/job-leads.
func (h *HTTP) ListJobLeads(ctx context.Context, req api.ListJobLeadsRequestObject) (api.ListJobLeadsResponseObject, error) {
	q := req.Params
	limit := 100
	if q.Limit != nil {
		limit = min(500, max(1, *q.Limit))
	}
	rows, next, err := h.svc.Leads(ctx, authz.MustFromContext(ctx), LeadFilter{
		Status: c.Convert[string](q.Status), SourceID: q.SourceId, Origin: c.Convert[string](q.Origin), Site: c.Convert[string](q.Site), Folder: q.Folder, Open: q.Open, Q: trimmed(q.Q),
		Favorites: q.Favorites != nil && *q.Favorites, CandidateID: q.CandidateId, Cursor: q.Cursor, Limit: limit,
	})
	if err != nil {
		return nil, err
	}
	out := api.ListJobLeads200JSONResponse{Items: make([]api.JobLead, len(rows)), NextCursor: c.OrNull(next)}
	for i, r := range rows {
		out.Items[i] = leadToAPI(r)
	}
	return out, nil
}

// CreateJobLead handles POST /v1/job-leads.
func (h *HTTP) CreateJobLead(ctx context.Context, req api.CreateJobLeadRequestObject) (api.CreateJobLeadResponseObject, error) {
	b := req.Body
	row, err := h.svc.CreateLead(ctx, authz.MustFromContext(ctx), ManualLead{
		CompanyName: b.CompanyName, Title: b.Title, Location: b.Location, URL: b.Url, Notes: b.Notes, AdText: b.AdText, CompanyID: b.CompanyId, PostedAt: b.PostedAt,
	})
	if err != nil {
		return nil, err
	}
	return api.CreateJobLead201JSONResponse(leadToAPI(row)), nil
}

// CaptureJobLead handles POST /v1/job-leads/capture.
func (h *HTTP) CaptureJobLead(ctx context.Context, req api.CaptureJobLeadRequestObject) (api.CaptureJobLeadResponseObject, error) {
	b := req.Body
	row, created, err := h.svc.Capture(ctx, authz.MustFromContext(ctx), CapturedAd{
		URL: b.Url, CompanyName: b.CompanyName, Title: b.Title, Location: b.Location, AdText: b.AdText, PostedAt: b.PostedAt, CompanyPage: b.CompanyUrl,
	})
	if err != nil {
		return nil, err
	}
	if created {
		return api.CaptureJobLead201JSONResponse(leadToAPI(row)), nil
	}
	return api.CaptureJobLead200JSONResponse(leadToAPI(row)), nil
}

// GetJobLead handles GET /v1/job-leads/{jobLeadId}.
func (h *HTTP) GetJobLead(ctx context.Context, req api.GetJobLeadRequestObject) (api.GetJobLeadResponseObject, error) {
	row, err := h.svc.Lead(ctx, authz.MustFromContext(ctx), req.JobLeadId)
	if err != nil {
		return nil, err
	}
	out := leadToAPI(row)
	out.Ad = nullable.NewNullNullable[api.JobLeadAd]()
	if row.Ad != nil {
		out.Ad = nullable.NewNullableWithValue(api.JobLeadAd{Text: row.Ad.Description, Truncated: row.Ad.Truncated, SavedAt: row.Ad.ObservedAt})
	}
	return api.GetJobLead200JSONResponse(out), nil
}

// UpdateJobLead handles PATCH /v1/job-leads/{jobLeadId}.
func (h *HTTP) UpdateJobLead(ctx context.Context, req api.UpdateJobLeadRequestObject) (api.UpdateJobLeadResponseObject, error) {
	b := req.Body
	row, err := h.svc.UpdateLead(ctx, authz.MustFromContext(ctx), req.JobLeadId, b.Version, LeadPatch{
		Status: c.Required(c.Convert[string](b.Status)), Notes: c.Optional(b.Notes, c.Same[string]), CompanyID: c.Optional(b.CompanyId, c.Same[string]),
		FollowUpOn: c.Optional(b.FollowUpOn, func(d openapi_types.Date) time.Time { return d.Time }),
	})
	if err != nil {
		return nil, err
	}
	return api.UpdateJobLead200JSONResponse(leadToAPI(row)), nil
}

// FavoriteJobLead handles PUT /v1/job-leads/{jobLeadId}/favorite.
func (h *HTTP) FavoriteJobLead(ctx context.Context, req api.FavoriteJobLeadRequestObject) (api.FavoriteJobLeadResponseObject, error) {
	if err := h.svc.SetFavorite(ctx, authz.MustFromContext(ctx), req.JobLeadId, true); err != nil {
		return nil, err
	}
	return api.FavoriteJobLead204Response{}, nil
}

// UnfavoriteJobLead handles DELETE /v1/job-leads/{jobLeadId}/favorite.
func (h *HTTP) UnfavoriteJobLead(ctx context.Context, req api.UnfavoriteJobLeadRequestObject) (api.UnfavoriteJobLeadResponseObject, error) {
	if err := h.svc.SetFavorite(ctx, authz.MustFromContext(ctx), req.JobLeadId, false); err != nil {
		return nil, err
	}
	return api.UnfavoriteJobLead204Response{}, nil
}

func sourceToAPI(r store.LeadSource) api.LeadSource {
	return api.LeadSource{
		Id: r.ID, Version: int(r.Version), Kind: api.LeadSourceKind(r.Kind), Identifier: r.Identifier, Name: r.Name,
		CompanyId: c.OrNull(r.CompanyID), Active: r.Active, OpenLeads: int(r.OpenLeads),
		LastCheckedAt: c.OrNull(r.LastCheckedAt), LastError: c.OrNull(r.LastError), NextCheckAt: c.OrNull(r.NextCheckAt), CreatedAt: r.CreatedAt,
	}
}

func leadToAPI(v LeadView) api.JobLead {
	r := v.Lead
	var followUp *openapi_types.Date
	if r.FollowUpOn != nil {
		followUp = &openapi_types.Date{Time: *r.FollowUpOn}
	}
	portal := Portal(r.Url, r.SourceKind)
	signals, copies := signalsToAPI(v)
	return api.JobLead{
		Signals: signals, AlsoAt: copies,
		Id: r.ID, Version: int(r.Version), SourceId: c.OrNull(r.SourceID), SourceKind: c.OrNull(c.Convert[api.LeadSourceKind](r.SourceKind)),
		Origin: api.LeadOrigin(r.Origin), Portal: c.OrNull(c.Convert[api.LeadPortal](trimmed(&portal))),
		CompanyName: r.CompanyName, CompanyId: c.OrNull(r.CompanyID), CompanyLinkedinUrl: c.OrNull(firstPage(v.CompanyLinkedin, r.CompanyPage)), Title: r.Title, Location: c.OrNull(r.Location), Url: c.OrNull(r.Url),
		PostedAt: c.OrNull(r.PostedAt), FirstSeenAt: r.FirstSeenAt, LastSeenAt: r.LastSeenAt, ClosedAt: c.OrNull(r.ClosedAt),
		Status: api.LeadStatus(r.Status), FollowUpOn: c.OrNull(followUp), Notes: c.OrNull(r.Notes), Favorite: v.Favorite,
		FoundFor: foundForToAPI(v.FoundFor), SavedBy: &r.CreatedBy, Job: jobToAPI(v.Job),
	}
}

func jobToAPI(j *JobLink) nullable.Nullable[api.JobLeadJob] {
	if j == nil {
		return nullable.NewNullNullable[api.JobLeadJob]()
	}
	return nullable.NewNullableWithValue(api.JobLeadJob{Id: j.ID, Title: j.Title})
}

func foundForToAPI(found []FoundFor) []api.LeadFoundFor {
	out := make([]api.LeadFoundFor, len(found))
	for i, f := range found {
		out[i] = api.LeadFoundFor{CandidateId: f.CandidateID, Name: f.Name}
	}
	return out
}

// DeleteJobLead handles DELETE /v1/job-leads/{jobLeadId} (1.181.0).
func (h *HTTP) DeleteJobLead(ctx context.Context, req api.DeleteJobLeadRequestObject) (api.DeleteJobLeadResponseObject, error) {
	out, err := h.svc.DeleteLead(ctx, authz.MustFromContext(ctx), req.JobLeadId)
	if err != nil {
		return nil, err
	}
	return api.DeleteJobLead200JSONResponse{Deleted: out.Deleted, Kept: out.Kept}, nil
}
