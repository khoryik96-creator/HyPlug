package reports

// The forecast board: each candidate behind a month's forecast and pipeline,
// per recruiter (your own, unless you may see the revenue forecast), and the
// forecast typed over a candidate's worked-out one. Values and forecasts
// only for those who may see fees (placements.fees:read); the database
// leaves out fees, budgets and typed forecasts for the others too. A typed
// forecast is audited without its amount, and amounts are never logged.

import (
	"context"
	"math/big"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/reports/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/audit"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Board is a month's candidates behind the forecast, per recruiter.
type Board struct {
	Month          string
	Months         []string
	MoneyShown     bool
	MayType        bool
	Groups         []BoardGroup
	RecruiterNames map[string]string // by user ID
	CategoryLabels map[string]string // by category key
}

// MayTypeForecast reports whether p may type over forecasts (theirs, or
// anyone's with reports.forecast:read). Seeing fees is not enough: a fee
// worked out from the client's terms, and so the currency a typed forecast
// must be in, comes from the job's salary budget (jobs.salary:read).
func MayTypeForecast(p authz.Principal) bool {
	return p.Can(api.PermissionReportsForecastUpdate) && p.Can(api.PermissionPlacementsFeesRead) && p.Can(api.PermissionJobsSalaryRead)
}

// Board works out the board for month (this month when nil), as of today.
func (s *Service) Board(ctx context.Context, p authz.Principal, month *string) (Board, error) {
	today := s.today()
	this := today.Format("2006-01")
	out := Board{Month: this, MoneyShown: p.Can(api.PermissionPlacementsFeesRead), MayType: MayTypeForecast(p)}
	if month != nil {
		if _, err := time.Parse("2006-01", *month); err != nil {
			return Board{}, apperr.Validation(apperr.FieldErrors{{Field: "month", Message: "must be a month such as 2026-12"}})
		}
		out.Month = *month
	}
	err := database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		lines, _, err := s.forecastLines(ctx, tx, today)
		if err != nil {
			return err
		}
		if !p.Can(api.PermissionReportsForecastRead) {
			lines = CreditedTo(lines, p.UserID)
		}
		if !out.MoneyShown {
			HideMoney(lines)
		}
		var ids []string
		for _, l := range lines {
			if l.RecruiterID != nil {
				ids = append(ids, *l.RecruiterID)
			}
		}
		if out.RecruiterNames, err = s.deps.Users.UserNames(ctx, tx, ids); err != nil {
			return err
		}
		cats, err := s.deps.Applications.Categories(ctx, tx)
		if err != nil {
			return err
		}
		out.CategoryLabels = map[string]string{}
		for _, c := range cats {
			out.CategoryLabels[c.Key] = c.Label
		}
		out.Months, out.Groups = BoardMonths(lines, this), BoardGroups(lines, out.Month, out.RecruiterNames)
		return nil
	})
	return out, err
}

// TypeForecast types a forecast over a candidate's worked-out one: amount
// in currency (the fee's, when one was worked out), for the application at
// version (the board's: one moved since is FORECAST_STALE). It counts until
// the candidate is moved.
func (s *Service) TypeForecast(ctx context.Context, p authz.Principal, applicationID string, version int, amount, currency string) error {
	value, ok := new(big.Rat).SetString(amount)
	if !ok || value.Sign() < 0 {
		return apperr.Validation(apperr.FieldErrors{{Field: "amount", Message: "must be an amount such as 12000.00"}})
	}
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		l, err := s.typeable(ctx, tx, p, applicationID)
		if err != nil {
			return err
		}
		// Typed for the stage the board showed, not the one it is at now.
		if l.Version != version {
			return apperr.New(api.ErrorCodeFORECASTSTALE, "This candidate was moved since the forecast was loaded: reload it and type again.")
		}
		if l.Fee != nil && currency != l.Currency {
			return apperr.Validation(apperr.FieldErrors{{Field: "currency", Message: "must be the currency of the candidate's fee, " + l.Currency}})
		}
		if err := store.New(tx).PutTypedForecast(ctx, store.PutTypedForecastParams{
			ApplicationID: applicationID, Stage: l.Stage, Version: int64(l.Version), Amount: value.FloatString(2), Currency: currency,
		}); err != nil {
			return err
		}
		// Never the amount: the log holds no money.
		return audit.Record(ctx, tx, audit.Entry{Action: "application.forecast_typed", EntityType: "application", EntityID: applicationID,
			Changes: map[string]any{"forecast": audit.Redacted, "stage": l.Stage}})
	})
}

// ResetForecast sets a candidate's forecast back to the worked-out one.
func (s *Service) ResetForecast(ctx context.Context, p authz.Principal, applicationID string) error {
	return database.InTx(ctx, s.pool, p, func(tx pgx.Tx) error {
		l, err := s.typeable(ctx, tx, p, applicationID)
		if err != nil {
			return err
		}
		n, err := store.New(tx).DeleteTypedForecast(ctx, applicationID)
		if err != nil || n == 0 {
			return err
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "application.forecast_reset", EntityType: "application", EntityID: applicationID,
			Changes: map[string]any{"forecast": audit.Redacted, "stage": l.Stage}})
	})
}

// typeable is the candidate's line in the forecast, when p may type over
// it: one credited to them, or anyone's with reports.forecast:read (else
// NOT_FOUND, as for one not in the forecast).
func (s *Service) typeable(ctx context.Context, tx pgx.Tx, p authz.Principal, applicationID string) (Line, error) {
	if !MayTypeForecast(p) {
		return Line{}, apperr.New(api.ErrorCodeFORBIDDEN, "Typing a forecast needs permission to see fees and salary budgets.")
	}
	lines, _, err := s.forecastLines(ctx, tx, s.today())
	if err != nil {
		return Line{}, err
	}
	// Someone else's candidate is not in their forecast: the same answer, so
	// it does not tell whose candidates are where.
	i := slices.IndexFunc(lines, func(l Line) bool { return l.ApplicationID == applicationID })
	if i >= 0 && (p.Can(api.PermissionReportsForecastRead) || lines[i].RecruiterID != nil && *lines[i].RecruiterID == p.UserID) {
		return lines[i], nil
	}
	return Line{}, apperr.New(api.ErrorCodeNOTFOUND, "This candidate is not in your forecast.")
}
