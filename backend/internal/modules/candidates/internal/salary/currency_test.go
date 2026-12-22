package salary

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestASalaryIsReadInAnyCurrencyByCodeSignOrName(t *testing.T) {
	for raw, want := range map[string]struct{ currency, month, shown string }{
		"15,000 swiss franc":        {"CHF", "15000", "CHF 15,000 per month"},
		"swiss francs 15,000":       {"CHF", "15000", "CHF 15,000 per month"},
		"CHF 15,000":                {"CHF", "15000", "CHF 15,000 per month"},
		"15k swiss francs":          {"CHF", "15000", "CHF 15,000 per month"},
		"JPY 500000":                {"JPY", "500000", "JPY 500,000 per month"},
		"500,000 yen":               {"JPY", "500000", "JPY 500,000 per month"},
		"5000 canadian dollars":     {"CAD", "5000", "CAD 5,000 per month"},
		"20,000 dirhams":            {"AED", "20000", "AED 20,000 per month"},
		"3,000,000 won":             {"KRW", "3000000", "KRW 3,000,000 per month"},
		"NT$ 80,000":                {"TWD", "80000", "TWD 80,000 per month"},
		"4000 us dollars":           {"USD", "4000", "USD 4,000 per month"},
		"4000 singapore dollars":    {"SGD", "4000", "SGD 4,000 per month"},
		"TRY 90,000":                {"TRY", "90000", "TRY 90,000 per month"},
		"8000 ringgit":              {"MYR", "8000", "RM 8,000 per month"},
		"12 LPA":                    {"INR", "100000", "INR 12 LPA"},
		"200,000 pakistani rupees":  {"PKR", "200000", "PKR 200,000 per month"},
	} {
		r := Calculate(raw, raw, DefaultRules(), "MYR")
		assert.Equal(t, want.currency, r.CurrentCurrency, raw)
		assert.Equal(t, want.currency, r.ExpectedCurrency, raw)
		if assert.NotNil(t, r.Monthly, raw) {
			assert.Equal(t, want.month, r.Monthly.String()[:len(want.month)], raw)
		}
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
}

func TestARangeKeepsItsCurrencyOnBothSides(t *testing.T) {
	for _, raw := range []string{"CHF 9,000 - CHF 10,000", "9k-10k CHF", "CHF 9k to 10k"} {
		r := Calculate("", raw, DefaultRules(), "MYR")
		assert.Equal(t, "CHF", r.ExpectedCurrency, raw)
		assert.NotNil(t, r.ExpectedMin, raw)
		assert.NotNil(t, r.ExpectedMax, raw)
	}
}

func TestAMoneyWordSeveralCountriesUseIsAskedAbout(t *testing.T) {
	for _, raw := range []string{"25,000 kroner", "5,000 dollars"} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, raw)
	}
}

func TestWordsThatOnlyLookLikeACurrencyAreNotOne(t *testing.T) {
	for _, raw := range []string{"15k try to get 18k", "Contoh Sdn Bhd 8000", "PHP7.4", "won award 8000"} {
		assert.Empty(t, Currency(raw), raw)
	}
}
