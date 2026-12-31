package salary

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The owner's report of 31 December 2026: a fixed allowance typed right
// against its figure was left out of the fixed monthly salary (1.307.2).
func TestAFigureTypedAgainstItsWordIsCounted(t *testing.T) {
	for raw, want := range map[string]float64{
		"RM 12,000 + RM 1,500fixed allowance + 2 months of bonus + 13% EPF": 13500,
		"RM 12,000 + 1.5kfixed allowance":                                   13500,
		"12kbasic + 1.5kallowance":                                          13500, // was 12,001, and nothing said so
		"RM12,000nett + RM500transport":                                     12500,
		"RM 12,000 + 1,500fix allowance":                                    13500,
		"RM 12,000 + 1,500alowance":                                         13500,
		"RM 12,000 + 1.5kalowance":                                          13500,
		"RM 12,000 + 1,500fixedallowance":                                   13500,
		"RM 12,000 + 800fixed shift allowance":                              12800,
		"RM 12,000 + 500meal allowance + 400mobile + 300living":             13200, // no 500 million
		"RM 12,000 + 500car allowance + 300dental allowance":                12800,
		"RM 12,000 + 300home office allowance":                              12300,
		"RM 12,000 + 2kdental allowance + 300kids allowance":                14300, // no 300,000
		"RM 12,000pm + RM 500 allowance":                                    12500,
		"RM 12,000p.m. + RM 500 allowance":                                  12500,
		"RM 12,000monthly":                                                  12000,
		"RM 12,000per month":                                                12000,
		"144kpa":                                                            12000,
		"144,000p.a.":                                                       12000,
		"144kper annum":                                                     12000,
		"8,000-10,000basic":                                                 10000, // was 8,000
		"8,000-10,000 basic":                                                10000, // nor was this read
		"96,000-120,000 per annum":                                          10000,
		"RM 12,000 + 1.5fixed bonus":                                        13500,
		"RM 12,000 + 2months fixed bonus":                                   14000,
		"RM 12,000 + 1.5months contractual bonus":                           13500, // was 13 months
		"RM 12,000 + 1.5mths contracutal bouns":                             13500,
		"RM 12,000 + AWS 1.5months":                                         13500,
		"RM 12,000 + 1.5AWS":                                                13500,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, want, r.Monthly.Float64(), raw)
	}
	for raw, period := range map[string]string{"RM 350daily": "day", "RM 350p.d.": "day", "RM 350per day": "day", "RM 40hourly": "hour"} {
		assert.Equal(t, period, Calculate(raw, "", DefaultRules()).CurrentPeriod, raw)
	}
	for raw, want := range map[string]float64{"RM 15,000gross": 15000, "15.5knett": 15500, "15knego": 15000, "15kabove": 15000, "180kpa": 15000, "15k-18kbasic": 15000} {
		r := Calculate("RM 12,000", raw, DefaultRules(), "MYR")
		require.NotNil(t, r.ExpectedMin, raw)
		assert.Equal(t, want, r.ExpectedMin.Float64(), raw)
		assert.Equal(t, raw == "15k-18kbasic", r.ExpectedMax != nil, raw)
	}
}

// What is no pay stays unread, and a figure is never read by its first digits.
func TestAFigureTypedAgainstAnotherWordIsNotGuessed(t *testing.T) {
	for _, raw := range []string{"RM 12,000 + 1.5kids", "RM 12,000 + 2mdental allowance", "RM 12,000 + 5days unpaid allowance", "RM 12,000 + 1.5-2.5xyz"} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.Equal(t, 12000.0, r.Monthly.Float64(), raw)
		assert.True(t, r.ReviewRequired, raw)
	}
	for _, raw := range []string{"9.5kpesos", "8-9.5kpesos"} { // were 9, and nothing said so
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.HasCurrent, raw)
		assert.True(t, r.ReviewRequired, raw)
	}
	assert.Equal(t, 12000.0, Calculate("2months notice, RM 12,000", "", DefaultRules(), "MYR").Monthly.Float64(), "a notice period is no salary")
	assert.Equal(t, 12300.0, Calculate("RM 12,000 + 2way flight allowance RM 300", "", DefaultRules()).Monthly.Float64(), "nor is it an amount")
	for _, raw := range []string{"1.5x current", "15.5kish", "14-15.5kish"} {
		r := Calculate("RM 12,000", raw, DefaultRules(), "MYR")
		assert.Nil(t, r.ExpectedMin, raw)
		assert.Equal(t, []string{"Expected salary needs review."}, r.Warnings, raw)
	}
}

func TestAFigureTypedAgainstItsWordIsShownApart(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 12,000 + RM 1,500fixed allowance + 2 months of bonus + 13% EPF": "RM 12,000 + RM 1,500 fixed allowance per month + 2 months of performance bonus + 13% EPF",
		"12kbasic + 1.5kalowance":           "RM 12,000 basic + RM 1,500 fixed allowance per month",
		"12k + 1.5months contractual bonus": "RM 12,000 per month + 1.5 months fixed/contractual bonus",
		"12k + 13thmonth bonus":             "RM 12,000 per month + 13th month fixed/contractual bonus",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
}
