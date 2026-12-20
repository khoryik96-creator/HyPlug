package reports

// HTTP handlers for the revenue forecast, its board of candidates and the
// forecasts typed over them: contract types <-> service calls.

import (
	"context"
	"math/big"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	c "github.com/khoryik96-creator/hiringplug/backend/internal/platform/apiconv"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

func totalsToAPI(ts []Total) []api.ForecastTotal {
	out := make([]api.ForecastTotal, len(ts))
	for i, t := range ts {
		out[i] = api.ForecastTotal{Currency: t.Currency, Expected: Money(t.Expected), Full: Money(t.Full)}
	}
	return out
}

// moneyOrNull is an amount, or null when there is none.
func moneyOrNull(r *big.Rat) nullable.Nullable[string] {
	if r == nil {
		return nullable.NewNullNullable[string]()
	}
	return nullable.NewNullableWithValue(Money(r))
}

func nameOf(names map[string]string, id *string) *string {
	if id == nil {
		return nil
	}
	if n, ok := names[*id]; ok {
		return &n
	}
	return nil
}

func (f Forecast) name(id *string) *string { return nameOf(f.RecruiterNames, id) }

// GetForecast handles GET /v1/reports/forecast.
func (h *HTTP) GetForecast(ctx context.Context, _ api.GetForecastRequestObject) (api.GetForecastResponseObject, error) {
	f, err := h.svc.Forecast(ctx, authz.MustFromContext(ctx))
	if err != nil {
		return nil, err
	}
	out := api.Forecast{Months: make([]api.ForecastMonth, len(f.Months)), Recruiters: make([]api.ForecastRecruiter, len(f.Recruiters)),
		Lines: make([]api.ForecastLine, len(f.Lines)), Gaps: make([]api.ForecastGap, len(f.Gaps)), StageWeights: settingsToAPI(Settings{Weights: f.Weights}).StageWeights}
	for i, m := range f.Months {
		out.Months[i] = api.ForecastMonth{Month: m.Key, Totals: totalsToAPI(m.Totals)}
	}
	for i, r := range f.Recruiters {
		var id *string
		if r.Key != "" {
			id = &r.Key
		}
		out.Recruiters[i] = api.ForecastRecruiter{RecruiterId: c.OrNull(id), RecruiterName: c.OrNull(f.name(id)), Totals: totalsToAPI(r.Totals)}
	}
	for i, l := range f.Lines {
		from := nullable.NewNullNullable[api.ForecastLineFeeFrom]()
		switch {
		case l.FromPlacement:
			from.Set(api.ForecastLineFeeFromPlacement)
		case l.Fee != nil:
			from.Set(api.ForecastLineFeeFromTerms)
		}
		out.Lines[i] = api.ForecastLine{ApplicationId: l.ApplicationID, CandidateName: l.CandidateName, JobTitle: l.JobTitle, CompanyName: l.CompanyName,
			Stage: api.ForecastStage(l.Stage), RecruiterId: c.OrNull(l.RecruiterID), RecruiterName: c.OrNull(f.name(l.RecruiterID)), Month: l.Month,
			Currency: l.Currency, Fee: moneyOrNull(l.Fee), Percent: l.Percent, Worked: moneyOrNull(l.Worked), Expected: Money(l.Expected),
			Typed: l.Typed, FeeFrom: from}
	}
	for i, g := range f.Gaps {
		out.Gaps[i] = api.ForecastGap{ApplicationId: g.ApplicationID, CandidateName: g.CandidateName, JobTitle: g.JobTitle,
			Stage: api.ForecastStage(g.Stage), Reason: api.ForecastGapReason(g.Gap)}
	}
	return api.GetForecast200JSONResponse(out), nil
}

// forecastStageLabel names each forecast stage, as the screens do.
var forecastStageLabel = map[string]string{"submitted": "Submitted", "interview": "Interview", "offer": "Offer", "placed": "Placed"}

func (b Board) rowToAPI(l Line) api.ForecastBoardRow {
	label := forecastStageLabel[l.Stage]
	if n, ok := b.CategoryLabels[l.Category]; ok && n != "" {
		label = n
	}
	row := api.ForecastBoardRow{ApplicationId: l.ApplicationID, Version: l.Version, CandidateId: l.CandidateID, CandidateName: l.CandidateName, JobId: l.JobID,
		JobTitle: l.JobTitle, CompanyName: l.CompanyName, Stage: api.ForecastStage(l.Stage), StageLabel: label, Percent: l.Percent,
		Currency: nullable.NewNullNullable[string](), Value: moneyOrNull(l.Fee), ValueFrom: nullable.NewNullNullable[api.ForecastBoardRowValueFrom](),
		Worked: moneyOrNull(l.Worked), Forecast: moneyOrNull(l.Expected), Typed: l.Typed, Gap: nullable.NewNullNullable[api.ForecastGapReason]()}
	if l.Currency != "" {
		row.Currency.Set(l.Currency)
	}
	switch {
	case l.FromPlacement:
		row.ValueFrom.Set(api.ForecastBoardRowValueFromPlacement)
	case l.Fee != nil:
		row.ValueFrom.Set(api.ForecastBoardRowValueFromTerms)
	}
	if l.Gap != "" {
		row.Gap.Set(api.ForecastGapReason(l.Gap))
	}
	return row
}

// GetForecastBoard handles GET /v1/reports/forecast/candidates.
func (h *HTTP) GetForecastBoard(ctx context.Context, req api.GetForecastBoardRequestObject) (api.GetForecastBoardResponseObject, error) {
	b, err := h.svc.Board(ctx, authz.MustFromContext(ctx), req.Params.Month)
	if err != nil {
		return nil, err
	}
	out := api.ForecastBoard{Month: b.Month, Months: b.Months, MoneyShown: b.MoneyShown, MayType: b.MayType,
		Recruiters: make([]api.ForecastBoardRecruiter, len(b.Groups))}
	for i, g := range b.Groups {
		var id *string
		if g.Key != "" {
			id = &g.Key
		}
		r := api.ForecastBoardRecruiter{RecruiterId: c.OrNull(id), RecruiterName: c.OrNull(nameOf(b.RecruiterNames, id)),
			Totals: totalsToAPI(g.Totals), Rows: make([]api.ForecastBoardRow, len(g.Rows))}
		for j, l := range g.Rows {
			r.Rows[j] = b.rowToAPI(l)
		}
		out.Recruiters[i] = r
	}
	return api.GetForecastBoard200JSONResponse(out), nil
}

// PutForecastTyped handles PUT /v1/reports/forecast/candidates/{applicationId}.
func (h *HTTP) PutForecastTyped(ctx context.Context, req api.PutForecastTypedRequestObject) (api.PutForecastTypedResponseObject, error) {
	if err := h.svc.TypeForecast(ctx, authz.MustFromContext(ctx), req.ApplicationId, req.Body.Version, req.Body.Amount, req.Body.Currency); err != nil {
		return nil, err
	}
	return api.PutForecastTyped204Response{}, nil
}

// DeleteForecastTyped handles DELETE /v1/reports/forecast/candidates/{applicationId}.
func (h *HTTP) DeleteForecastTyped(ctx context.Context, req api.DeleteForecastTypedRequestObject) (api.DeleteForecastTypedResponseObject, error) {
	if err := h.svc.ResetForecast(ctx, authz.MustFromContext(ctx), req.ApplicationId); err != nil {
		return nil, err
	}
	return api.DeleteForecastTyped204Response{}, nil
}
