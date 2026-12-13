package problems

import (
	"context"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

// HTTP implements the problems operations of the contract.
type HTTP struct{ svc *Service }

// ListProblems handles GET /v1/problems.
func (h *HTTP) ListProblems(ctx context.Context, _ api.ListProblemsRequestObject) (api.ListProblemsResponseObject, error) {
	list, err := h.svc.List(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.ListProblems200JSONResponse{Version: list.Version, NewProblems: list.NewProblems, NewPeople: list.NewPeople,
		Items: make([]api.Problem, len(list.Items))}
	for i, p := range list.Items {
		out.Items[i] = api.Problem{Id: p.ID, Kind: api.ProblemKind(p.Kind), Message: p.Message, Route: p.Route, Version: p.Version,
			Times: p.Times, People: p.People, FirstSeen: p.FirstSeen, LastSeen: p.LastSeen, IsNew: p.IsNew}
		if p.Detail != "" {
			out.Items[i].Where = &p.Detail
		}
	}
	return out, nil
}

// ReportProblem handles POST /v1/problems: an error the person hit in the app.
func (h *HTTP) ReportProblem(ctx context.Context, req api.ReportProblemRequestObject) (api.ReportProblemResponseObject, error) {
	b := req.Body
	s := Sighting{Kind: string(b.Kind), Route: b.Route, Version: b.Version}
	if b.Message != nil {
		s.Message = *b.Message
	}
	if b.Where != nil {
		s.Detail = *b.Where
	}
	var c *Companion
	if b.Kind == api.ProblemReportKindCompanion {
		c = &Companion{}
		if b.Companion != nil {
			c = &Companion{Action: b.Companion.Action, Version: b.Companion.Version, Failure: string(b.Companion.Failure)}
		}
	}
	recorded, err := h.svc.Record(ctx, authz.MustFromContext(ctx), s, c)
	if err != nil {
		return nil, err
	}
	return api.ReportProblem202JSONResponse{Recorded: recorded}, nil
}
