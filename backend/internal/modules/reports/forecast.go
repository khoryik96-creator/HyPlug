package reports

// The revenue forecast: fees expected from the open pipeline and from
// placements not yet invoiced, weighted by stage, or the forecast typed over
// a candidate's. Fees are read as the user, so the database leaves out what
// they may not see; the forecast is refused without placements.fees:read.
// Not audited and never logged: it is a calculation over records, and its
// amounts are fees.

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// At most this many lines and gaps are listed (all are added up).
const (
	maxLines = 2000
	maxGaps  = 500
)

// Forecast is the revenue forecast.
type Forecast struct {
	Months, Recruiters []Group
	RecruiterNames     map[string]string
	Lines              []Line // counted
	Gaps               []Line // no fee could be worked out and none was typed
	Weights            []StageWeight
}

// MayForecast reports whether p may see the forecast.
func MayForecast(p authz.Principal) bool {
	return p.Can(api.PermissionReportsForecastRead) && p.Can(api.PermissionPlacementsFeesRead)
}

// Forecast works out the revenue forecast as of today.
func (s *Service) Forecast(ctx context.Context, p authz.Principal) (Forecast, error) {
	if !MayForecast(p) {
		return Forecast{}, apperr.New(api.ErrorCodeFORBIDDEN, "The revenue forecast needs permission to see fees.")
	}
	var out Forecast
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		all, weights, err := s.forecastLines(ctx, tx, s.today())
		if err != nil {
			return err
		}
		out, err = s.summarize(ctx, tx, all, weights)
		return err
	})
	return out, err
}

func (s *Service) forecastIn(ctx context.Context, tx pgx.Tx, today time.Time) (Forecast, error) {
	all, weights, err := s.forecastLines(ctx, tx, today)
	if err != nil {
		return Forecast{}, err
	}
	return s.summarize(ctx, tx, all, weights)
}

// summarize adds the lines up per month and per recruiter, and lists those
// not counted apart.
func (s *Service) summarize(ctx context.Context, tx pgx.Tx, all []Line, weights []StageWeight) (Forecast, error) {
	out := Forecast{Weights: weights}
	var ids []string
	for _, l := range all {
		if l.Expected == nil {
			if len(out.Gaps) < maxGaps {
				out.Gaps = append(out.Gaps, l)
			}
			continue
		}
		out.Lines = append(out.Lines, l)
		if l.RecruiterID != nil {
			ids = append(ids, *l.RecruiterID)
		}
	}
	out.Months, out.Recruiters = ByMonth(out.Lines), ByRecruiter(out.Lines)
	SortLines(out.Lines)
	if len(out.Lines) > maxLines {
		out.Lines = out.Lines[:maxLines]
	}
	var err error
	out.RecruiterNames, err = s.deps.Users.UserNames(ctx, tx, ids)
	return out, err
}

// forecastLines are the applications in the forecast as of today, each with
// its fee (the placement's, else the client's terms on the job's budget) and
// its forecast (the one typed over it, else the fee at the stage's weight).
// Read as the user: fees, budgets and typed forecasts they may not see are
// left out by the database, so theirs have no fee.
func (s *Service) forecastLines(ctx context.Context, tx pgx.Tx, today time.Time) ([]Line, []StageWeight, error) {
	src := s.deps.Forecast
	weights, err := listWeights(ctx, tx)
	if err != nil {
		return nil, nil, err
	}
	weight := map[string]StageWeight{}
	for _, w := range weights {
		weight[w.Stage] = w
	}
	apps, err := src.AtStages(ctx, tx, ForecastStages)
	if err != nil {
		return nil, nil, err
	}
	uninvoiced, err := src.ToInvoice(ctx, tx)
	if err != nil {
		return nil, nil, err
	}
	placement := map[string]Uninvoiced{}
	for _, u := range uninvoiced {
		placement[u.ApplicationID] = u
	}
	// A placed application counts by its placement while that is not yet
	// invoiced; one invoiced (or fallen through) counts no more; one without
	// a placement counts as placed this month.
	var placedIDs, jobIDs []string
	for _, a := range apps {
		jobIDs = append(jobIDs, a.JobID)
		if _, ok := placement[a.ID]; a.Stage == "placed" && !ok {
			placedIDs = append(placedIDs, a.ID)
		}
	}
	withPlacement, err := src.WithPlacement(ctx, tx, placedIDs)
	if err != nil {
		return nil, nil, err
	}
	jobs, err := src.Jobs(ctx, tx, jobIDs)
	if err != nil {
		return nil, nil, err
	}
	typed, err := listTyped(ctx, tx)
	if err != nil {
		return nil, nil, err
	}
	terms := map[string]Terms{}
	var out []Line
	for _, a := range apps {
		u, placed := placement[a.ID]
		if a.Stage == "placed" && !placed && withPlacement[a.ID] {
			continue
		}
		job := jobs[a.JobID]
		w := weight[a.Stage]
		line := Line{ApplicationID: a.ID, CandidateID: a.CandidateID, JobID: a.JobID, CandidateName: a.CandidateName, JobTitle: a.JobTitle,
			CompanyName: a.CompanyName, Stage: a.Stage, Category: a.Category, Version: a.Version, RecruiterID: job.OwnerID, Percent: w.Percent}
		var start *time.Time
		if placed {
			start = &u.StartDate
			if u.RecruiterID != nil {
				line.RecruiterID = u.RecruiterID
			}
		}
		line.Month = ForecastMonth(today, start, w.MonthsAhead)
		if placed && u.FeeAmount != nil && u.FeeCurrency != nil {
			line.Fee, line.Currency, line.FromPlacement, line.PlacedAt = rat(u.FeeAmount), *u.FeeCurrency, true, u.RecordedAt
		}
		if line.Fee == nil {
			t, ok := terms[job.CompanyID]
			if !ok && job.CompanyID != "" {
				if t, err = src.Terms(ctx, tx, job.CompanyID); err != nil {
					return nil, nil, err
				}
				terms[job.CompanyID] = t
			}
			line.Fee, line.Currency, line.Gap = ExpectedFee(job.Budget, t)
		}
		if line.Fee != nil {
			line.Worked = Weighted(line.Fee, line.Percent)
			line.Expected = line.Worked
		}
		if t, ok := typed[a.ID]; ok {
			ApplyTyped(&line, t)
		}
		out = append(out, line)
	}
	return out, weights, nil
}

// listTyped are the forecasts typed over the worked-out ones, by application
// (none for someone who may not see fees: the database leaves them out).
func listTyped(ctx context.Context, tx pgx.Tx) (map[string]Typed, error) {
	rows, err := store.New(tx).ListTypedForecasts(ctx)
	if err != nil {
		return nil, err
	}
	out := make(map[string]Typed, len(rows))
	for _, r := range rows {
		amount := r.Amount
		out[r.ApplicationID] = Typed{ApplicationID: r.ApplicationID, Stage: r.Stage, Version: int(r.Version), Currency: r.Currency, Amount: rat(&amount),
			TypedAt: r.TypedAt}
	}
	return out, nil
}
