package salary

import (
	"math/big"
	"testing"

	"github.com/stretchr/testify/assert"
)

const addsUpAsk = "The total typed is not what its parts add up to: check the figures."

// A total typed beside its parts was added to them once more: RM 17,000 of
// "RM 8,000 + RM 500 allowance, total RM 8,500", and nothing said so (1.308.1).
func TestATotalIsNotAddedToItsParts(t *testing.T) {
	for raw, want := range map[string]struct {
		monthly float64
		shown   string
	}{
		"RM 8,000 + RM 500 allowance, total RM 8,500":                     {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 8,500)"},
		"RM 8,000 + RM 500 allowance = RM 8,500":                          {8500, "RM 8,000 + RM 500 fixed allowance per month = RM 8,500"},
		"RM 8,000 + RM 500 allowance total 8.5k":                          {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 8,500)"},
		"RM 8,000 + RM 500 allowance (total RM 8,500)":                    {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 8,500)"},
		"RM 8,000 + RM 500 allowance (RM 8,500 in total)":                 {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 8,500)"},
		"RM 8,000 + RM 500 allowance\nTotal: RM 8,500":                    {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 8,500)"},
		"Total package RM 8,500, RM 8,000 basic + RM 500 allowance":       {8500, "RM 8,000 basic + RM 500 fixed allowance per month (total package RM 8,500)"},
		"RM 8,000 + RM 500 allowance, total RM 102,000 per annum":         {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 102,000 per annum)"},
		"RM 8,000 + AWS = RM 104,000 a year":                              {8667, "RM 8,000 per month + 13th month fixed/contractual bonus = RM 104,000 a year"},
		"RM 8,000 + RM 500 allowance + AWS, total RM 9,170":               {9167, "RM 8,000 + RM 500 fixed allowance per month + 13th month fixed/contractual bonus (total RM 9,170)"},
		"RM 3,000 + RM 2,000 = RM 5,000":                                  {5000, "RM 3,000 + RM 2,000 per month = RM 5,000"},
		"RM 8,000 + RM 500 allowance + performance bonus, total RM 9,999": {8500, "RM 8,000 + RM 500 fixed allowance per month + performance bonus (total RM 9,999)"},
		"RM 8,000 + RM 500 allowance, total package = RM 8,500":           {8500, "RM 8,000 + RM 500 fixed allowance per month (total package RM 8,500)"},
		"RM 8,000 + RM 500 allowance + AWS, total RM 8,500":               {9167, "RM 8,000 + RM 500 fixed allowance per month + 13th month fixed/contractual bonus (total RM 8,500)"},
		"RM 8,000 + total bonus RM 10,000":                                {8000, "RM 8,000 per month + total bonus RM 10,000"},
		// what the monthly pay comes to in a year
		"RM 8,000 per month, RM 96,000 per annum":     {8000, "RM 8,000 per month (RM 96,000 per annum)"},
		"RM 8,000 (RM 96,000 p.a.)":                   {8000, "RM 8,000 per month (RM 96,000 p.a.)"},
		"RM 96,000 per annum, RM 8,000 per month":     {8000, "RM 8,000 per month (RM 96,000 per annum)"},
		"RM 8,000 + AWS, RM 104,000 per annum":        {8667, "RM 8,000 per month + 13th month fixed/contractual bonus (RM 104,000 per annum)"},
		"RM 8,000, 2 months bonus, RM 112,000 a year": {8000, "RM 8,000 per month + 2 months of performance bonus (RM 112,000 a year)"},
		// no other salary beside it: the total is the salary
		"Total RM 8,500":                    {8500, "Total RM 8,500"},
		"Total RM 8,500 + RM 500 allowance": {9000, "Total RM 8,500 + RM 500 fixed allowance per month"},
		"RM 96,000 per annum + RM 500":      {8500, "RM 96,000 per annum + RM 500"},
		"RM 8,000 + RM 6,000 a year":        {8500, "RM 8,000 per month + RM 6,000 a year"},
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, want.monthly, r.Monthly.Float64(), raw)
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
}

func TestATotalThatDoesNotAddUpIsAsked(t *testing.T) {
	for raw, monthly := range map[string]float64{
		"RM 8,000 + RM 500 allowance, total RM 9,000":     8500,
		"RM 8,000 basic, total RM 8,500":                  8000,
		"RM 8,000 basic, total RM 8,500, 2 months notice": 8000,
		"RM 8,000 = RM 100,000 per annum":                 8000,
		"RM 8,000 a month, RM 120,000 a year":             8000,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, raw)
		assert.Equal(t, []string{addsUpAsk}, r.Warnings, raw)
		assert.Equal(t, monthly, r.Monthly.Float64(), raw)
	}
	// A number of months, two sums, a part in brackets: no total, so asked as before.
	for raw, monthly := range map[string]float64{
		"RM 8,000 + AWS, total 13 months":                         8667,
		"RM 8,000 + RM 500 allowance, total RM 8,500 or RM 9,000": 8500,
		"RM 8,000 (RM 7,500 nett), total RM 8,500":                0,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, raw)
		assert.NotContains(t, r.Warnings, addsUpAsk, raw)
		assert.Equal(t, monthly, r.Monthly.Float64(), raw)
	}
	// Company rules that leave something out: a total need not agree.
	for _, rules := range []Rules{{Allowances: false, Bonus: true}, {Allowances: true, Bonus: false}} {
		r := Calculate("RM 8,000 + RM 500 allowance, total RM 9,000", "", rules, "MYR")
		assert.False(t, r.ReviewRequired, "%v %v", rules, r.Warnings)
	}
	// Other money, a sum of a sum: still one part with two figures, as before.
	for _, raw := range []string{"SGD 5,000 = RM 17,000", "SGD 5,000 (RM 17,000)", "RM 8,000 x 13 months = RM 104,000", "RM 8,000 (basic RM 7,500)"} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, raw)
		assert.False(t, r.HasCurrent, raw)
	}
}

// Two salaries in one box were added up: RM 17,000 of "RM 8,000 nett, RM 9,000
// gross", and nothing said so (1.308.1).
func TestASecondSalaryIsAsked(t *testing.T) {
	for raw, want := range map[string]float64{
		"current RM 8,000, expected RM 9,000":           8000,
		"expected RM 9,000, current RM 8,000":           8000,
		"RM 7,000 before, RM 8,000 now":                 8000,
		"RM 8,000 before tax, RM 7,000 after tax":       8000,
		"previous RM 8,000, expected RM 9,000":          8000,
		"RM 8,000, expecting RM 9,000":                  8000,
		"RM 8,000 + expecting RM 9,000":                 8000,
		"RM 8,000, previous RM 3,500":                   8000,
		"RM 8,000, last drawn RM 7,500":                 8000,
		"RM 8,000, offer RM 9,500 from another company": 8000,
		"RM 8,000 nett, RM 9,000 gross":                 8000,
		"RM 8,000 basic + RM 9,000 gross":               8000,
		"Basic RM 8,000\nGross RM 9,000":                8000,
		"RM 8,000, RM 7,000":                            8000,
		"RM 8,000, RM 4,000 in my old company":          8000,
		"RM 8,000 basic, RM 9,000 fixed":                8000,
		"Package RM 120k, base RM 8k":                   8000,
		"RM 8,500, RM 8,000 + RM 500 allowance":         9000, // the allowance is added to the first
		"RM 8,000 + RM 500 allowance, RM 9,000 gross":   8500,
		"RM 8,000, asking 9,000":                        8000,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.True(t, r.ReviewRequired, raw)
		assert.Equal(t, []string{secondSalary}, r.Warnings, raw)
		assert.Equal(t, want, r.Monthly.Float64(), raw)
	}
}

// What is typed as a part of the salary is still added to it.
func TestAPartOfTheSalaryIsNoSecondOne(t *testing.T) {
	for raw, want := range map[string]float64{
		"RM 3,000 + RM 2,000":                                      5000, // a + says it is on top
		"RM 5,000 + RM 3,000 basic":                                8000,
		"RM 3,000, RM 2,000 fixed":                                 5000,
		"RM 3,000 + RM 3,500 fixed":                                6500,
		"RM 8,000, expected RM 8,000":                              8000, // the same
		"RM 3,000, RM 2,000 allowance":                             5000,
		"RM 3,000, RM 3,500 fixed transport allowance":             6500,
		"RM 8,000, RM 500":                                         8500,
		"RM 8,000, RM 500 laundry":                                 8500,
		"RM 8,000 + RM 1,000 COLA":                                 9000,
		"RM 8,000 + RM 1,500 acting pay":                           9500,
		"RM 8,000 + RM 500 nett":                                   8500,
		"last drawn RM 8,000 + RM 500":                             8500,
		"RM 8,000 basic, RM 1,000 fixed allowance, RM 9,000 gross": 9000, // the sum of the two
		"Basic 8k, allowance 1.2k, gross 9.2k":                     9200,
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, want, r.Monthly.Float64(), raw)
	}
}

func TestAYearsFigureOfTheMonthlyPay(t *testing.T) {
	month := big.NewRat(8333, 1)
	for part, want := range map[string]bool{
		"RM 99,996 a year":        true,
		"RM 100,000 per annum":    true,
		"RM 99,900 per annum":     true, // but for rounding
		"RM 96,000 per annum":     false,
		"RM 199,000 per annum":    true, // with what else is paid
		"RM 201,000 per annum":    false,
		"RM 100,000":              false, // not said for a year
		"RM 100,000 bonus a year": false,
	} {
		assert.Equal(t, want, isYearOf(part, month), part)
	}
	assert.False(t, isYearOf("RM 100,000 a year", nil), "no monthly pay beside it")
}
