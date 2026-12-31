package salary

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// An allowance paid once a year or a quarter was added as if it came every
// month, and a payment made once as monthly pay (1.308.1).
func TestPayForAnotherTimeThanAMonth(t *testing.T) {
	for raw, want := range map[string]struct {
		monthly float64
		shown   string
	}{
		"RM 8,000 + RM 6,000 allowance a year":        {8500, "RM 8,000 per month + RM 6,000 fixed allowance a year"},
		"RM 8,000 + RM 6,000 travel allowance yearly": {8500, "RM 8,000 per month + RM 6,000 fixed travel allowance yearly"},
		"RM 8,000 + RM 1,200 phone once a year":       {8100, "RM 8,000 per month + RM 1,200 fixed phone once a year"},
		"RM 8,000 & RM 500 phone + RM 1,200 a year":   {8600, "RM 8,000 + RM 500 fixed phone per month + RM 1,200 a year"},
		"RM 8,000 + RM 600 allowance per quarter":     {8200, "RM 8,000 per month + RM 600 fixed allowance per quarter"},
		"RM 8,000 + RM 600 allowance every quarter":   {8200, "RM 8,000 per month + RM 600 fixed allowance every quarter"},
		"RM 8,000 + RM 600 quarterly allowance":       {8200, "RM 8,000 per month + RM 600 fixed quarterly allowance"},
		"RM 8,000 + RM 600 allowance/quarter":         {8200, "RM 8,000 per month + RM 600 fixed allowance/quarter"},
		"RM 24,000 per quarter":                       {8000, "RM 24,000 per quarter"},
		"RM 8,000 + RM 1,000 one-off allowance":       {8000, "RM 8,000 per month + RM 1,000 one-off allowance"},
		"RM 8,000 + one time RM 1,000":                {8000, "RM 8,000 per month + one time RM 1,000"},
		"RM 8,000 + RM 5,000 sign on":                 {8000, "RM 8,000 per month + RM 5,000 sign on"},
		"RM 8,000 + sign-on bonus RM 5,000":           {8000, "RM 8,000 per month + sign-on bonus RM 5,000"},
		"RM 8,000 + ESOP":                             {8000, "RM 8,000 per month + ESOP"},
		// a remark at the end of the line keeps no "per month"
		"RM 8,000 + RM 6,000 allowance a year, 2 months notice": {8500, "RM 8,000 per month + RM 6,000 fixed allowance a year, 2 months notice"},
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, want.monthly, r.Monthly.Float64(), raw)
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
}

// A notice period typed with the salary is no pay: "RM 8,000 & RM 9,000, 2
// months notice" was read as RM 2 a month, and everything else as unreadable
// (1.308.1).
func TestANoticePeriodIsNoPay(t *testing.T) {
	for _, raw := range []string{
		"RM 8,000, 2 months notice", "RM 8,000 + 2 months notice", "RM 8,000 2 months notice", "RM 8,000 with 2 months notice", "RM 8,000 (2 months notice)",
		"RM 8,000 (basic), 1 month's notice", "RM 8,000\n30 days notice period", "RM 8,000, 2 mths notice", "RM 8,000, notice 1 month",
		"RM 8,000; notice period: 2 months", "notice period of 3 weeks, RM 8,000 basic",
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, 8000.0, r.Monthly.Float64(), raw)
		assert.Equal(t, []string{"notice period"}, r.Excluded, raw)
	}
	for raw, monthly := range map[string]float64{
		"RM 8,000 + RM 500 allowance, 2 months notice": 8500,
		"RM 8,000 + 2 months AWS, 2 months notice":     9333,
		"RM 8,000, 13th month, 2 months notice":        8667,
		// What stands on both sides of it stays apart, and joined pay counts.
		"RM 8,000\n2 months notice & RM 200 parking":         8200,
		"RM 8,000\n2 months notice\nRM 200 parking":          8200,
		"RM 8,000 & 2 months notice & RM 200 parking":        8200,
		"RM 8,000 (2 months notice) & RM 200 parking":        8200,
		"RM 8,000 2 months notice & AWS & performance bonus": 8667,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, monthly, r.Monthly.Float64(), raw)
	}
	for _, raw := range []string{"RM 8,000 & RM 9,000, 2 months notice", "2 months notice"} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, raw)
		assert.False(t, r.HasCurrent, raw)
	}
}

// A number of months called fixed is a bonus; it was added as so many ringgit:
// RM 8,014 of "RM 8,000 + guaranteed 14 months" (1.308.1).
func TestMonthsCalledFixedAreABonus(t *testing.T) {
	for raw, monthly := range map[string]float64{
		"RM 8,000 + guaranteed 14 months":  9333,
		"RM 8,000, fixed 14 months":        9333,
		"RM 8,000 + 14 months fixed":       9333,
		"RM 8,000 + contractual 13 months": 8667,
		"RM 8,000 + fixed 2 months":        9333,
		"RM 8,000 + 2 months guaranteed":   9333,
		"RM 8,000 & guaranteed 14 months":  9333,
		"RM 8,000 + 2 months not fixed":    8000,
		"RM 8,000 + 2 months (guaranteed)": 9333,
		// Said after the bonus, it was left out as not guaranteed.
		"RM 8,000 + 2 months bonus is guaranteed":    9333,
		"RM 8,000 + 2 months bonus guaranteed":       9333,
		"RM 8,000 + 2 months bonus (contractual)":    9333,
		"RM 8,000 + 2 months bonus (not guaranteed)": 8000,
		"RM 8,000 per month fixed":                   8000,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, monthly, r.Monthly.Float64(), raw)
	}
	assert.Equal(t, "RM 8,000 per month + 14th month fixed/contractual bonus", FormatBreakdown("RM 8,000 + guaranteed 14 months", "MYR", "month"))
}

// What happens once a year says nothing of the pay beside it: "RM 8,000 and
// yearly increment" was read as RM 8,000 a year, RM 667 a month.
func TestWhatHappensOnceAYearIsNoYearlyPay(t *testing.T) {
	for _, raw := range []string{"RM 8,000 and yearly increment", "RM 8,000 with annual salary increment", "RM 8,000 since the last annual review", "RM 8,000 before yearly appraisal"} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, 8000.0, r.Monthly.Float64(), raw)
	}
	for _, raw := range []string{"RM 96,000 annual salary", "RM 96,000 yearly", "RM 96,000 annually, annual increment", "annual contract RM 96,000"} {
		assert.Equal(t, 8000.0, Calculate(raw, "", DefaultRules(), "MYR").Monthly.Float64(), raw)
	}
	// A raise is pay still to come: it is asked about, not added.
	for _, raise := range []string{"annual increment RM 500", "RM 500 increment in January", "RM 500 raise"} {
		r := Calculate("RM 8,000 + "+raise, "", DefaultRules(), "MYR")
		assert.Equal(t, 8000.0, r.Monthly.Float64(), raise)
		assert.Equal(t, []string{"A salary component could not be read. Mark fixed allowances or variable bonuses explicitly."}, r.Warnings, raise)
	}
	assert.Equal(t, 8500.0, Calculate("RM 8,000 + RM 500 allowance since my increment", "", DefaultRules(), "MYR").Monthly.Float64())
}

// A figure that counts days, lines or months is no money: RM 5 of "5 days
// travel allowance" was added, RM 6 of "6 months contract" was the salary.
func TestACountIsNoMoney(t *testing.T) {
	for raw, shown := range map[string]string{
		"RM 8,000 + 5 days travel allowance": "RM 8,000 per month + 5 days travel allowance",
		"RM 8,000 + 2 phone allowance":       "RM 8,000 per month + 2 phone allowance",
		"RM 8,000 + fixed 20 days leave":     "RM 8,000 per month + fixed 20 days leave",
		"6 months contract, RM 8,000":        "6 months contract + RM 8,000 per month",
		"contract 12 months, RM 8,000":       "contract 12 months + RM 8,000 per month",
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.Equal(t, []string{"A salary component could not be read. Mark fixed allowances or variable bonuses explicitly."}, r.Warnings, raw)
		assert.Equal(t, 8000.0, r.Monthly.Float64(), raw)
		assert.Equal(t, shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	// With its currency, or as an hour's rate, a small figure is money.
	assert.Equal(t, 8015.0, Calculate("RM 8,000 & RM 15 phone", "", DefaultRules(), "MYR").Monthly.Float64())
	assert.Equal(t, "RM 8,000 + RM 15 fixed phone per month", FormatBreakdown("RM 8,000 & RM 15 phone", "MYR", "month"))
	assert.Equal(t, 15.0, Calculate("15 per hour", "", DefaultRules(), "MYR").Monthly.Float64())
	assert.Equal(t, "RM 8,000 per month", FormatBreakdown("RM 8,000 month", "MYR", "month"))
}
