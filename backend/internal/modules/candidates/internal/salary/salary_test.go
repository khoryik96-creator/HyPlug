package salary

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestRecruiterDescriptions(t *testing.T) {
	for _, tc := range []struct {
		raw  string
		want float64
	}{
		{"16k monthly + 400 allowance + shift allowance + 13.5th month bonus + 3 months performance + 16% epf", 18400},
		{"16k + 400 allowance + 13.5 fixed bonus", 18400},
		{"16k + 400 allowance + fixed bonus 14", 19067},
		{"16k + 400 allowance + 15 months contractual bonus", 20400},
		{"16k + 400 allowance + 1.5 mths AWS", 18400},
		{"16k + 400 allowance + 13.5 contracutal bouns", 18400},
		{"16k + AWS", 17333},
		{"16k + 400 allowance + 1.5 months contrctual bonuss", 18400},
		{"16k + 400 allowance + 13.5 months gauranteed bonus", 18400}, //nolint:misspell // Deliberately tests recruiter typing mistakes.
		{"16k + 400 allowance + AWS1.5", 18400},
		{"16k per month + 400 allowance + fixed bonu 13.5", 18400},
		{"16k + annual wage supplement", 17333},
		{"16k + 2 months contractual bonus", 18667},
		{"16k + 13th bonus", 17333},
		{"16k + 3 months fixed bonus", 20000},
		{"16k + 14 months experience + 3 months performance bonus", 16000},
		{"16k + up to 3 months contractual bonus", 16000},
		{"16k + 800 shift allowance", 16000},
		{"16k + 800 fixed shift allowance", 16800},
		{"6000 + 300 allowance + 420 + 3 bonus + 31% bonus + 15% EPF + 14 month bonus", 7720},
		{"SGD12,000 + 500 housing", 12500},
		{"5.000,50 + 400 allowance", 5401},
		{"14.4 lakhs per annum", 120000},
	} {
		t.Run(tc.raw, func(t *testing.T) { assert.Equal(t, tc.want, Calculate(tc.raw, "", DefaultRules()).Monthly.Float64()) })
	}
}

func TestExpectedSalary(t *testing.T) {
	for _, tc := range []struct {
		raw    string
		lo, hi float64
	}{
		{"10% lateral", 20240, 0}, {"lateral", 18400, 0}, {"same as current", 18400, 0},
		{"22k", 22000, 0}, {"22-25k", 22000, 25000}, {"10-15% increment", 20240, 21160},
		{"MYR 25k or 20% increment", 25000, 0}, {"25k lateral", 25000, 0},
		{"15k + 20% bonus", 15000, 0}, {"-10%", 16560, 0},
		// The currency written again after the dash (1.200.1).
		{"rm25000 - rm 30000", 25000, 30000}, {"RM25,000 to RM30,000", 25000, 30000},
		{"SGD 8000 - SGD 9000", 8000, 9000}, {"S$5k - S$6k", 5000, 6000}, {"rm 25k-rm30k", 25000, 30000},
		{"Rs. 25000 - Rs. 30000", 25000, 30000}, {"SGD5k-SGD 6k", 5000, 6000}, {"RM 25,000 to RM 30,000 + 2 months", 25000, 30000},
	} {
		t.Run(tc.raw, func(t *testing.T) {
			r := Calculate("16k + 400 allowance + 13.5th bonus", tc.raw, DefaultRules())
			require.NotNil(t, r.ExpectedMin)
			assert.Equal(t, tc.lo, r.ExpectedMin.Float64())
			if tc.hi == 0 {
				assert.Nil(t, r.ExpectedMax)
			} else {
				require.NotNil(t, r.ExpectedMax)
				assert.Equal(t, tc.hi, r.ExpectedMax.Float64())
			}
		})
	}
	for _, raw := range []string{"600%", "-100%", "20-10%", "25k-22k", "negotiable", "RM 25k - SGD 30k", "RM30k - RM25k"} {
		r := Calculate("16k", raw, DefaultRules())
		assert.Nil(t, r.ExpectedMin, raw)
		assert.NotEmpty(t, r.Warnings, raw)
	}
}

func TestCompanyFormulaAndReview(t *testing.T) {
	text := "16k + 400 allowance + 13.5th month bonus"
	rules := DefaultRules()
	rules.Bonus = false
	assert.Equal(t, 16400.0, Calculate(text, "", rules).Monthly.Float64())
	rules = DefaultRules()
	rules.Allowances = false
	assert.Equal(t, 18000.0, Calculate(text, "", rules).Monthly.Float64())
	rules = DefaultRules()
	rules.BonusOnAllowances = true
	assert.Equal(t, 18450.0, Calculate(text, "", rules).Monthly.Float64())
	rules = DefaultRules()
	rules.Cents = true
	assert.Equal(t, 17333.33, Calculate("16k + AWS", "", rules).Monthly.Float64())
	for _, raw := range []string{"16k + fixed bonus", "16k + 13th bonus + 15th bonus", "daily rate 1.6k", "salary unknown"} {
		assert.NotEmpty(t, Calculate(raw, "", DefaultRules()).Warnings, raw)
	}
	r := Calculate("16k + 1.5 onus", "", DefaultRules())
	assert.Equal(t, 16000.0, r.Monthly.Float64())
	assert.NotEmpty(t, r.Warnings, "unrecognised bonus wording must not turn into a fixed allowance")
}

func TestUnconfirmedBonusDoesNotBlockFixedFigures(t *testing.T) {
	current := "rm 9.6k + 2k allowance + 13percen epf + 13.5 month bonus + 3 months bonus + 200 allowance +"
	r := Calculate(current, "14-18%", DefaultRules(), "MYR")
	assert.False(t, r.ReviewRequired)
	assert.Equal(t, 13000.0, r.Monthly.Float64())
	assert.Equal(t, 1200.0, r.Bonus.Float64())
	assert.Contains(t, r.Excluded, "3 months bonus")
	assert.NotEmpty(t, r.Warnings, "the excluded unconfirmed bonus stays visible for review")
	require.NotNil(t, r.ExpectedMin)
	require.NotNil(t, r.ExpectedMax)
	assert.Equal(t, 14820.0, r.ExpectedMin.Float64())
	assert.Equal(t, 15340.0, r.ExpectedMax.Float64())
	for _, bonus := range []string{"fixed bonus", "contractual bonus", "guaranteed bonus", "13th bonus + 15th bonus"} {
		assert.True(t, Calculate("9.6k + "+bonus, "", DefaultRules()).ReviewRequired, bonus)
	}
}

func TestCurrencyOnlyFromExplicitSalaryText(t *testing.T) {
	for raw, want := range map[string]string{
		"SGD12,000": "SGD", "270kUSD": "USD", "SGD 5000 / MYR 15000": "SGD",
		"MYR 8000 (SGD 2400)": "MYR", "PHP7.4": "", "20k": "", "14.4 lakhs": "INR",
		"RM 16k": "MYR", "GBP 8000": "GBP", "£8k": "GBP", "S$ 5000": "SGD", "20kSGD": "SGD",
	} {
		assert.Equal(t, want, Currency(raw), raw)
	}
	assert.Equal(t, 16000000.0, Calculate("Basic IDR 15.5mil nett, 16mil gross, THR bonus", "", DefaultRules()).Monthly.Float64())
}

// The owner's rule: a basic salary said as a range uses its higher figure,
// with a note, so a percentage expectation still works. A bonus or allowance
// range still needs one figure.
func TestACurrentSalaryRangeUsesItsHigherFigure(t *testing.T) {
	got := Calculate("RM 9500-10,000", "25-30%", DefaultRules())
	assert.False(t, got.ReviewRequired, "%v", got.Warnings)
	assert.Equal(t, 10000.0, got.Base.Float64())
	require.NotNil(t, got.ExpectedMin)
	require.NotNil(t, got.ExpectedMax)
	assert.Equal(t, 12500.0, got.ExpectedMin.Float64())
	assert.Equal(t, 13000.0, got.ExpectedMax.Float64())
	assert.Contains(t, got.Warnings, "Current salary given as a range (9,500–10,000): the higher figure is used.")
	assert.Equal(t, "MYR", got.CurrentCurrency)

	for raw, want := range map[string]float64{
		"9.5-10k":                       10000,
		"9.5k to 10k":                   10000,
		"RM 10,000 - 9,500":             10000, // said the other way round
		"16k-18k + 500 fixed allowance": 18500,
		"120k-132k per annum":           11000,
	} {
		got := Calculate(raw, "", DefaultRules())
		assert.False(t, got.ReviewRequired, "%s: %v", raw, got.Warnings)
		assert.Equal(t, want, got.Monthly.Float64(), raw)
	}
	for _, raw := range []string{"16k + 1.5-2 months contractual bonus", "10k + 300-500 fixed allowance", "2019-2024", "9-10000"} {
		assert.True(t, Calculate(raw, "", DefaultRules()).ReviewRequired, "%s: a bonus or allowance range, years, or far-apart ends need one figure", raw)
	}
}

// A bonus said as a range of months is not guaranteed: left out with a note, the salary read (1.200.1).
func TestBonusRangeIsExcluded(t *testing.T) {
	for _, raw := range []string{"RM 29,500  + 1-2 months bonuses", "29.5k + bonus 1 - 2 months"} {
		r := Calculate(raw, "", DefaultRules())
		assert.Equal(t, 29500.0, r.Monthly.Float64(), raw)
		assert.Len(t, r.Excluded, 1, raw)
		assert.Contains(t, r.Excluded[0], "bonus", raw)
		assert.Equal(t, []string{"A bonus given as a range of months is performance-based, so it is excluded."}, r.Warnings, raw)
	}
	for _, raw := range []string{"29.5k + 2-3 months guaranteed bonus", "29.5k + 500-800 allowance",
		// Called guaranteed or fixed after the bonus, a bonus in money, or a salary said with the bonus: asked, never left out.
		"29.5k + 1-2 months bonus guaranteed", "rm 20k + bonus 2-3 months fixed", "16k + bonus RM 2000-3000",
		"25k-30k inclusive of bonus", "RM 29,500 with 1-2 months bonus"} {
		r := Calculate(raw, "", DefaultRules())
		assert.Contains(t, r.Warnings, "Choose one fixed salary or guaranteed bonus figure, not a range.", raw)
		assert.Empty(t, r.Excluded, raw)
		assert.True(t, r.ReviewRequired, raw)
	}
}
