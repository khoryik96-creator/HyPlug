package today

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the today operations of the contract.
type HTTP struct{ svc *Service }

// GetToday handles GET /v1/today.
func (h *HTTP) GetToday(ctx context.Context, req api.GetTodayRequestObject) (api.GetTodayResponseObject, error) {
	category := ""
	if req.Params.Category != nil {
		category = string(*req.Params.Category)
	}
	var kinds []string
	if req.Params.Kind != nil {
		for _, k := range *req.Params.Kind {
			kinds = append(kinds, string(k))
		}
	}
	l, err := h.svc.List(ctx, authz.MustFromContext(ctx), category, kinds)
	if err != nil {
		return nil, err
	}
	out := api.GetToday200JSONResponse{
		Items: make([]api.TodayItem, len(l.Items)), Total: l.Total, AsOf: l.AsOf,
		Counts: api.TodayCounts{All: l.Counts.All, Candidates: l.Counts.Candidates, Clients: l.Counts.Clients,
			Approvals: l.Counts.Approvals, Tasks: l.Counts.Tasks},
		DoneToday: l.DoneToday, TotalToday: l.TotalToday, PutOff: l.PutOff,
	}
	for i, it := range l.Items {
		out.Items[i] = itemToAPI(it)
	}
	return out, nil
}

// MarkToday handles POST /v1/today/marks.
func (h *HTTP) MarkToday(ctx context.Context, req api.MarkTodayRequestObject) (api.MarkTodayResponseObject, error) {
	when := ""
	if req.Body.Later != nil {
		when = string(*req.Body.Later)
	}
	m, err := h.svc.Mark(ctx, authz.MustFromContext(ctx), req.Body.Key, string(req.Body.Mark), when)
	if err != nil {
		return nil, err
	}
	return api.MarkToday200JSONResponse{Key: req.Body.Key, Mark: api.TodayMarkMark(m.Mark), Until: m.Until}, nil
}

// UnmarkToday handles DELETE /v1/today/marks.
func (h *HTTP) UnmarkToday(ctx context.Context, req api.UnmarkTodayRequestObject) (api.UnmarkTodayResponseObject, error) {
	if err := h.svc.Unmark(ctx, authz.MustFromContext(ctx), req.Params.Key); err != nil {
		return nil, err
	}
	return api.UnmarkToday204Response{}, nil
}

func itemToAPI(it Item) api.TodayItem {
	out := api.TodayItem{
		Key: it.Key, Kind: api.TodayKind(it.Kind), Category: api.TodayCategory(it.Category), Label: it.Label,
		Title: make([]api.TodayText, len(it.Title)), Why: it.Why, At: it.At,
		Action:  api.TodayAction{Kind: api.TodayActionKind(it.Action.Kind), Label: it.Action.Label, Href: it.Action.Href},
		Choices: make([]api.TodayChoice, len(it.Choices)), Refs: refsToAPI(it.Refs),
	}
	for i, t := range it.Title {
		out.Title[i] = api.TodayText{Text: t.Text, Strong: t.Strong}
	}
	for i, c := range it.Choices {
		out.Choices[i] = api.TodayChoice(c)
	}
	if it.Due != nil {
		out.Due = &openapi_types.Date{Time: *it.Due}
	}
	if d := it.Draft; d != nil {
		out.Draft = &api.TodayDraft{Subject: d.Subject, Body: d.Body, ContactId: some(d.ContactID), ContactName: some(d.ContactName), To: some(d.To)}
	}
	return out
}

func refsToAPI(r Refs) api.TodayRefs {
	out := api.TodayRefs{
		CandidateId: some(r.CandidateID), ApplicationId: some(r.ApplicationID), JobId: some(r.JobID), CompanyId: some(r.CompanyID),
		ContactId: some(r.ContactID), LinkId: some(r.LinkID), TaskId: some(r.TaskID), InterviewId: some(r.InterviewID),
		OfferId: some(r.OfferID), NoteId: some(r.NoteID), LeadId: some(r.LeadID), AutomationId: some(r.AutomationID),
	}
	if r.ApplicationVersion > 0 {
		v := r.ApplicationVersion
		out.ApplicationVersion = &v
	}
	if r.LeadVersion > 0 {
		v := r.LeadVersion
		out.LeadVersion = &v
	}
	return out
}

// some is s, or nil when "".
func some(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
