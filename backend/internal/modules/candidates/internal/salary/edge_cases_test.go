package salary

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestExpectedSalaryReviewFindings(t *testing.T) {
	for _, raw := range []string{"1000%", "900-1000%", "-12000", "−20k", strings.Repeat("9", 400) + "-" + strings.Repeat("9", 401) + "k"} {
		t.Run(raw[:min(len(raw), 35)], func(t *testing.T) {
			r := Calculate("16k", raw, DefaultRules())
			assert.Nil(t, r.ExpectedMin)
			assert.NotEmpty(t, r.Warnings)
		})
	}
	for _, tc := range []struct {
		raw  string
		want float64
	}{
		{"15k + 20% annual bonus", 15000},
		{"15k + 5k annual performance bonus", 15000},
		{"IDR 15mil nett, 16mil gross", 16000000},
		{"IDR 15.5m nett, 16m gross", 16000000},
		{"−10% lateral", 14400},
	} {
		t.Run(tc.raw, func(t *testing.T) {
			r := Calculate("16k", tc.raw, DefaultRules())
			require.NotNil(t, r.ExpectedMin)
			assert.Equal(t, tc.want, r.ExpectedMin.Float64())
		})
	}
}

func TestCurrentSalaryReviewFindings(t *testing.T) {
	//nolint:misspell // Recruiter typing mistakes are intentional test input.
	assert.Equal(t, 16200.0, Calculate("16k + 2400 anual fixed allowance", "", DefaultRules()).Monthly.Float64())
	assert.Equal(t, 16200.0, Calculate("16k + 2400 annual fixed allowance", "", DefaultRules()).Monthly.Float64())
	assert.Equal(t, 16000000.0, Calculate("IDR 15.5m nett, 16m gross", "", DefaultRules()).Monthly.Float64())
	assert.Equal(t, 16000.0, Calculate("16k + 800 not fixed shift allowance", "", DefaultRules()).Monthly.Float64())
	for _, raw := range []string{"MYR 16k + USD 400 fixed allowance", "16k + 600 daily fixed allowance", "MYR 16k + SGD 1.5 months contractual bonus", "16k-18k", "16k + 1.5-2 months contractual bonus"} {
		assert.NotEmpty(t, Calculate(raw, "", DefaultRules()).Warnings, raw)
	}
	rules := DefaultRules()
	rules.Bonus = false
	assert.Empty(t, Calculate("16k + fixed bonus", "", rules).Warnings)
}

func TestNumericGroupingAndCurrencyReview(t *testing.T) {
	for raw, want := range map[string]float64{".5k": 500, "MYR 1,00,000": 100000, "LPA18": 150000, "16k + 1,500 allowance": 17500} {
		r := Calculate(raw, "", DefaultRules())
		assert.Equal(t, want, r.Monthly.Float64(), raw)
		assert.False(t, r.ReviewRequired, raw)
	}
	for _, raw := range []string{"16,50", "16000,400 allowance", "MYR 16k + USD 400 fixed allowance", "16k + 1.5-2 months contractual bonus", "-16k + 400 allowance"} {
		assert.True(t, Calculate(raw, "", DefaultRules(), "MYR").ReviewRequired, raw)
	}
	for _, expected := range []string{"SGD 10% lateral", "USD10%", "SGD similar to current"} {
		r := Calculate("MYR 16k", expected, DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, expected)
		assert.Nil(t, r.ExpectedMin, expected)
	}
	for _, raw := range []string{"1.2 cr", "18 LPA", "LPA18", "1.2cr", "18l"} {
		assert.Equal(t, "INR", Currency(raw), raw)
	}
	r := Calculate("SGD 16k", "maintain", DefaultRules(), "MYR")
	assert.Equal(t, "SGD", r.ExpectedCurrency)
	assert.False(t, r.ReviewRequired)
	r = Calculate("", "22k", DefaultRules(), "MYR")
	assert.False(t, r.HasCurrent)
	assert.False(t, r.ReviewRequired)
	require.NotNil(t, r.ExpectedMin)
	assert.Equal(t, 22000.0, r.ExpectedMin.Float64())
	r = Calculate("", "20%", DefaultRules())
	assert.True(t, r.ReviewRequired)
	assert.Nil(t, r.ExpectedMin)
}

func TestExcludedBonusCannotSetBaseCurrency(t *testing.T) {
	assert.Equal(t, 22500.0, Calculate("annual 270kUSD base", "", DefaultRules()).Monthly.Float64())
	assert.True(t, Calculate("IDR 15.5mil nett / 16mil gross", "", DefaultRules()).ReviewRequired)
	r := Calculate("MYR 16k", "15k + USD 5k annual performance bonus", DefaultRules(), "MYR")
	require.NotNil(t, r.ExpectedMin)
	assert.Equal(t, 15000.0, r.ExpectedMin.Float64())
	assert.Empty(t, r.ExpectedCurrency, "an excluded bonus cannot relabel unlabelled expected base pay")
	r = Calculate("16k + USD 5k performance bonus", "", DefaultRules())
	assert.Empty(t, r.CurrentCurrency, "an excluded bonus cannot supply missing base currency")
	r = Calculate("MYR 16k", "PHP7.4", DefaultRules(), "MYR")
	assert.NotEqual(t, "PHP", r.ExpectedCurrency, "normalisation must not turn a software-version-shaped token into pesos")
}

func TestNegativeSignBeforeCurrencyRequiresReview(t *testing.T) {
	for _, raw := range []string{"-MYR16k", "-USD 12000", "-RM.5k", "-S$8000", "−€12000"} {
		assert.True(t, Calculate(raw, "", DefaultRules()).ReviewRequired, raw)
		r := Calculate("16k", raw, DefaultRules())
		assert.True(t, r.ReviewRequired, raw)
		assert.Nil(t, r.ExpectedMin, raw)
	}
}

func TestAmbiguousExpectedClausesRequireReview(t *testing.T) {
	for _, expected := range []string{"10% + 15%", "10k + 500 allowance", "10-12k or 15k", "MYR 10-12k / SGD 3k", "20% decrease"} {
		r := Calculate("9k", expected, DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, expected)
		assert.Nil(t, r.ExpectedMin, expected)
	}
}

func TestNegatedAndExplicitGuaranteedBonuses(t *testing.T) {
	for _, bonus := range []string{"no AWS", "not AWS", "without AWS", "no fixed bonus", "no 13th bonus", "without 3 months fixed bonus", "3 months not fixed bonus", "3 months non-fixed bonus"} {
		r := Calculate("9k + "+bonus, "", DefaultRules())
		assert.False(t, r.ReviewRequired, bonus)
		assert.Equal(t, 9000.0, r.Monthly.Float64(), bonus)
	}
	for _, bonus := range []string{"3 months guaranteed annual bonus", "3 months contractual yearly bonus"} {
		r := Calculate("9k + "+bonus, "", DefaultRules())
		assert.False(t, r.ReviewRequired, bonus)
		assert.Equal(t, 11250.0, r.Monthly.Float64(), bonus)
	}
	assert.True(t, Calculate("9k + 15% contractual bonus", "", DefaultRules()).ReviewRequired)
}

// "108k a year", "in a year", "every year": a yearly figure, as "per annum" is (1.144.0).
func TestYearlyInWords(t *testing.T) {
	for _, suffix := range []string{" a year", " in a year", " every year", " each year", " per year", " per annum", " yearly", " per yr", " p.a", " P.A."} {
		r := Calculate("SGD 108k"+suffix, "120k"+suffix, DefaultRules())
		assert.False(t, r.ReviewRequired, suffix)
		assert.Equal(t, 9000.0, r.Monthly.Float64(), suffix)
		require.NotNil(t, r.ExpectedMin, suffix)
		assert.Equal(t, 10000.0, r.ExpectedMin.Float64(), suffix)
	}
	assert.Equal(t, 9000.0, Calculate("9k a month", "", DefaultRules()).Monthly.Float64(), "a month stays monthly")
	assert.Equal(t, 10000.0, Calculate("120k gross a year", "", DefaultRules()).Monthly.Float64())
	// "a year" said of something else, not of the figure, leaves the salary monthly.
	for current, expected := range map[string]string{"8k (last raise a year ago)": "10k can join in a year", "8k since a year ago": "10k, review every year"} {
		r := Calculate(current, expected, DefaultRules())
		assert.Equal(t, 8000.0, r.Monthly.Float64(), current)
		if r.ExpectedMin != nil {
			assert.Equal(t, 10000.0, r.ExpectedMin.Float64(), expected)
		}
	}
}

func TestSlashPayPeriods(t *testing.T) {
	for _, suffix := range []string{"/yr", "/year", "/annum"} {
		r := Calculate("108k"+suffix, "120k"+suffix, DefaultRules())
		assert.False(t, r.ReviewRequired, suffix)
		assert.Equal(t, 9000.0, r.Monthly.Float64(), suffix)
		require.NotNil(t, r.ExpectedMin)
		assert.Equal(t, 10000.0, r.ExpectedMin.Float64(), suffix)
	}
	// A daily or hourly rate is kept as that rate (1.129.0): per day, per hour.
	for suffix, period := range map[string]string{"/hr": "hour", "/hour": "hour", "/day": "day", " per day": "day", " daily": "day", " per hour": "hour"} {
		r := Calculate("RM350"+suffix, "RM400"+suffix, DefaultRules())
		assert.False(t, r.ReviewRequired, suffix)
		assert.True(t, r.HasCurrent, suffix)
		assert.Equal(t, period, r.CurrentPeriod, suffix)
		assert.Equal(t, 350.0, r.Monthly.Float64(), "the rate itself: "+suffix)
		require.NotNil(t, r.ExpectedMin, suffix)
		assert.Equal(t, 400.0, r.ExpectedMin.Float64(), suffix)
		assert.Equal(t, period, r.ExpectedPeriod, suffix)
	}
	assert.True(t, Calculate("RM350 per day + RM200 allowance", "", DefaultRules()).ReviewRequired, "nothing added to a rate")
	assert.True(t, Calculate("RM350 per day + AWS", "", DefaultRules()).ReviewRequired, "nor a bonus")
	assert.Equal(t, "month", Calculate("9k", "10k", DefaultRules()).CurrentPeriod)
	// Review of 1.129.0: "a day" and "an hour" are rates too, and a raise on a rate is that rate.
	for said, period := range map[string]string{"RM350 a day": "day", "RM40 an hour": "hour"} {
		r := Calculate(said, "10%", DefaultRules())
		assert.Equal(t, period, r.CurrentPeriod, said)
		assert.Equal(t, period, r.ExpectedPeriod, "a raise on a "+period+"ly rate: "+said)
		require.NotNil(t, r.ExpectedMin, said)
	}
	assert.Equal(t, "day", Calculate("RM350 per day", "same as current", DefaultRules()).ExpectedPeriod)
	// Review of 1.136.0: a rate keeps its cents whatever the cents rule says
	// (that rule rounds a monthly total), and the note reads "An hourly rate".
	r := Calculate("SGD 12.50/hr", "SGD 15.50/hr", DefaultRules())
	assert.Equal(t, "12.50", r.Monthly.String())
	require.NotNil(t, r.ExpectedMin)
	assert.Equal(t, "15.50", r.ExpectedMin.String())
	assert.Equal(t, "13.75", Calculate("SGD 12.50/hr", "10%", DefaultRules()).ExpectedMin.String(), "a raise on a rate")
	assert.Equal(t, "10000.00", Calculate("9999.50", "", DefaultRules()).Monthly.String(), "a month still rounds")
	assert.Contains(t, Calculate("SGD 12.50/hr", "", DefaultRules()).Warnings, "An hourly rate: kept per hour, with no monthly equivalent.")
	assert.Contains(t, Calculate("RM350 per day", "", DefaultRules()).Warnings, "A daily rate: kept per day, with no monthly equivalent.")
	assert.True(t, Calculate("RM900 a week", "", DefaultRules()).ReviewRequired, "a week: no such pay period")
	for _, suffix := range []string{"/wk", "/week", " fortnightly"} { // no such pay period to keep
		assert.True(t, Calculate("900"+suffix, "", DefaultRules()).ReviewRequired, suffix)
		assert.True(t, Calculate("9k + 200 allowance"+suffix, "", DefaultRules()).ReviewRequired, suffix)
		r := Calculate("9k", "900"+suffix, DefaultRules())
		assert.True(t, r.ReviewRequired, suffix)
		assert.Nil(t, r.ExpectedMin, suffix)
	}
}

func TestNamedAllowanceCannotBecomeBasicPay(t *testing.T) {
	for _, current := range []string{"300 allowance + 9k + AWS", "300 allowance + 9k basic + AWS"} {
		r := Calculate(current, "", DefaultRules())
		assert.False(t, r.ReviewRequired, current)
		assert.Equal(t, 9000.0, r.Base.Float64(), current)
		assert.Equal(t, 10050.0, r.Monthly.Float64(), current)
	}
	for _, current := range []string{"300 allowance", "300 allowance + 500 housing", "-9k + 300 allowance"} {
		r := Calculate(current, "", DefaultRules())
		assert.True(t, r.ReviewRequired, current)
		assert.False(t, r.HasCurrent, current)
	}
}

func TestConflictingBonusFiguresInOneClause(t *testing.T) {
	for _, bonus := range []string{"13th bonus or 15th bonus", "1.5 months fixed bonus or 2 months contractual bonus", "MYR 13.5 month bonus / SGD 14 month bonus"} {
		assert.True(t, Calculate("9k + "+bonus, "", DefaultRules(), "MYR").ReviewRequired, bonus)
	}
}

func TestCommonFormattingDoesNotBlockFixedFigures(t *testing.T) {
	for _, current := range []string{"9 600 + 400 allowance", "9\u00a0600 + 400 allowance", "9\u202f600 plus 400 allowance"} {
		r := Calculate(current, "10—15%", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, current)
		assert.Equal(t, 10000.0, r.Monthly.Float64(), current)
		require.NotNil(t, r.ExpectedMin)
		require.NotNil(t, r.ExpectedMax)
		assert.Equal(t, 11000.0, r.ExpectedMin.Float64())
		assert.Equal(t, 11500.0, r.ExpectedMax.Float64())
	}
	//nolint:misspell // Deliberate recruiter input typo.
	for _, expected := range []string{"10 per cent", "10pct", "10 percen", "10 percentage", "+10%", "10k~12k"} {
		r := Calculate("10k", expected, DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, expected)
		require.NotNil(t, r.ExpectedMin, expected)
		if expected == "10k~12k" {
			assert.Equal(t, 10000.0, r.ExpectedMin.Float64())
			require.NotNil(t, r.ExpectedMax)
			assert.Equal(t, 12000.0, r.ExpectedMax.Float64())
		} else {
			assert.Equal(t, 11000.0, r.ExpectedMin.Float64(), expected)
		}
	}
}

func TestPercentageAliasesCannotHideCurrencyChanges(t *testing.T) {
	//nolint:misspell // Deliberate percent-word typo.
	for _, expected := range []string{"SGD10pct", "SGD10 per cent", "SGD10percen"} {
		r := Calculate("MYR 10k", expected, DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, expected)
		assert.Nil(t, r.ExpectedMin, expected)
	}
}

// Found by comparing the float version with exact maths on random salaries:
// 5450 x 1.13 is 6158.50 exactly, but as a float it was 6158.4999… and
// rounded down. Money is now exact, so halves round up as on paper.
func TestExpectedIncreaseRoundsExactHalvesUp(t *testing.T) {
	for _, tc := range []struct{ current, expected, want string }{
		{"5450", "13%", "6159.00"},
		{"1460", "2.5%", "1497.00"},
		{"8500", "23.9%", "10532.00"},
	} {
		r := Calculate(tc.current, tc.expected, DefaultRules(), "MYR")
		require.NotNil(t, r.ExpectedMin, tc.expected)
		assert.Equal(t, tc.want, r.ExpectedMin.String(), tc.current+" + "+tc.expected)
	}
}

// "500RM allowance" and a bare "500RM": the currency written after the amount,
// glued to it, is still an allowance (it was dropped as unreadable).
func TestAllowanceWithCurrencyAfterTheAmount(t *testing.T) {
	r := Calculate("rm12K + 300 ALLOWANCE+ 13% EPF + 13.5TH MONTH BONUS + 500RM ALLOWANCE + 3 MONTHS BONUS + RSU", "", DefaultRules())
	assert.NotContains(t, r.Warnings, "A salary component could not be read.")
	assert.Equal(t, 800.0, r.Allowances.Float64())
	assert.Equal(t, 1500.0, r.Bonus.Float64())
	assert.Equal(t, 14300.0, r.Monthly.Float64())
	assert.Equal(t, "MYR", r.CurrentCurrency)
	for _, raw := range []string{"RM12k + 500RM", "RM12k + 500 RM", "RM12k + 500rm allowance", "RM12k + 500RM fixed allowance"} {
		t.Run(raw, func(t *testing.T) {
			r := Calculate(raw, "", DefaultRules())
			assert.Empty(t, r.Warnings)
			assert.Equal(t, 12500.0, r.Monthly.Float64())
		})
	}
}
