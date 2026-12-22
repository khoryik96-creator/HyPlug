package salary

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestASalaryIsReadInAnyCurrencyByCodeSignOrName(t *testing.T) {
	for raw, want := range map[string]struct{ currency, month, shown string }{
		"15,000 swiss franc":       {"CHF", "15000", "CHF 15,000 per month"},
		"swiss francs 15,000":      {"CHF", "15000", "CHF 15,000 per month"},
		"CHF 15,000":               {"CHF", "15000", "CHF 15,000 per month"},
		"15k swiss francs":         {"CHF", "15000", "CHF 15,000 per month"},
		"JPY 500000":               {"JPY", "500000", "JPY 500,000 per month"},
		"500,000 yen":              {"JPY", "500000", "JPY 500,000 per month"},
		"5000 canadian dollars":    {"CAD", "5000", "CAD 5,000 per month"},
		"20,000 dirhams":           {"AED", "20000", "AED 20,000 per month"},
		"3,000,000 won":            {"KRW", "3000000", "KRW 3,000,000 per month"},
		"NT$ 80,000":               {"TWD", "80000", "TWD 80,000 per month"},
		"4000 us dollars":          {"USD", "4000", "USD 4,000 per month"},
		"4000 singapore dollars":   {"SGD", "4000", "SGD 4,000 per month"},
		"TRY 90,000":               {"TRY", "90000", "TRY 90,000 per month"},
		"8000 ringgit":             {"MYR", "8000", "RM 8,000 per month"},
		"12 LPA":                   {"INR", "100000", "INR 12 LPA"},
		"200,000 pakistani rupees": {"PKR", "200000", "PKR 200,000 per month"},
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

func TestACodeOrACountrysNameBeatsASignSeveralShare(t *testing.T) {
	for raw, want := range map[string]struct{ currency, month, shown string }{
		"¥30,000 RMB":                       {"CNY", "30000.00", "CNY 30,000 per month"},
		"¥30,000 CNY":                       {"CNY", "30000.00", "CNY 30,000 per month"},
		"¥30k yuan":                         {"CNY", "30000.00", "CNY 30,000 per month"},
		"¥500,000":                          {"JPY", "500000.00", "JPY 500,000 per month"},
		"20,000 riyals (QAR)":               {"QAR", "20000.00", "QAR 20,000 per month"},
		"30,000 rupees (PKR)":               {"PKR", "30000.00", "PKR 30,000 per month"},
		"40,000 pesos (MXN)":                {"MXN", "40000.00", "MXN 40,000 per month"},
		"20,000 pounds (EGP)":               {"EGP", "20000.00", "EGP 20,000 per month"},
		"2 lakh PKR":                        {"PKR", "200000.00", "PKR 2 lakh per month"},
		"2.5 lakh pakistani rupees a month": {"PKR", "250000.00", "PKR 2.50 lakh a month per month"},
		"1.5 lakh taka":                     {"BDT", "150000.00", "BDT 1.50 lakh per month"},
		"3 lakhs LKR":                       {"LKR", "300000.00", "LKR 3 lakhs per month"},
		"3 lakh nepali rupees":              {"NPR", "300000.00", "NPR 3 lakh per month"},
		"3 lakhs":                           {"INR", "300000.00", "INR 3 lakhs per month"},
	} {
		r := Calculate(raw, raw, DefaultRules(), "MYR")
		assert.Equal(t, want.currency, r.CurrentCurrency, raw)
		assert.Equal(t, want.currency, r.ExpectedCurrency, raw)
		assert.Equal(t, want.month, r.Monthly.String(), raw)
		assert.False(t, r.ReviewRequired, raw)
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	r := Calculate("¥30,000 + ¥2,000 allowance", "¥35,000 - ¥40,000", DefaultRules(), "CNY")
	assert.Equal(t, "CNY", r.CurrentCurrency, "the currency already chosen is kept when the sign fits it")
	assert.Equal(t, "CNY", r.ExpectedCurrency)
	assert.Equal(t, "32000.00", r.Monthly.String())
	assert.False(t, r.ReviewRequired, r.Warnings)
	assert.Equal(t, "CNY 30,000 per month", FormatBreakdown("¥30,000", "CNY", "month"))
	assert.Equal(t, "QAR", Calculate("20,000 riyals", "", DefaultRules(), "QAR").CurrentCurrency)
	assert.Equal(t, "GBP", Currency("£2,000 (EGP 120,000)"), "another figure's code is not this one's")
}

func TestACurrencyIsAskedOnlyWhenNothingSaysWhich(t *testing.T) {
	for _, c := range []struct{ current, expected, chosen, chosenExpected, wantCurrent, wantExpected string }{
		{"8,000 dollars", "9,000 dollars", "SGD", "", "SGD", "SGD"},
		{"SGD 8,000", "9,000 dollars", "MYR", "", "SGD", "SGD"},
		{"$8k", "9k dollars", "MYR", "", "USD", "USD"},
		{"$8,000 dollars", "", "MYR", "", "USD", ""},
		{"25,000 kroner", "30,000 kroner", "DKK", "MYR", "DKK", "DKK"},
		{"RM 8,000", "30,000 kroner", "MYR", "NOK", "MYR", "NOK"},
	} {
		r := Calculate(c.current, c.expected, DefaultRules(), c.chosen, c.chosenExpected)
		assert.False(t, r.ReviewRequired, "%s / %s: %v", c.current, c.expected, r.Warnings)
		assert.Equal(t, c.wantCurrent, r.CurrentCurrency, c.current)
		assert.Equal(t, c.wantExpected, r.ExpectedCurrency, c.expected)
	}
	for _, c := range [][2]string{{"RM 8,000", "9,000 dollars"}, {"8,000 dinars", ""}, {"RM 8,000 + 500 dollars allowance", ""}} {
		assert.True(t, Calculate(c[0], c[1], DefaultRules(), "MYR", "MYR").ReviewRequired, c)
	}
	assert.Equal(t, "SGD 8,000 per month", FormatBreakdown("8,000 dollars", "SGD", "month"))
}

func TestAFigureIsReadWithItsSignAndGroupsAsWritten(t *testing.T) {
	for raw, want := range map[string]struct{ currency, month, shown string }{
		"Rp25.000.000": {"IDR", "25000000.00", "IDR 25,000,000 per month"},
		"Rp25.000.000 + Rp2.000.000 tunjangan allowance": {"IDR", "27000000.00", "IDR 25,000,000 + IDR 2,000,000 fixed tunjangan allowance per month"},
		"Rp 25.000.000 + Rp500.000 meal allowance":       {"IDR", "25500000.00", "IDR 25,000,000 + IDR 500,000 fixed meal allowance per month"},
		"IDR25.000.000":                 {"IDR", "25000000.00", "IDR 25,000,000 per month"},
		"Rp25.000.000,00":               {"IDR", "25000000.00", "IDR 25,000,000 per month"},
		"Rp25.000.000, 2 months notice": {"IDR", "25000000.00", "IDR 25,000,000 per month, 2 months notice"},
		"Rs.50,000":                     {"INR", "50000.00", "INR 50,000 per month"},
		"CHF 9'500":                     {"CHF", "9500.00", "CHF 9,500 per month"},
		"CHF9’500":                      {"CHF", "9500.00", "CHF 9,500 per month"},
		"60,000 Kč":                     {"CZK", "60000.00", "CZK 60,000 per month"},
		"60 000 Kč":                     {"CZK", "60000.00", "CZK 60,000 per month"},
		"BHD 1,500":                     {"BHD", "1500.00", "BHD 1,500 per month"},
		"1,500 BHD":                     {"BHD", "1500.00", "BHD 1,500 per month"},
		"BHD 1.5k":                      {"BHD", "1500.00", "BHD 1,500 per month"},
		"currently BHD 1500":            {"BHD", "1500.00", "currently BHD 1500"},
		"MNT 2,500,000":                 {"MNT", "2500000.00", "MNT 2,500,000 per month"},
		"90,000 TRY":                    {"TRY", "90000.00", "TRY 90,000 per month"},
		"120,000 swiss francs a year":   {"CHF", "10000.00", "CHF 120,000 a year"},
		"120,000 CHF a year":            {"CHF", "10000.00", "CHF 120,000 a year"},
		"120,000 euros a year":          {"EUR", "10000.00", "EUR 120,000 a year"},
		"120,000€ a year":               {"EUR", "10000.00", "EUR 120,000 a year"},
		"120,000 ringgit gross a yr":    {"MYR", "10000.00", "RM 120,000 gross a yr"},
		"RM 8,000, 2 mnt notice":        {"MYR", "8000.00", "RM 8,000 per month, 2 mnt notice"},
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.Equal(t, want.currency, r.CurrentCurrency, raw)
		assert.Equal(t, want.month, r.Monthly.String(), raw)
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	r := Calculate("RM 8,000 + 1 mnt aws", "130,000 swiss francs a year", DefaultRules(), "MYR")
	assert.Equal(t, "8667.00", r.Monthly.String(), "a month, not Mongolia's money")
	assert.Equal(t, "10833.00", r.ExpectedMin.String())
	assert.False(t, r.ReviewRequired, r.Warnings)
	assert.Equal(t, "BHD", Calculate("", "BHD 1,500 - BHD 2,000", DefaultRules()).ExpectedCurrency)
	for _, raw := range []string{"CONTOH BHD 8000", "8000 at Northwind Trading Sdn Bhd"} {
		assert.Equal(t, "MYR", Calculate(raw, "", DefaultRules(), "MYR").CurrentCurrency, raw)
	}
}

func TestThePartsAfterTheBasicSalaryAreShownInItsCurrency(t *testing.T) {
	for in, want := range map[string]string{
		"200k pakistani rupees + 20k rupees allowance": "PKR 200,000 + PKR 20,000 fixed allowance per month",
		"SGD 16k + 400 allowance":                      "SGD 16,000 + SGD 400 fixed allowance per month",
		"SGD 16,000 + 400 allowance, 2 months notice":  "SGD 16,000 per month + SGD 400 fixed allowance, 2 months notice",
		"SGD 16k + RM 400 allowance":                   "SGD 16,000 + RM 400 fixed allowance per month",
	} {
		assert.Equal(t, want, FormatBreakdown(in, "MYR", "month"), in)
	}
}

func TestWontIsNotKoreanWon(t *testing.T) {
	for raw, want := range map[string]struct{ currency, month, shown string }{
		"9k won't go lower":                    {"MYR", "9000.00", "RM 9,000 won't go lower per month"},
		"9,000 won’t accept below":             {"MYR", "9000.00", "RM 9,000 won’t accept below per month"},
		"$9k won't go lower":                   {"USD", "9000.00", "USD 9,000 won't go lower per month"},
		"RM 8,000 + 400 won't include parking": {"MYR", "8400.00", "RM 8,000 + RM 400 fixed won't include parking per month"},
		"3,000,000 won":                        {"KRW", "3000000.00", "KRW 3,000,000 per month"},
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.Equal(t, want.currency, r.CurrentCurrency, raw)
		assert.Equal(t, want.month, r.Monthly.String(), raw)
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	assert.Empty(t, Calculate("RM 8,000", "min 9k won't take less", DefaultRules(), "MYR").ExpectedCurrency)
}

func TestAYearThatIsNotHowItIsPaidLeavesTheMonthlyFigure(t *testing.T) {
	for raw, month := range map[string]string{
		"last drawn RM 8k a yr ago":              "8000.00",
		"8,000 ringgit a year ago":               "8000.00",
		"RM 8,000 basic salary a year ago":       "8000.00",
		"8,000 RM a year contract":               "8000.00",
		"SGD 5,000 basic salary a year contract": "5000.00",
		"RM 8k every yr increment":               "8000.00",
		"96,000 RM a year":                       "8000.00",
		"96k total package a year, contract":     "8000.00",
		"96,000 ringgit a year fixed":            "8000.00",
	} {
		assert.Equal(t, month, Calculate(raw, "", DefaultRules(), "MYR").Monthly.String(), raw)
	}
}
