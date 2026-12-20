package reports

// HTTP handlers for activity against targets, and the targets and weights:
// contract types <-> service calls.

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

func goalToAPI(g Goal) api.ActivityGoal {
	out := api.ActivityGoal{Calls: c.OrNull(g.Calls), ClientCalls: c.OrNull(g.ClientCalls), ClientMeetings: c.OrNull(g.ClientMeetings),
		InternalInterviews: c.OrNull(g.InternalInterviews),
		CvsSent:            c.OrNull(g.CVsSent), Interviews: c.OrNull(g.Interviews), Placements: c.OrNull(g.Placements)}
	if len(g.Categories) > 0 {
		out.Categories = &g.Categories
	}
	return out
}

func goalFromAPI(g api.ActivityGoal) Goal {
	out := Goal{Calls: c.ValueOrNil(g.Calls), ClientCalls: c.ValueOrNil(g.ClientCalls), ClientMeetings: c.ValueOrNil(g.ClientMeetings),
		InternalInterviews: c.ValueOrNil(g.InternalInterviews),
		CVsSent:            c.ValueOrNil(g.CvsSent), Interviews: c.ValueOrNil(g.Interviews), Placements: c.ValueOrNil(g.Placements)}
	if g.Categories != nil && len(*g.Categories) > 0 {
		out.Categories = *g.Categories
	}
	return out
}

func countsToAPI(n Counts) api.ActivityCounts {
	categories := n.Categories
	if categories == nil {
		categories = map[string]int{}
	}
	return api.ActivityCounts{Calls: n.Calls, ClientCalls: n.ClientCalls, ClientMeetings: n.ClientMeetings, InternalInterviews: n.InternalInterviews,
		CvsSent: n.CVsSent, Interviews: n.Interviews, Placements: n.Placements, Categories: categories}
}

// reportPeriod is a report's period as the contract has it: any other than a
// week or month (a range, an export's) is custom.
func reportPeriod(period string) api.ActivityReportPeriod {
	if period == Week || period == Month {
		return api.ActivityReportPeriod(period)
	}
	return api.ActivityReportPeriodCustom
}

// ActivityToAPI is an activity report as the contract has it.
func ActivityToAPI(r ActivityReport) api.ActivityReport {
	out := api.ActivityReport{Period: reportPeriod(r.Period), From: openapi_types.Date{Time: r.From}, To: openapi_types.Date{Time: r.To},
		Team: r.Team, Rows: make([]api.ActivityRow, len(r.Rows)), Shared: make([]api.SharedActivity, len(r.Shared))}
	for i, sh := range r.Shared {
		out.Shared[i] = api.SharedActivity{Activity: api.SharedActivityActivity(sh.Activity), UserIds: sh.UserIDs}
	}
	for i, row := range r.Rows {
		a := api.ActivityRow{UserId: row.UserID, UserName: row.Name, Done: countsToAPI(row.Done)}
		if row.Target != nil {
			a.Target.Set(goalToAPI(*row.Target))
		} else {
			a.Target.SetNull()
		}
		out.Rows[i] = a
	}
	return out
}

// GetActivity handles GET /v1/reports/activity.
func (h *HTTP) GetActivity(ctx context.Context, req api.GetActivityRequestObject) (api.GetActivityResponseObject, error) {
	period := Week
	if req.Params.Period != nil {
		period = string(*req.Params.Period)
	}
	r, err := h.svc.Activity(ctx, authz.MustFromContext(ctx), period, day(req.Params.Day), day(req.Params.From), day(req.Params.To))
	if err != nil {
		return nil, err
	}
	return api.GetActivity200JSONResponse(ActivityToAPI(r)), nil
}

func settingsToAPI(s Settings) api.ReportSettings {
	out := api.ReportSettings{Targets: make([]api.ActivityTarget, len(s.Targets)), StageWeights: make([]api.StageWeight, len(s.Weights))}
	for i, t := range s.Targets {
		out.Targets[i] = api.ActivityTarget{UserId: c.OrNull(t.UserID), Period: api.ActivityPeriod(t.Period), Goal: goalToAPI(t.Goal)}
	}
	for i, w := range s.Weights {
		out.StageWeights[i] = api.StageWeight{Stage: api.ForecastStage(w.Stage), Percent: w.Percent, MonthsAhead: w.MonthsAhead}
	}
	return out
}

// GetReportSettings handles GET /v1/reports/settings.
func (h *HTTP) GetReportSettings(ctx context.Context, _ api.GetReportSettingsRequestObject) (api.GetReportSettingsResponseObject, error) {
	s, err := h.svc.Settings(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	return api.GetReportSettings200JSONResponse(settingsToAPI(s)), nil
}

// PutReportSettings handles PUT /v1/reports/settings.
func (h *HTTP) PutReportSettings(ctx context.Context, req api.PutReportSettingsRequestObject) (api.PutReportSettingsResponseObject, error) {
	in := Settings{Targets: make([]Target, len(req.Body.Targets)), Weights: make([]StageWeight, len(req.Body.StageWeights))}
	for i, t := range req.Body.Targets {
		in.Targets[i] = Target{UserID: c.ValueOrNil(t.UserId), Period: string(t.Period), Goal: goalFromAPI(t.Goal)}
	}
	for i, w := range req.Body.StageWeights {
		in.Weights[i] = StageWeight{Stage: string(w.Stage), Percent: w.Percent, MonthsAhead: w.MonthsAhead}
	}
	s, err := h.svc.SaveSettings(ctx, authz.MustFromContext(ctx), in)
	if err != nil {
		return nil, err
	}
	return api.PutReportSettings200JSONResponse(settingsToAPI(s)), nil
}
