package aiusage

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/aiusage/internal/store"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/database"
)

// Before the AI reads very many CVs (an archive, a big drop of files) the
// people deciding are told what it takes (1.254.5): what one CV uses, from
// the company's own last ones when it has enough, else worked out from the
// length of a CV's text, and what is left of the month.

const (
	// averageDays is how far back the company's own average looks.
	averageDays = 90
	// averageUses is how many uses make an average worth going by.
	averageUses = 20
)

// What one CV reading takes, worked out from the prompts the AI worker
// sends (ai/src/hiringplug_ai/jobs/cv_history.py and cv_ai.py, four
// characters a token; tests/test_cv_reading_cost.py fails when they grow
// past this): the instructions with the industries to choose from and the
// CV's first 14,000 characters, answered with the jobs; and, for about one
// CV in three, a second question about the details still missing.
const (
	cvAskTokens    = 1250 // the instructions and the industries
	cvAnswerTokens = 350  // the jobs of a usual CV
	cvAskedChars   = 14000
	cvMoreTokens   = 270 // the second question's instructions
	cvMoreAnswer   = 150
	cvMoreChars    = 12000
	cvMoreShare    = 3    // one CV in this many
	cvUsualChars   = 5000 // a usual CV's text (two to three pages), when none has been read yet
)

// CVTokens is about how many tokens the AI uses to read a CV whose text has
// chars characters (0: a usual one's), and how many of them it writes.
func CVTokens(chars int) Spent {
	if chars <= 0 {
		chars = cvUsualChars
	}
	return Spent{
		Input:  int64(cvAskTokens + min(chars, cvAskedChars)/4 + (cvMoreTokens+min(chars, cvMoreChars)/4)/cvMoreShare),
		Output: cvAnswerTokens + cvMoreAnswer/cvMoreShare,
	}
}

// Forecast is what a feature's use is weighed against before a lot of it.
type Forecast struct {
	Left       int64 // tokens left now (RemainingFor), never below 0
	MonthLimit int64 // the month's limit in tokens (0: it is an amount of money)
	// Average is one use's tokens over the company's last ones (0: too few to go by).
	Average  int64
	Prices   Prices
	Currency string
}

// Forecast reads what is left for feature and what one use of it takes, in
// the caller's transaction (as the system, like the allowance).
func (m *Module) Forecast(ctx context.Context, tx pgx.Tx, tenantID, feature string) (Forecast, error) {
	s := m.service
	left, err := s.remaining(ctx, tx, tenantID, feature)
	if err != nil {
		return Forecast{}, err
	}
	out := Forecast{Left: max(left, 0)}
	err = database.AsSystem(ctx, tx, tenantID, func() error {
		q := store.New(tx)
		set, err := readSettings(ctx, q)
		if err != nil {
			return err
		}
		out.Prices, out.Currency = set.Prices(), set.Currency
		if l := set.Limit(s.config.DefaultTokens); l.Kind == KindTokens {
			out.MonthLimit = l.Tokens
		}
		avg, err := q.AverageUse(ctx, store.AverageUseParams{Feature: feature, Since: s.now().AddDate(0, 0, -averageDays)})
		if err == nil && avg.Uses >= averageUses {
			out.Average = avg.Tokens
		}
		return err
	})
	return out, err
}
