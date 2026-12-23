package app

// What reading CVs with the paid AI takes (1.254.15), told before an import
// uses it: for the JobAdder archive's résumés (chosen by an owner or admin)
// and for very many files dropped at once on Import profiles.

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiproviders"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiusage"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/intake"
	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobadder"
)

type cvReadingCost struct {
	usage *aiusage.Module
	ai    *aiproviders.Module
}

// ReadingCVs is one résumé's cost (the company's own average, else worked
// out from textLength) and what is left of the month.
func (c cvReadingCost) ReadingCVs(ctx context.Context, tx pgx.Tx, tenantID string, textLength int) (jobadder.CVReadingCost, error) {
	_, on, err := c.ai.Access(ctx, tx)
	if err != nil {
		return jobadder.CVReadingCost{}, err
	}
	f, err := c.usage.Forecast(ctx, tx, tenantID, "cv_reading")
	if err != nil {
		return jobadder.CVReadingCost{}, err
	}
	one := aiusage.CVTokens(textLength)
	out := jobadder.CVReadingCost{On: on, PerCV: one.Tokens(), Left: f.Left, Currency: f.Currency}
	if f.Average > 0 { // the same share of it written by the AI (its own words cost more)
		one = aiusage.Spent{Input: f.Average - f.Average*one.Output/one.Tokens(), Output: f.Average * one.Output / one.Tokens()}
		out.PerCV, out.ByCompany = f.Average, true
	}
	out.Price = aiusage.Cost(f.Prices, one)
	return out, nil
}

// intakeCost is the same for Import profiles.
type intakeCost struct{ cvReadingCost }

func (c intakeCost) ReadingCVs(ctx context.Context, tx pgx.Tx, tenantID string) (intake.ReadingCost, error) {
	one, err := c.cvReadingCost.ReadingCVs(ctx, tx, tenantID, 0)
	if err != nil || !one.On {
		return intake.ReadingCost{}, err
	}
	f, err := c.usage.Forecast(ctx, tx, tenantID, "cv_reading")
	return intake.ReadingCost{PerCV: one.PerCV, Left: one.Left, Month: f.MonthLimit}, err
}
