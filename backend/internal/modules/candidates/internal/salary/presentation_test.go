package salary

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFormatBreakdownForEmail(t *testing.T) {
	for _, tc := range []struct{ raw, currency, period, want string }{
		{"12.345678k", "MYR", "month", "RM 12,345.678 per month"},
		{"", "MYR", "month", ""},
		{"12k + 2 months fixed bonus", "MYR", "month", "RM 12,000 per month + 2 months fixed/contractual bonus"},
		{"12k + 13.5 bonus", "MYR", "month", "RM 12,000 per month + 13.5 bonus (component needs review)"},
		{"12,34 + 400 allowance", "MYR", "month", "12,34 (amount needs review) + RM 400 fixed allowance per month"},
		{"12", "MYR", "month", "RM 12 per month"},
		{"12k + 3200 alowance + 13.5 months total + perf bonus + epf13%", "MYR", "month", "RM 12,000 + RM 3,200 fixed allowance per month + 13.5th month fixed/contractual bonus + performance bonus + 13% EPF"},
		{"16k monthly + 400 allowance + AWS + 3 months performance + 16% epf", "MYR", "month", "RM 16,000 + RM 400 fixed allowance per month + 13th month fixed/contractual bonus + 3 months of performance bonus + 16% EPF"},
		{"12.5k + 450.50 fixed allowance + 14th bonus", "SGD", "month", "SGD 12,500 + SGD 450.50 fixed allowance per month + 14th month fixed/contractual bonus"},
		{"120k per year + 400 allowance", "MYR", "month", "RM 120,000 per year + RM 400 fixed allowance"},
		{"12k + 200 shift allowance + 2 months variable bonus", "MYR", "month", "RM 12,000 + RM 200 shift allowance per month + 2 months of performance bonus"},
		{"12k + SGD 400 allowance", "MYR", "month", "RM 12,000 + SGD 400 fixed allowance per month"},
		{"12k + 13.5 + epf13", "MYR", "month", "RM 12,000 per month + 13.5 (component needs review) + EPF 13 (unit not specified)"},
		// "per month" belongs to an amount; wording without one stays as written.
		{"personal loan deducted", "MYR", "month", "personal loan deducted"},
		{"contract role, permanent later", "MYR", "month", "contract role, permanent later"},
		{"16% EPF", "MYR", "month", "16% EPF"},
		{"RM 12,000 + RM 3,200 fixed allowance per month + 13.5th month fixed/contractual bonus + performance bonus + 13% EPF", "MYR", "month", "RM 12,000 + RM 3,200 fixed allowance per month + 13.5th month fixed/contractual bonus + performance bonus + 13% EPF"},
		// 1.129.0: one way of writing it whatever was typed.
		{"RM 9,000, RM 400 allowance", "MYR", "month", "RM 9,000 + RM 400 fixed allowance per month"},
		{"9000, 400 allowance, 1 month bonus", "MYR", "month", "RM 9,000 + RM 400 fixed allowance per month + 1 month of performance bonus"},
		{"9k + 2 months bonus", "MYR", "month", "RM 9,000 per month + 2 months of performance bonus"},
		{"9k + 1 month fixed bonus", "MYR", "month", "RM 9,000 per month + 1 month fixed/contractual bonus"},
		{"RM350 per day", "MYR", "day", "RM 350 per day"},
		// Review of 1.129.0: a component without a figure is a part too; one included in another is not added.
		{"RM 9,000, performance bonus", "MYR", "month", "RM 9,000 per month + performance bonus"},
	} {
		got := FormatBreakdown(tc.raw, tc.currency, tc.period)
		assert.Equal(t, tc.want, got, tc.raw)
	}
}

func TestAPartIncludedInAnotherIsNotAdded(t *testing.T) {
	got := FormatBreakdown("RM 9,000, inclusive of 2,000 allowance", "MYR", "month")
	assert.NotContains(t, got, "+", "included in the 9,000, not on top of it: %s", got)
}

// Review of 1.136.0: a remark after a comma is not a pay item because it has a figure.
// Review of 1.136.1: "per month" goes after the amount and the words typed
// with it, before the remark, and a period typed with the amount is not added
// again.
func TestARemarkWithAFigureIsNotAdded(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 8,000, 2 months notice":            "RM 8,000 per month, 2 months notice",
		"RM 12,000, last drawn Dec 2024":       "RM 12,000 per month, last drawn Dec 2024",
		"RM 9,000, 3 years experience":         "RM 9,000 per month, 3 years experience",
		"RM9k, 30 days notice":                 "RM 9,000 per month, 30 days notice",
		"S$7,000, notice 1 month":              "SGD 7,000 per month, notice 1 month",
		"RM 8,000 (basic), 2 months notice":    "RM 8,000 (basic) per month, 2 months notice",
		"RM 8,000, 2 months notice, AWS":       "RM 8,000 per month, 2 months notice, AWS",
		"RM 8,000, 2 months notice\n  ":        "RM 8,000 per month, 2 months notice",
		"RM 8,000 per month, 2 months notice":  "RM 8,000 per month, 2 months notice",
		"RM 8,000/mth, 2 months notice":        "RM 8,000/mth, 2 months notice",
		"RM 8,000 p.m., 2 months notice":       "RM 8,000 p.m., 2 months notice",
		"RM 8,000, per month, 2 months notice": "RM 8,000, per month, 2 months notice",
		"RM 8,000, 2 months notice, a month":   "RM 8,000, 2 months notice, a month",
		"RM 8,000, a month":                    "RM 8,000, a month",
		// As before 1.136.1.
		"RM 9,000, RM 400":             "RM 9,000 + RM 400 per month",
		"9000, 400 transport":          "RM 9,000 + RM 400 fixed transport per month",
		"RM 12,000, 13.5 months total": "RM 12,000 per month + 13.5th month fixed/contractual bonus",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	assert.Equal(t, "RM 8,000, monthly", FormatBreakdown("RM 8,000, monthly", "MYR", "year"), "the period typed is kept")
}

// Review of the 1.136.1 fixes: "per month" goes after the words typed with
// the base amount, before its first remark or next item, never between them:
// a unit ("lakhs", "juta", "bn") or a currency name stays with its figure, and
// a period the calculator does not read ("per hr") stays with its amount, as
// on a line without the remark; a yearly one ("a year", "per yr", 1.144.0) is
// not followed by "per month".
func TestPerMonthComesAfterTheWordsTypedWithTheAmount(t *testing.T) {
	for raw, want := range map[string]string{
		"INR 12 lakhs, 2 months notice":               "INR 12 lakhs per month, 2 months notice",
		"INR 1.5 lakh, 30 days notice":                "INR 1.50 lakh per month, 30 days notice",
		"INR 2 cr, negotiable":                        "INR 2 cr per month, negotiable",
		"INR 12 L, 2 months notice":                   "INR 12 L per month, 2 months notice",
		"INR 18 lakh CTC, 60 days notice":             "INR 18 lakh CTC per month, 60 days notice",
		"INR 12 lakhs + 10% variable, 60 days notice": "INR 12 lakhs per month + 10% variable, 60 days notice",
		"IDR 15 juta, 2 months notice":                "IDR 15 juta per month, 2 months notice",
		"IDR 15 juta, 1 month notice":                 "IDR 15 juta per month, 1 month notice",
		"RM 8 thousand, 2 months notice":              "RM 8 thousand per month, 2 months notice",
		"USD 1.2 bn, negotiable":                      "USD 1.20 bn per month, negotiable",
		"RM 8,000 ringgit, 2 months notice":           "RM 8,000 ringgit per month, 2 months notice",
		"PHP 50,000 pesos, 1 month notice":            "PHP 50,000 pesos per month, 1 month notice",
		"RM 120k a year, 2 months notice":             "RM 120,000 a year, 2 months notice",
		"RM 25 per hr, negotiable":                    "RM 25 per hr per month, negotiable",
		"RM 96,000 p.a, 2 months notice":              "RM 96,000 p.a, 2 months notice",
		"SGD 120k per yr, 2 months notice":            "SGD 120,000 per yr, 2 months notice",
		"RM 96k P.A, negotiable":                      "RM 96,000 P.A, negotiable",
		"RM 25 per hr + OT, negotiable":               "RM 25 per hr per month + OT, negotiable",
		"RM 600 per wk, negotiable":                   "RM 600 per wk per month, negotiable",
		"RM 3,000 every two weeks, negotiable":        "RM 3,000 every two weeks per month, negotiable",
		"RM 8,000 (basic, nett), 2 months notice":     "RM 8,000 (basic, nett) per month, 2 months notice",
		"RM 8,000 basic,, 2 months notice":            "RM 8,000 basic per month,, 2 months notice",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	for _, base := range []string{"RM 120k a year", "RM 25 per hr", "INR 12 lakhs", "IDR 15 juta", "USD 1.2 bn"} {
		assert.Equal(t, FormatBreakdown(base, "MYR", "month")+", 2 months notice", FormatBreakdown(base+", 2 months notice", "MYR", "month"), base)
	}
}

// Review of 1.136.1: on a line with a remark, the base is kept as typed: it
// is not lost or labelled "fixed", and an item is not misread with the remark
// after it ("AWS, 2 months notice" as a 14th month).
func TestPayBeforeARemarkIsKept(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 8,000, 14 months bonus, 2 months notice":               "RM 8,000 per month, 14 months bonus, 2 months notice",
		"RM 8,000, 14 months bonus, negotiable":                    "RM 8,000 per month, 14 months bonus, negotiable",
		"RM 8,000, 13th month, 2 months notice":                    "RM 8,000 per month, 13th month, 2 months notice",
		"RM 8,000 + AWS, 2 months notice":                          "RM 8,000 per month + AWS, 2 months notice",
		"RM 8,000 + RM 400 allowance + AWS, 2 months notice":       "RM 8,000 per month + RM 400 fixed allowance + AWS, 2 months notice",
		"RM 8,000 + RM 400 allowance, 2 months notice":             "RM 8,000 per month + RM 400 fixed allowance, 2 months notice",
		"RM 8,000, RM 400 allowance, 1 month notice":               "RM 8,000 per month, RM 400 allowance, 1 month notice",
		"RM 8,000, 14 months bonus, 2 months notice\nRM 400 bonus": "RM 8,000 per month, 14 months bonus, 2 months notice + RM 400 bonus",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	for raw, want := range map[string]string{
		"RM 96,000, 14 months bonus, 2 months notice": "RM 96,000, 14 months bonus, 2 months notice",
		"RM 96,000 + AWS, 2 months notice":            "RM 96,000 + AWS, 2 months notice",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "year"), raw)
	}
	// The breakdown no longer says 14 months where the calculator counts 13.
	assert.InDelta(t, 13, Calculate("RM 8,000 + AWS, 2 months notice", "", DefaultRules()).AnnualMonths, 0)
}

// Review of the 1.136.1 fixes: a line that says another period anywhere, a
// remark with a later line, a range, or a remark before the amount reads as
// before 1.136.1.
func TestOtherRemarksReadAsBefore(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 96,000, per annum":                        "RM 96,000, per annum",
		"RM 96k, per annum":                           "RM 96,000, per annum",
		"RM 500, daily":                               "RM 500, daily",
		"RM 8,000, per month":                         "RM 8,000, per month",
		"RM 8,000, nett per month":                    "RM 8,000, nett per month",
		"RM 96,000, per annum, 2 months notice":       "RM 96,000, per annum, 2 months notice",
		"RM 96,000 per annum, 2 months notice":        "RM 96,000 per annum, 2 months notice",
		"RM 120,000 per year, 2 months notice":        "RM 120,000 per year, 2 months notice",
		"RM 96,000, 2 months notice, per annum":       "RM 96,000, 2 months notice, per annum",
		"RM 8,000, OT RM 20 per hour, 1 month notice": "RM 8,000, OT RM 20 per hour, 1 month notice",
		"RM 2,500 per month, OT, hourly":              "RM 2,500 per month, OT, hourly",
		"RM 8,000, annual leave 14 days":              "RM 8,000 per month, annual leave 14 days",
		"RM 8,000, annual increment 5%":               "RM 8,000 per month, annual increment 5%",
		"RM 8,000, 2 months notice per month":         "RM 8,000, 2 months notice per month",
		"RM 8,000, 2 months notice\nRM 400 allowance": "RM 8,000, 2 months notice + RM 400 fixed allowance per month",
		"RM 8,000 - 9,000, negotiable":                "RM 8,000 - 9,000, negotiable per month",
		"negotiable, RM 8,000":                        "negotiable, RM 8,000",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	assert.Equal(t, "RM 96,000, 2 months notice", FormatBreakdown("RM 96,000, 2 months notice", "MYR", "year"))
}

// Review of the 1.136.0 fix: every part the calculator reads as pay is still
// joined with +, so the line does not fall back to the raw text.
func TestCommaPartsTheCalculatorReadsAreJoined(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 16,000, RM 400 allowance, AWS, 3 months performance, 16% EPF": "RM 16,000 + RM 400 fixed allowance per month + 13th month fixed/contractual bonus + 3 months of performance bonus + 16% EPF",
		"RM 8,000, 500 fixed":               "RM 8,000 + RM 500 fixed per month",
		"RM 8,000, 500 guaranteed":          "RM 8,000 + RM 500 guaranteed per month",
		"RM 12,000, 200 shift, 1 month AWS": "RM 12,000 + RM 200 shift per month + 1 month fixed/contractual bonus",
		"RM 9,000, 2 months variable":       "RM 9,000 per month + 2 months variable",
		"RM 9,000, RSU 20k":                 "RM 9,000 per month + RSU 20k",
		"RM 9,000, 300 overtime":            "RM 9,000 + RM 300 overtime per month",
		"RM 9,000, 2 months":                "RM 9,000 per month + 2 months",
		"RM 9,000, 14 months bonus":         "RM 9,000 per month + 14th month fixed/contractual bonus",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	assert.Equal(t, "8500.00", Calculate("RM 8,000, 500 fixed", "", DefaultRules()).Monthly.String(), "the calculator adds the 500 the breakdown shows")
	for _, raw := range []string{"RM 9,000, negotiable", "RM 9,000, 1 month notice, negotiable", "RM 9,000, 30 days notice"} {
		assert.NotContains(t, FormatBreakdown(raw, "MYR", "month"), "+", raw)
	}
}

// Final check of the review fixes: a base with a period the calculator does
// not read, or a later line with one, gets "per month" only where it got one
// before; and it never goes inside a bracket the "+" split open.
func TestPerMonthOnlyWhereItWasAddedBefore(t *testing.T) {
	for raw, want := range map[string]string{
		"RM96k a year, 5 years experience":                    "RM 96,000 a year, 5 years experience",
		"$25 per hr, 3 years experience":                      "USD 25 per hr, 3 years experience",
		"S$96k p.a, EPF 13%, 2 months notice":                 "SGD 96,000 p.a, 13% EPF, 2 months notice",
		"RM8k with AWS, 3 years experience\nper annum":        "RM 8,000 with AWS, 3 years experience + per annum",
		"RM8k, 3 years experience":                            "RM 8,000 per month, 3 years experience",
		"RM8k, 1 year experience":                             "RM 8,000 per month, 1 year experience",
		"RM 9,000 (basic + fixed allowance), 2 months notice": "RM 9,000 per month (basic + fixed allowance), 2 months notice",
		"INR 12 lakhs (fixed + variable), 60 days notice":     "INR 12 lakhs per month (fixed + variable), 60 days notice",
		"RM 9,000 (basic; nett), 2 months notice":             "RM 9,000 per month (basic + nett), 2 months notice",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	for _, raw := range []string{"RM96k a year, 5 years experience", "$25 per hr, 3 years experience", "RM8k with AWS, 3 years experience\nper annum"} {
		assert.NotContains(t, breakdown(raw, "MYR", "month"), "per month", "as before: "+raw)
	}
}

// Months of bonus not stated as 13th, fixed or contractual are a performance
// bonus, written one way whatever was typed, an average or a cap kept, and
// "per month" never comes after it (1.228.2).
func TestABonusInMonthsIsAPerformanceBonus(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 9,000 + 3 months avg bonus":                    "RM 9,000 per month + average 3 months of performance bonus",
		"RM 9,000 + 3 months average bonus":                "RM 9,000 per month + average 3 months of performance bonus",
		"RM 9,000 + avg 3 months bonus":                    "RM 9,000 per month + average 3 months of performance bonus",
		"RM 9,000 + average of 3 months bonus":             "RM 9,000 per month + average 3 months of performance bonus",
		"RM 9,000 + 3 months bonus (average)":              "RM 9,000 per month + average 3 months of performance bonus",
		"RM 9,000 + 3 months bonus":                        "RM 9,000 per month + 3 months of performance bonus",
		"RM 9,000 + 3 months variable bonus":               "RM 9,000 per month + 3 months of performance bonus",
		"RM 9,000 + 3 mths performance bonus":              "RM 9,000 per month + 3 months of performance bonus",
		"RM 9,000 + 1 month bonus":                         "RM 9,000 per month + 1 month of performance bonus",
		"RM 9,000 + bonus 2 months":                        "RM 9,000 per month + 2 months of performance bonus",
		"RM 9,000 + performance bonus avg 2.5 months":      "RM 9,000 per month + average 2.5 months of performance bonus",
		"RM 9,000 + up to 4 months bonus":                  "RM 9,000 per month + up to 4 months of performance bonus",
		"RM 37,500 + 2 months of performance bonus":        "RM 37,500 per month + 2 months of performance bonus",
		"RM 9,000 + 2 months fixed bonus":                  "RM 9,000 per month + 2 months fixed/contractual bonus",
		"RM 9,000 + 2 months contractual bonus":            "RM 9,000 per month + 2 months fixed/contractual bonus",
		"RM 9,000 + 13th month bonus":                      "RM 9,000 per month + 13th month fixed/contractual bonus",
		"RM 9,000 + RM 500 allowance + 3 months avg bonus": "RM 9,000 + RM 500 fixed allowance per month + average 3 months of performance bonus",
		"RM 8,000, 2 months notice\n3 months bonus":        "RM 8,000 per month, 2 months notice + 3 months of performance bonus",
	} {
		got := FormatBreakdown(raw, "MYR", "month")
		assert.Equal(t, want, got, raw)
		assert.False(t, strings.HasSuffix(got, "bonus per month"), raw)
	}
}
