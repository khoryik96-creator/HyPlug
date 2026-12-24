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
	file, heal, off, err := h.svc.PageLocations(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out, err := toPageLocations(file, heal, off)
	return api.GetCompanionPageLocations200JSONResponse(out), err
}

// toPageLocations is the answer a companion is given: what every one reads,
// and what one from 1.26.0 heals with.
func toPageLocations(file PageLocations, heal Heal, off []string) (api.CompanionPageLocations, error) {
	served, err := toHeal(heal)
	if err != nil {
		return api.CompanionPageLocations{}, err
	}
	out := api.CompanionPageLocations{Version: file.Version, Find: file.Find, Off: make([]api.CompanionAction, len(off)), Heal: served}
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
	out, err := toActions(o)
	return api.ListCompanionActions200JSONResponse(out), err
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
	out, err := toActions(o)
	return api.SetCompanionAction200JSONResponse(out), err
}

// ReportCompanionReads handles POST /v1/companion/reads.
func (h *HTTP) ReportCompanionReads(ctx context.Context, req api.ReportCompanionReadsRequestObject) (api.ReportCompanionReadsResponseObject, error) {
	b := req.Body
	r := Report{CompanionVersion: b.CompanionVersion, Reads: make([]ReadCount, len(b.Reads))}
	for i, c := range b.Reads {
		r.Reads[i] = ReadCount{Read: c.Read, Worked: c.Worked, Failed: c.Failed, Rescued: orZero(c.Rescued), Doubted: orZero(c.Doubted)}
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
		r.Samples = append(r.Samples, Sample{Read: b.Sample.Read, Keys: b.Sample.Keys, Nodes: fromAPINodes(b.Sample.Nodes), Cut: orZero(b.Sample.Cut),
			Kind: SampleFailed})
	}
	if b.Samples != nil {
		for _, s := range *b.Samples {
			r.Samples = append(r.Samples, Sample{Read: s.Read, Keys: s.Keys, Nodes: fromAPINodes(s.Nodes), Cut: orZero(s.Cut), Kind: string(s.Kind),
				Found: orZero(s.Found)})
		}
	}
	if b.Fixes != nil {
		r.Fixes = fromAPIFixReports(*b.Fixes)
	}
	if err := h.svc.ReportReads(ctx, authz.MustFromContext(ctx), r); err != nil {
		return nil, err
	}
	return api.ReportCompanionReads204Response{}, nil
}

// GetCompanionSelfHeal handles GET /v1/companion/self-heal.
func (h *HTTP) GetCompanionSelfHeal(ctx context.Context, _ api.GetCompanionSelfHealRequestObject) (api.GetCompanionSelfHealResponseObject, error) {
	got, err := h.svc.HealSetting(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetCompanionSelfHeal200JSONResponse(toHealSetting(got)), nil
}

// PutCompanionSelfHeal handles PUT /v1/companion/self-heal.
func (h *HTTP) PutCompanionSelfHeal(ctx context.Context, req api.PutCompanionSelfHealRequestObject) (api.PutCompanionSelfHealResponseObject, error) {
	got, err := h.svc.SetHealSetting(ctx, authz.MustFromContext(ctx), string(req.Body.Mode), req.Body.Version)
	if err != nil {
		return nil, err
	}
	return api.PutCompanionSelfHeal200JSONResponse(toHealSetting(got)), nil
}

func toHealSetting(s HealSetting) api.CompanionSelfHeal {
	return api.CompanionSelfHeal{Mode: api.CompanionSelfHealMode(s.Mode), Version: s.Version, AiReady: s.AIReady, TrialCapable: s.TrialCapable}
}

func toActions(o Overview) (api.CompanionActions, error) {
	out := api.CompanionActions{PageLocationsVersion: o.Version, Actions: make([]api.CompanionActionState, len(o.Actions)),
		Reads: make([]api.CompanionReadCount, len(o.Reads))}
	for i, a := range o.Actions {
		out.Actions[i] = api.CompanionActionState{Action: api.CompanionAction(a.Action), Off: a.OffAt != nil}
		if a.OffAt != nil {
			out.Actions[i].OffAt = nullable.NewNullableWithValue(*a.OffAt)
		}
	}
	for i, r := range o.Reads {
		c := api.CompanionReadCount{Read: r.Read, CompanionVersion: r.CompanionVersion, Worked: r.Worked, Failed: r.Failed,
			Rescued: r.Rescued, Doubted: r.Doubted, RecentWorked: r.RecentWorked, RecentFailed: r.RecentFailed}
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
	var err error
	for i, f := range o.Fixes {
		if out.Fixes[i], err = toFix(f); err != nil {
			return out, err
		}
	}
	return out, nil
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
	out, err := toFix(f)
	return api.SuggestCompanionFix200JSONResponse(out), err
}

// DecideCompanionFix handles POST /v1/companion/fixes/{fixId}/decision.
func (h *HTTP) DecideCompanionFix(ctx context.Context, req api.DecideCompanionFixRequestObject) (api.DecideCompanionFixResponseObject, error) {
	f, err := h.svc.DecideFix(ctx, authz.MustFromContext(ctx), req.FixId, string(req.Body.Decision))
	if err != nil {
		return nil, err
	}
	out, err := toFix(f)
	return api.DecideCompanionFix200JSONResponse(out), err
}
