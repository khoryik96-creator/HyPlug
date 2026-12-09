package leads

import (
	"context"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// GetLeadSearchSettings handles GET /v1/lead-search/settings.
func (h *HTTP) GetLeadSearchSettings(ctx context.Context, _ api.GetLeadSearchSettingsRequestObject) (api.GetLeadSearchSettingsResponseObject, error) {
	set, err := h.svc.SearchSettings(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetLeadSearchSettings200JSONResponse(settingsToAPI(set)), nil
}

// SaveLeadSearchSettings handles PUT /v1/lead-search/settings.
func (h *HTTP) SaveLeadSearchSettings(ctx context.Context, req api.SaveLeadSearchSettingsRequestObject) (api.SaveLeadSearchSettingsResponseObject, error) {
	b := req.Body
	set, err := h.svc.SaveSearchSettings(ctx, authz.MustFromContext(ctx), string(b.Provider), b.MonthlyCap, b.ApiKey)
	if err != nil {
		return nil, err
	}
	return api.SaveLeadSearchSettings200JSONResponse(settingsToAPI(set)), nil
}

// RemoveLeadSearchKey handles DELETE /v1/lead-search/settings/keys/{leadSearchProvider}.
func (h *HTTP) RemoveLeadSearchKey(ctx context.Context, req api.RemoveLeadSearchKeyRequestObject) (api.RemoveLeadSearchKeyResponseObject, error) {
	set, err := h.svc.RemoveSearchKey(ctx, authz.MustFromContext(ctx), string(req.LeadSearchProvider))
	if err != nil {
		return nil, err
	}
	return api.RemoveLeadSearchKey200JSONResponse(settingsToAPI(set)), nil
}

// TestLeadSearch handles POST /v1/lead-search/settings/test.
func (h *HTTP) TestLeadSearch(ctx context.Context, _ api.TestLeadSearchRequestObject) (api.TestLeadSearchResponseObject, error) {
	n, err := h.svc.TestSearch(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	msg := "The search worked but found nothing for the test search."
	if n > 0 {
		msg = "The search worked: it found results for the test search."
	}
	return api.TestLeadSearch200JSONResponse{Ok: true, Message: msg, Results: n}, nil
}

// CreateLeadSearch handles POST /v1/lead-searches.
func (h *HTTP) CreateLeadSearch(ctx context.Context, req api.CreateLeadSearchRequestObject) (api.CreateLeadSearchResponseObject, error) {
	region := ""
	if req.Body.Region != nil {
		region = *req.Body.Region
	}
	v, err := h.svc.CreateSearch(ctx, authz.MustFromContext(ctx), req.Body.Query, region)
	if err != nil {
		return nil, err
	}
	return api.CreateLeadSearch202JSONResponse(searchToAPI(v)), nil
}

// GetLeadSearch handles GET /v1/lead-searches/{leadSearchId}.
func (h *HTTP) GetLeadSearch(ctx context.Context, req api.GetLeadSearchRequestObject) (api.GetLeadSearchResponseObject, error) {
	v, err := h.svc.Search(ctx, authz.MustFromContext(ctx), req.LeadSearchId)
	if err != nil {
		return nil, err
	}
	return api.GetLeadSearch200JSONResponse(searchToAPI(v)), nil
}

// SaveLeadSearchResults handles POST /v1/lead-searches/{leadSearchId}/saves.
func (h *HTTP) SaveLeadSearchResults(ctx context.Context, req api.SaveLeadSearchResultsRequestObject) (api.SaveLeadSearchResultsResponseObject, error) {
	v, err := h.svc.SaveSearchResults(ctx, authz.MustFromContext(ctx), req.LeadSearchId, req.Body.ResultIds)
	if err != nil {
		return nil, err
	}
	return api.SaveLeadSearchResults200JSONResponse(searchToAPI(v)), nil
}

// SaveLeadRunWebResults handles POST /v1/lead-finder/runs/{leadRunId}/web-saves.
func (h *HTTP) SaveLeadRunWebResults(ctx context.Context, req api.SaveLeadRunWebResultsRequestObject) (api.SaveLeadRunWebResultsResponseObject, error) {
	run, err := h.svc.SaveRunWebResults(ctx, authz.MustFromContext(ctx), req.LeadRunId, req.Body.ResultIds)
	if err != nil {
		return nil, err
	}
	return api.SaveLeadRunWebResults200JSONResponse(runToAPI(run)), nil
}

// SuggestLeadTitles handles POST /v1/lead-finder/title-suggestions.
func (h *HTTP) SuggestLeadTitles(ctx context.Context, req api.SuggestLeadTitlesRequestObject) (api.SuggestLeadTitlesResponseObject, error) {
	out, err := h.svc.SuggestTitles(ctx, authz.MustFromContext(ctx), *req.Body)
	if err != nil {
		return nil, err
	}
	return api.SuggestLeadTitles202JSONResponse(out), nil
}

// GetLeadTitleSuggestion handles GET /v1/lead-finder/title-suggestions/{id}.
func (h *HTTP) GetLeadTitleSuggestion(ctx context.Context, req api.GetLeadTitleSuggestionRequestObject) (api.GetLeadTitleSuggestionResponseObject, error) {
	out, err := h.svc.TitleSuggestion(ctx, authz.MustFromContext(ctx), req.LeadTitleSuggestionId)
	if err != nil {
		return nil, err
	}
	return api.GetLeadTitleSuggestion200JSONResponse(out), nil
}

// settingsToAPI shows the settings; a saved key only by its last characters.
func settingsToAPI(s SearchSettings) api.LeadSearchSettings {
	out := api.LeadSearchSettings{
		Provider: api.LeadSearchProvider(s.Provider), MonthlyCap: s.MonthlyCap, UsedThisMonth: s.Used,
		KeysSupported: s.KeysSupported, Internet: s.InternetEnabled, Keys: make([]api.LeadSearchKey, len(s.Keys)),
	}
	for i, k := range s.Keys {
		out.Keys[i] = api.LeadSearchKey{Provider: api.LeadSearchProvider(k.Provider), Hint: k.KeyHint, SavedAt: k.UpdatedAt}
	}
	return out
}

func searchToAPI(v SearchView) api.LeadSearch {
	r := v.Search
	warnings := r.Warnings
	if warnings == nil {
		warnings = []string{}
	}
	out := api.LeadSearch{
		Id: r.ID, Query: r.Query, Region: c.OrNull(r.Region), Status: api.LeadSearchStatus(r.Status), Warnings: warnings,
		Error: c.OrNull(r.Error), SearchCalls: int(r.SearchCalls), Found: int(r.Found), CreatedAt: r.CreatedAt,
		FinishedAt: c.OrNull(r.FinishedAt), Provider: providerOrNull(r.Provider),
	}
	if v.Results != nil {
		results := webResultsToAPI(v.Results)
		out.Results = &results
	}
	return out
}

func providerOrNull(p *string) nullable.Nullable[api.LeadSearchProvider] {
	if p == nil || *p == "" {
		return nullable.NewNullNullable[api.LeadSearchProvider]()
	}
	return nullable.NewNullableWithValue(api.LeadSearchProvider(*p))
}
