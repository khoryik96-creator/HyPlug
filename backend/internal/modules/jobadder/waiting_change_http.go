package jobadder

import (
	"context"
	"maps"
	"slices"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// EditJobadderWaiting handles PATCH /v1/jobadder/transfer/waiting/{recordId}.
func (h *HTTP) EditJobadderWaiting(ctx context.Context, req api.EditJobadderWaitingRequestObject) (api.EditJobadderWaitingResponseObject, error) {
	e := WaitingEdit{Version: req.Body.Version, Set: map[string]*string{}}
	if req.Body.Set != nil {
		for _, f := range *req.Body.Set {
			e.Set[string(f.Field)] = apiconv.ValueOrNil(f.Value)
		}
	}
	if req.Body.Reset != nil {
		for _, f := range *req.Body.Reset {
			e.Reset = append(e.Reset, string(f))
		}
	}
	if err := h.svc.EditWaiting(ctx, authz.MustFromContext(ctx), req.RecordId, e); err != nil {
		return nil, err
	}
	got, err := h.GetJobadderWaiting(ctx, api.GetJobadderWaitingRequestObject{RecordId: req.RecordId})
	if err != nil {
		return nil, err
	}
	return api.EditJobadderWaiting200JSONResponse(got.(api.GetJobadderWaiting200JSONResponse)), nil
}

// ListJobadderWaitingChoices handles GET /v1/jobadder/transfer/waiting/choices.
func (h *HTTP) ListJobadderWaitingChoices(ctx context.Context, req api.ListJobadderWaitingChoicesRequestObject) (api.ListJobadderWaitingChoicesResponseObject, error) {
	company, q := "", ""
	if req.Params.Company != nil {
		company = *req.Params.Company
	}
	if req.Params.Q != nil {
		q = *req.Params.Q
	}
	found, err := h.svc.WaitingChoices(ctx, authz.MustFromContext(ctx), string(req.Params.Kind), company, q)
	if err != nil {
		return nil, err
	}
	out := api.ListJobadderWaitingChoices200JSONResponse{Items: make([]api.JobadderWaitingChoice, len(found))}
	for i, c := range found {
		out.Items[i] = api.JobadderWaitingChoice{Id: c.ID, Name: c.Name, Detail: orNull(c.Detail), Where: "waiting"}
		if c.InHyPlug {
			out.Items[i].Where = "hyplug"
		}
	}
	return out, nil
}

// CheckJobadderLeaveOut handles POST /v1/jobadder/transfer/waiting/leave-out/check.
func (h *HTTP) CheckJobadderLeaveOut(ctx context.Context, req api.CheckJobadderLeaveOutRequestObject) (api.CheckJobadderLeaveOutResponseObject, error) {
	w, err := h.svc.CheckLeaveOut(ctx, authz.MustFromContext(ctx), chosenFromAPI(*req.Body))
	if err != nil {
		return nil, err
	}
	return api.CheckJobadderLeaveOut200JSONResponse{Count: w.Count, Contacts: w.Contacts, Jobs: w.Jobs, Placements: w.Placements,
		Invoices: w.Invoices, JobsWithoutContact: w.JobsWithoutContact}, nil
}

// CheckJobadderMakeLive handles POST /v1/jobadder/transfer/waiting/make-live/check.
func (h *HTTP) CheckJobadderMakeLive(ctx context.Context, req api.CheckJobadderMakeLiveRequestObject) (api.CheckJobadderMakeLiveResponseObject, error) {
	n, err := h.svc.CheckMakeLive(ctx, authz.MustFromContext(ctx), chosenFromAPI(*req.Body))
	if err != nil {
		return nil, err
	}
	out := api.CheckJobadderMakeLive200JSONResponse{Count: n.Count, Goes: waitingCounts(n.Goes), WithAll: waitingCounts(n.WithAll)}
	out.StaysWhy = make([]struct {
		Count int                      `json:"count"`
		Why   api.JobadderWaitingStays `json:"why"`
	}, 0, len(n.Stays))
	for _, why := range slices.Sorted(maps.Keys(n.Stays)) {
		out.Stays += n.Stays[why]
		out.StaysWhy = append(out.StaysWhy, struct {
			Count int                      `json:"count"`
			Why   api.JobadderWaitingStays `json:"why"`
		}{n.Stays[why], api.JobadderWaitingStays(why)})
	}
	return out, nil
}

// GetJobadderWaitingStaying handles GET /v1/jobadder/transfer/waiting/staying.
func (h *HTTP) GetJobadderWaitingStaying(ctx context.Context, _ api.GetJobadderWaitingStayingRequestObject) (api.GetJobadderWaitingStayingResponseObject, error) {
	n, err := h.svc.StayingWithLeftOut(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetJobadderWaitingStaying200JSONResponse{Contacts: n.Contacts, Jobs: n.Jobs, Placements: n.Placements, Buckets: waitingBuckets(n.Buckets)}, nil
}

// LeaveOutJobadderWaiting handles POST /v1/jobadder/transfer/waiting/leave-out.
func (h *HTTP) LeaveOutJobadderWaiting(ctx context.Context, req api.LeaveOutJobadderWaitingRequestObject) (api.LeaveOutJobadderWaitingResponseObject, error) {
	n, change, err := h.svc.LeaveOut(ctx, authz.MustFromContext(ctx), chosenFromAPI(*req.Body))
	if err != nil {
		return nil, err
	}
	return api.LeaveOutJobadderWaiting200JSONResponse{Count: n, Change: orNull(&change)}, nil
}

// PutBackJobadderWaiting handles POST /v1/jobadder/transfer/waiting/put-back.
func (h *HTTP) PutBackJobadderWaiting(ctx context.Context, req api.PutBackJobadderWaitingRequestObject) (api.PutBackJobadderWaitingResponseObject, error) {
	b := api.JobadderWaitingChosen{Ids: req.Body.Ids, Match: req.Body.Match}
	if req.Body.Entity != nil {
		b.Entity = *req.Body.Entity
	}
	c := chosenFromAPI(b)
	if req.Body.Change != nil {
		c.Change = *req.Body.Change
	}
	n, err := h.svc.PutBack(ctx, authz.MustFromContext(ctx), c)
	if err != nil {
		return nil, err
	}
	return api.PutBackJobadderWaiting200JSONResponse{Count: n, Change: orNull[string](nil)}, nil
}

func chosenFromAPI(b api.JobadderWaitingChosen) WaitingChosen {
	c := WaitingChosen{Entity: string(b.Entity)}
	if b.Ids != nil {
		c.IDs = *b.Ids
	}
	if b.Match != nil {
		c.Match = &WaitingMatch{Matched: b.Match.Matched}
		if b.Match.Bucket != nil {
			c.Match.Bucket = string(*b.Match.Bucket)
		}
		if b.Match.Q != nil {
			c.Match.Q = *b.Match.Q
		}
		c.Match.Companies = companiesFilter(b.Match.Category, b.Match.Linkedin)
	}
	return c
}

func companiesFilter(category *api.JobadderWaitingCategory, linkedin *api.JobadderWaitingLinkedin) CompaniesFilter {
	f := CompaniesFilter{NoLinkedin: linkedin != nil}
	if category != nil {
		f.Category = *category
	}
	return f
}
