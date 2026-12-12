package leads

// HTTP handlers for the morning lead inbox (1.179.0).

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetLeadInbox handles GET /v1/job-leads/inbox.
func (h *HTTP) GetLeadInbox(ctx context.Context, _ api.GetLeadInboxRequestObject) (api.GetLeadInboxResponseObject, error) {
	v, err := h.svc.Inbox(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	items := make([]api.LeadInboxItem, len(v.Items))
	for i, it := range v.Items {
		items[i] = api.LeadInboxItem{Lead: leadToAPI(it.View), Why: it.Why, People: it.People}
	}
	return api.GetLeadInbox200JSONResponse{Day: openapi_types.Date{Time: v.Day}, Items: items, More: v.More, Morning: morningToAPI(v.Morning)}, nil
}

// StartLeadMorningSearch handles POST /v1/job-leads/inbox/morning-search.
func (h *HTTP) StartLeadMorningSearch(ctx context.Context, _ api.StartLeadMorningSearchRequestObject) (api.StartLeadMorningSearchResponseObject, error) {
	v, err := h.svc.StartMorning(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.StartLeadMorningSearch202JSONResponse(morningToAPI(v)), nil
}

// SaveLeadMorningSetting handles PUT /v1/job-leads/inbox/setting.
func (h *HTTP) SaveLeadMorningSetting(ctx context.Context, req api.SaveLeadMorningSettingRequestObject) (api.SaveLeadMorningSettingResponseObject, error) {
	v, err := h.svc.SaveMorningSetting(ctx, authz.MustFromContext(ctx), req.Body.Enabled, req.Body.Region)
	if err != nil {
		return nil, err
	}
	return api.SaveLeadMorningSetting200JSONResponse(morningToAPI(v)), nil
}

func morningToAPI(v MorningView) api.LeadMorning {
	titles := v.Titles
	if titles == nil {
		titles = []string{}
	}
	var note *string
	if v.Note != "" {
		note = &v.Note
	}
	return api.LeadMorning{Enabled: v.Enabled, Region: v.Region, State: api.LeadMorningState(v.State), Titles: titles,
		Found: v.Found, Added: v.Added, Note: c.OrNull(note)}
}
