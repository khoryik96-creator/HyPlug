package companion

import (
	"context"
	"encoding/json"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the companion operations of the contract.
type HTTP struct{ svc *Service }

// GetCompanionPageLocations handles GET /v1/companion/page-locations.
func (h *HTTP) GetCompanionPageLocations(ctx context.Context, _ api.GetCompanionPageLocationsRequestObject) (api.GetCompanionPageLocationsResponseObject, error) {
	file, off, err := h.svc.PageLocations(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.GetCompanionPageLocations200JSONResponse{Version: file.Version, Find: file.Find, Off: make([]api.CompanionAction, len(off))}
	for i, a := range off {
		out.Off[i] = api.CompanionAction(a)
	}
	return out, nil
}

// ListCompanionActions handles GET /v1/companion/actions.
func (h *HTTP) ListCompanionActions(ctx context.Context, _ api.ListCompanionActionsRequestObject) (api.ListCompanionActionsResponseObject, error) {
	o, err := h.svc.Overview(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.ListCompanionActions200JSONResponse(toActions(o)), nil
}

// SetCompanionAction handles PUT /v1/companion/actions/{action}.
func (h *HTTP) SetCompanionAction(ctx context.Context, req api.SetCompanionActionRequestObject) (api.SetCompanionActionResponseObject, error) {
	if !IsAction(string(req.Action)) {
		return nil, apperr.Validation(apperr.FieldErrors{{Field: "action", Message: "is not a companion action"}})
	}
	o, err := h.svc.SetAction(ctx, authz.MustFromContext(ctx), string(req.Action), req.Body.Off)
	if err != nil {
		return nil, err
	}
	return api.SetCompanionAction200JSONResponse(toActions(o)), nil
}

// ReportCompanionReads handles POST /v1/companion/reads.
func (h *HTTP) ReportCompanionReads(ctx context.Context, req api.ReportCompanionReadsRequestObject) (api.ReportCompanionReadsResponseObject, error) {
	b := req.Body
	r := Report{CompanionVersion: b.CompanionVersion, Reads: make([]ReadCount, len(b.Reads))}
	for i, c := range b.Reads {
		r.Reads[i] = ReadCount{Read: c.Read, Worked: c.Worked, Failed: c.Failed}
	}
	if b.Outline != nil {
		r.OutlineRead = b.Outline.Read
		r.Outline = make([]OutlineNode, len(b.Outline.Nodes))
		for i, n := range b.Outline.Nodes {
			r.Outline[i] = OutlineNode{Tag: n.Tag, Depth: n.Depth}
			if n.Id != nil {
				r.Outline[i].ID = *n.Id
			}
			if n.Classes != nil {
				r.Outline[i].Classes = *n.Classes
			}
		}
	}
	if b.Sample != nil {
		r.Sample = &Sample{Read: b.Sample.Read, Keys: b.Sample.Keys, Nodes: fromAPINodes(b.Sample.Nodes), Cut: b.Sample.Cut != nil && *b.Sample.Cut}
	}
	if err := h.svc.ReportReads(ctx, authz.MustFromContext(ctx), r); err != nil {
		return nil, err
	}
	return api.ReportCompanionReads204Response{}, nil
}

func toActions(o Overview) api.CompanionActions {
	out := api.CompanionActions{PageLocationsVersion: o.Version, Actions: make([]api.CompanionActionState, len(o.Actions)),
		Reads: make([]api.CompanionReadCount, len(o.Reads))}
	for i, a := range o.Actions {
		out.Actions[i] = api.CompanionActionState{Action: api.CompanionAction(a.Action), Off: a.OffAt != nil}
		if a.OffAt != nil {
			out.Actions[i].OffAt = nullable.NewNullableWithValue(*a.OffAt)
		}
	}
	for i, r := range o.Reads {
		c := api.CompanionReadCount{Read: r.Read, CompanionVersion: r.CompanionVersion, Worked: r.Worked, Failed: r.Failed}
		if r.LastFailedAt != nil {
			c.LastFailedAt = nullable.NewNullableWithValue(*r.LastFailedAt)
		}
		var nodes []api.CompanionOutlineNode
		if len(r.Outline) > 0 && json.Unmarshal(r.Outline, &nodes) == nil {
			c.Outline = nullable.NewNullableWithValue(nodes)
		}
		if r.SampleAt != nil {
			c.SampleAt = nullable.NewNullableWithValue(*r.SampleAt)
		}
		out.Reads[i] = c
	}
	out.Fixes = make([]api.CompanionFix, len(o.Fixes))
	for i, f := range o.Fixes {
		out.Fixes[i] = toFix(f)
	}
	return out
}

// GetCompanionPageSample handles GET /v1/companion/samples/{read}.
func (h *HTTP) GetCompanionPageSample(ctx context.Context, req api.GetCompanionPageSampleRequestObject) (api.GetCompanionPageSampleResponseObject, error) {
	got, err := h.svc.GetSample(ctx, authz.MustFromContext(ctx), req.Read, req.Params.CompanionVersion)
	if err != nil {
		return nil, err
	}
	keys := got.Keys
	if keys == nil {
		keys = []string{}
	}
	return api.GetCompanionPageSample200JSONResponse{Read: got.Read, CompanionVersion: got.CompanionVersion, Keys: keys,
		Nodes: toAPINodes(got.Nodes), Cut: got.Cut, KeptAt: got.KeptAt}, nil
}

// SuggestCompanionFix handles POST /v1/companion/fixes.
func (h *HTTP) SuggestCompanionFix(ctx context.Context, req api.SuggestCompanionFixRequestObject) (api.SuggestCompanionFixResponseObject, error) {
	f, err := h.svc.SuggestFix(ctx, authz.MustFromContext(ctx), req.Body.Read, req.Body.CompanionVersion)
	if err != nil {
		return nil, err
	}
	return api.SuggestCompanionFix200JSONResponse(toFix(f)), nil
}

// DecideCompanionFix handles POST /v1/companion/fixes/{fixId}/decision.
func (h *HTTP) DecideCompanionFix(ctx context.Context, req api.DecideCompanionFixRequestObject) (api.DecideCompanionFixResponseObject, error) {
	f, err := h.svc.DecideFix(ctx, authz.MustFromContext(ctx), req.FixId, string(req.Body.Decision))
	if err != nil {
		return nil, err
	}
	return api.DecideCompanionFix200JSONResponse(toFix(f)), nil
}

func toFix(f Fix) api.CompanionFix {
	out := api.CompanionFix{Id: f.ID, Read: f.Read, CompanionVersion: f.CompanionVersion, Status: api.CompanionFixStatus(f.Status),
		AskedAt: f.AskedAt, Changes: make([]api.CompanionFixChange, len(f.Changes))}
	if f.Reason != nil {
		out.Reason = nullable.NewNullableWithValue(*f.Reason)
	}
	if f.DecidedAt != nil {
		out.DecidedAt = nullable.NewNullableWithValue(*f.DecidedAt)
	}
	for i, c := range f.Changes {
		out.Changes[i] = api.CompanionFixChange{Key: c.Key, Before: c.Before, After: c.After, FoundBefore: c.FoundBefore, FoundAfter: c.FoundAfter}
	}
	return out
}

func fromAPINodes(in []api.CompanionSampleNode) []SampleNode {
	out := make([]SampleNode, len(in))
	for i, n := range in {
		out[i] = SampleNode{Tag: n.Tag, Depth: n.Depth}
		if n.Attrs != nil {
			out[i].Attrs = *n.Attrs
		}
		if n.Text != nil {
			out[i].Text = *n.Text
		}
	}
	return out
}

func toAPINodes(in []SampleNode) []api.CompanionSampleNode {
	out := make([]api.CompanionSampleNode, len(in))
	for i, n := range in {
		out[i] = api.CompanionSampleNode{Tag: n.Tag, Depth: n.Depth}
		if len(n.Attrs) > 0 {
			attrs := n.Attrs
			out[i].Attrs = &attrs
		}
		if n.Text != "" {
			text := n.Text
			out[i].Text = &text
		}
	}
	return out
}
