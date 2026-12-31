package salary

import (
	"slices"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Pay joined with "&" or "and" was asked about, and the salary had no figure
// at all (1.308.1).
func TestPayJoinedWithAndIsAddedUp(t *testing.T) {
	for raw, want := range map[string]struct {
		monthly float64
		shown   string
	}{
		"RM 8,000 & RM 500 allowance":                   {8500, "RM 8,000 + RM 500 fixed allowance per month"},
		"RM 8,000 and RM 500 allowance":                 {8500, "RM 8,000 + RM 500 fixed allowance per month"},
		"RM 8,000 dan RM 500 allowance":                 {8500, "RM 8,000 + RM 500 fixed allowance per month"},
		"RM8000&500 allowance":                          {8500, "RM 8,000 + RM 500 fixed allowance per month"},
		"8k & 500 car allowance & 300 phone":            {8800, "RM 8,000 + RM 500 fixed car allowance + RM 300 fixed phone per month"},
		"RM 8,000 & RM 500 travel & meal allowance":     {8500, "RM 8,000 + RM 500 fixed travel & meal allowance per month"},
		"RM 8,000 & RM 500 car & phone allowance":       {8500, "RM 8,000 + RM 500 fixed car & phone allowance per month"},
		"RM 8,000 & RM 300 performance allowance":       {8000, "RM 8,000 per month + RM 300 performance allowance"},
		"Total RM 8,500, RM 8,000 & RM 500 allowance":   {8500, "RM 8,000 + RM 500 fixed allowance per month (total RM 8,500)"},
		"RM 8,000 & R&D allowance RM 500":               {8500, "RM 8,000 per month + R&D allowance RM 500"},
		"RM 8,000 & RM 500 allowance & RM 300 phone":    {8800, "RM 8,000 + RM 500 fixed allowance + RM 300 fixed phone per month"},
		"RM 8,000 + RM 300 phone & RM 500 transport":    {8800, "RM 8,000 + RM 300 fixed phone + RM 500 fixed transport per month"},
		"RM 8,000 & RM 500 allowance,RM 300 phone":      {8800, "RM 8,000 + RM 500 fixed allowance,RM 300 phone per month"},
		"RM 12,000 & RM 1,500fixed allowance & 13% EPF": {13500, "RM 12,000 + RM 1,500 fixed allowance per month + 13% EPF"},
		"8k&AWS":                                          {8667, "RM 8,000 per month + 13th month fixed/contractual bonus"},
		"RM 8,000 & AWS":                                  {8667, "RM 8,000 per month + 13th month fixed/contractual bonus"},
		"8k and 13th month":                               {8667, "RM 8,000 per month + 13th month fixed/contractual bonus"},
		"RM 8,000 & RM 500 allowance and AWS":             {9167, "RM 8,000 + RM 500 fixed allowance per month + 13th month fixed/contractual bonus"},
		"RM 8,000 & 2 months bonus":                       {8000, "RM 8,000 per month + 2 months of performance bonus"},
		"RM 8,000 and medical claims":                     {8000, "RM 8,000 per month + medical claims"},
		"RM 8,000 and no bonus":                           {8000, "RM 8,000 per month + no bonus"},
		"8k-10k & 500 allowance":                          {10500, "8k-10k + RM 500 fixed allowance per month"},
		"RM 96,000 per annum & RM 6,000 allowance a year": {8500, "RM 96,000 per annum + RM 6,000 fixed allowance a year"},
		"RM 8,000 per month & RM 500 allowance per month": {8500, "RM 8,000 + RM 500 fixed allowance per month"},
		"RM 8,000 & RM 500 allowance = RM 8,500":          {8500, "RM 8,000 + RM 500 fixed allowance per month = RM 8,500"},
	} {
		r := Calculate(raw, "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", raw, r.Warnings)
		assert.Equal(t, want.monthly, r.Monthly.Float64(), raw)
		assert.Equal(t, want.shown, FormatBreakdown(raw, "MYR", "month"), raw)
	}
}

// Whatever the sum, the bonus and the way it is joined, it reads as with a +.
func TestAJoinReadsLikeAPlus(t *testing.T) {
	bases := []string{"RM 8,000", "8k", "RM8000", "Basic RM 8,000", "RM 8,000 nett", "RM 8,000 per month", "SGD 5,500", "9.5k", "8k-10k", "M&E engineer RM 8,000", "Rp 25.000.000"}
	allowances := []string{"RM 500 allowance", "500 transport allowance", "RM 500 travel and meal allowance", "RM 500 (travel & meal)", "RM 1,500fixed allowance",
		"allowance of RM 500", "RM 300 home office allowance", "RM 300 phone per month", "another 250 parking"}
	others := []string{"2 months bonus", "bonus 2 months", "AWS", "1 month AWS", "13th month", "13 months guaranteed", "13% EPF", "commission", "performance bonus", "medical claim", "no AWS",
		"up to 3 months performance bonus", "RM 5,000 annual bonus", "2 months contractual bonus"}
	compared := 0
	same := func(with, plus string) {
		t.Helper()
		compared++
		require.Equal(t, plus, componentPlus(with))
		assert.Equal(t, Calculate(plus, "", DefaultRules(), "MYR"), Calculate(with, "", DefaultRules(), "MYR"), with)
		assert.Equal(t, FormatBreakdown(plus, "MYR", "month"), FormatBreakdown(with, "MYR", "month"), with)
	}
	for _, base := range bases {
		for _, extra := range slices.Concat(allowances, others) {
			if strings.HasPrefix(base, "Rp") {
				extra = strings.ReplaceAll(strings.ReplaceAll(extra, "RM 1,500", "Rp 1.500.000"), "RM ", "Rp 1.000.")
			}
			same(base+" & "+extra, base+" + "+extra)
		}
	}
	same("RM 8,000 & RM 50 daily allowance", "RM 8,000 + RM 50 daily allowance") // asked, beside a salary of 8,000
	for join, plus := range map[string]string{" & ": " + ", "&": "+", " and ": " + ", " dan ": " + ", " AND ": " + ", "  &  ": "  +  "} {
		for _, extra := range slices.Concat(allowances, others) {
			same("RM 8,000"+join+extra, "RM 8,000"+plus+extra)
		}
		for _, more := range others {
			same("RM 8,000"+join+"RM 500 allowance"+join+more, "RM 8,000"+plus+"RM 500 allowance"+plus+more)
		}
	}
	assert.Greater(t, compared, 400)
}

// An allowance typed after a bonus or other pay that is left out went with it:
// RM 200 of "RM 8,000 + RSU 20k & RM 200 parking" was never counted.
func TestAnAllowanceJoinedToWhatIsLeftOutStillCounts(t *testing.T) {
	assert.Equal(t, 8200.0, Calculate("RM 8,000 + RSU 20k & allowance RM 200", "", DefaultRules(), "MYR").Monthly.Float64())
	for _, extra := range []string{"RSU 20k", "one-off RM 2,000", "RM 5,000 sign on bonus", "RM 1,000 commission", "commission", "performance bonus", "up to 3 months bonus", "13% EPF", "medical claim"} {
		r := Calculate("RM 8,000 + "+extra+" & RM 200 parking", "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", extra, r.Warnings)
		assert.Equal(t, 8200.0, r.Monthly.Float64(), extra)
		assert.Len(t, r.Excluded, 1, extra)
	}
	for _, extra := range []string{"AWS", "13th month", "1 month AWS"} {
		r := Calculate("RM 8,000 + "+extra+" & RM 200 parking", "", DefaultRules(), "MYR")
		assert.False(t, r.ReviewRequired, "%s: %v", extra, r.Warnings)
		assert.Equal(t, 8867.0, r.Monthly.Float64(), extra)
	}
	// The sum may be for both, or one of two salaries: as typed.
	for _, raw := range []string{"RM 8,000 + commission & allowance RM 500", "RM 8,000 + RSU 20k & RM 9,000 allowance", "RM 8,000 + performance bonus & parking"} {
		assert.Equal(t, raw, joined(raw), raw)
	}
}

// A guaranteed bonus joined to one that is not was left out with it: nothing
// of the AWS in "RM 8,000 + AWS & performance bonus" was counted.
func TestAGuaranteedBonusJoinedToAnotherStillCounts(t *testing.T) {
	for raw, plus := range map[string]string{
		"AWS & performance bonus":                    "AWS + performance bonus",
		"2 months AWS and variable bonus":            "2 months AWS + variable bonus",
		"13th month & variable bonus 1-2 months":     "13th month + variable bonus 1-2 months",
		"1 month contractual & performance bonus":    "1 month contractual + performance bonus",
		"2 months fixed bonus & 1 month variable":    "2 months fixed bonus + 1 month variable",
		"commission & AWS":                           "commission + AWS",
		"AWS & company bonus & medical claims":       "AWS + company bonus & medical claims",
		"AWS & 2 months fixed bonus":                 "AWS + 2 months fixed bonus", // 13 or 15 months: asked
		"AWS & RM 500 allowance & performance bonus": "AWS + RM 500 allowance + performance bonus",
	} {
		assert.Equal(t, "RM 8,000 + "+plus, joined("RM 8,000 & "+raw), raw)
		assert.Equal(t, Calculate("RM 8,000 + "+plus, "", DefaultRules(), "MYR"), Calculate("RM 8,000 + "+raw, "", DefaultRules(), "MYR"), raw)
	}
	r := Calculate("RM 8,000 + AWS & performance bonus", "", DefaultRules(), "MYR")
	assert.False(t, r.ReviewRequired, "%v", r.Warnings)
	assert.Equal(t, 8667.0, r.Monthly.Float64())
	assert.Equal(t, []string{"performance bonus"}, r.Excluded)
	// None is guaranteed, both are the same months, or more is said of them: as typed.
	for _, raw := range []string{
		"RM 8,000 + EPF & SOCSO", "RM 8,000 + commission & performance bonus", "RM 8,000 + 13th month & AWS", "RM 8,000 + contractual & performance bonus",
		"RM 8,000 + AWS & performance bonus both unconfirmed", "RM 8,000 + AWS & medical card",
		"RM 8,000 basic (13th month & bonus)",
	} {
		assert.Equal(t, raw, joined(raw), raw)
	}
}

// What comes with a salary without a sum took the salary with it: "RM 8,000 &
// housing provided" had no figure at all.
func TestWhatIsGivenWithoutASumLeavesTheSalary(t *testing.T) {
	for raw, plus := range map[string]string{
		"RM 8,000 & housing provided":          "RM 8,000 + housing provided",
		"8k and free parking":                  "8k + free parking",
		"RM 8,000 basic & petrol & parking":    "RM 8,000 basic + petrol & parking",
		"RM 8,000 per month & allowance":       "RM 8,000 per month + allowance",
		"RM 8,000 & travel claims":             "RM 8,000 + travel claims",
		"RM 8,000 & shift allowance":           "RM 8,000 + shift allowance",
		"RM 8,000 and overtime":                "RM 8,000 + overtime",
		"RM 8,000 & transport, RM 300 phone":   "RM 8,000 + transport, RM 300 phone",
		"RM 8,000 basic, RM 500 & petrol card": "RM 8,000 basic, RM 500 & petrol card", // the RM 500 is for it
		"RM 500 car & phone allowance":         "RM 500 car & phone allowance",
	} {
		assert.Equal(t, plus, joined(raw), raw)
	}
	r := Calculate("RM 8,000 & housing provided", "", DefaultRules(), "MYR")
	assert.Equal(t, 8000.0, r.Monthly.Float64())
	assert.Equal(t, []string{"A salary component could not be read."}, r.Warnings, "what it is worth is asked")
	assert.Equal(t, []string{"travel claims"}, Calculate("RM 8,000 & travel claims", "", DefaultRules(), "MYR").Excluded)
}

// Two salaries, words that say no pay, and an allowance that may be in the
// salary already stay as typed, and are asked about as before.
func TestAJoinThatMayMeanSomethingElseStaysAsTyped(t *testing.T) {
	for _, raw := range []string{
		"RM 8,000 & above", "8k and above, negotiable", "between RM 8,000 & RM 9,000", "RM 8,000 & RM 9,000", "RM 8,000 and RM 7,000 with allowance",
		"RM 500 travel & meal allowance", "R&D manager, RM 8,000", "RM 8,000, A&B bonus", "RM 8,000 T&Cs bonus", "RM 8,000 & 2 months notice", "RM 8,000 & RM 500", "RM 8,000 & RM 500 fixed",
		"RM 8,500 and RM 500 of it is travel", "RM 8,000 & 5 days travel allowance", "RM 8,000 & 2 travel allowances", "RM 8,000 & 2 phone allowance",
		"RM 8,000 incl transport & bonus", "RM 8,000 incl RM 300 phone & RM 500 allowance", "RM 8,000 without phone & RM 500 allowance",
		"RM 96,000 per annum & RM 500 allowance", "RM 8,000 & RM 500 allowance a week", "RM 8,000 & RM 9,000 allowance", "RM 500 transport & RM 8,000 basic",
		"RM 8,500, RM 8,000 & RM 500 allowance", "Total RM 8,500 & RM 500 allowance", "RM 8,000 & RM 500 allowance not included", "RM 8,000 & RM 500 allowance until June",
		"RM 8,000 & RM 500 allowance combined", "RM 8,000 & 30% allowance", "RM 8,000 & bonus not confirmed by the client", "13th month & RM 500 allowance", "RSU & RM 500 allowance",
		"RM 8,000 & RM 500 per working day phone allowance", "3 years experience & RM 500 allowance", "-RM 8,000 & RM 500 allowance", "13% EPF & RM 500 allowance",
	} {
		assert.Equal(t, raw, joined(raw), raw)
	}
	r := Calculate("RM 8,000 & RM 9,000", "", DefaultRules(), "MYR")
	assert.True(t, r.ReviewRequired)
	assert.False(t, r.HasCurrent, "which of the two is asked")
}

// A bonus typed after an expected salary is left beside it, as after a +.
func TestAnExpectedSalaryJoinedWithABonus(t *testing.T) {
	for _, raw := range []string{"RM 9,000 & 2 months bonus", "9k and bonus", "9k and above"} {
		r := Calculate("RM 8,000", raw, DefaultRules(), "MYR")
		require.NotNil(t, r.ExpectedMin, raw)
		assert.Equal(t, 9000.0, r.ExpectedMin.Float64(), raw)
		assert.False(t, r.ReviewRequired, raw)
	}
}
