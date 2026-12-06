package salary

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestFormatBreakdownForEmail(t *testing.T) {
	for _, tc := range []struct{ raw, currency, period, want string }{
		{"12.345678k", "MYR", "month", "RM 12,345.678 per month"},
		{"", "MYR", "month", ""},
		{"12k + 2 months fixed bonus", "MYR", "month", "RM 12,000 + 2 months fixed/contractual bonus per month"},
		{"12k + 13.5 bonus", "MYR", "month", "RM 12,000 + 13.5 bonus (component needs review) per month"},
		{"12,34 + 400 allowance", "MYR", "month", "12,34 (amount needs review) + RM 400 fixed allowance per month"},
		{"12", "MYR", "month", "RM 12 per month"},
		{"12k + 3200 alowance + 13.5 months total + perf bonus + epf13%", "MYR", "month", "RM 12,000 + RM 3,200 fixed allowance + 13.5th month fixed/contractual bonus + performance bonus + 13% EPF per month"},
		{"16k monthly + 400 allowance + AWS + 3 months performance + 16% epf", "MYR", "month", "RM 16,000 + RM 400 fixed allowance + 13th month fixed/contractual bonus + 3 months performance + 16% EPF per month"},
		{"12.5k + 450.50 fixed allowance + 14th bonus", "SGD", "month", "SGD 12,500 + SGD 450.50 fixed allowance + 14th month fixed/contractual bonus per month"},
		{"120k per year + 400 allowance", "MYR", "month", "RM 120,000 per year + RM 400 fixed allowance"},
		{"12k + 200 shift allowance + 2 months variable bonus", "MYR", "month", "RM 12,000 + RM 200 shift allowance + 2 months variable bonus per month"},
		{"12k + SGD 400 allowance", "MYR", "month", "RM 12,000 + SGD 400 fixed allowance per month"},
		{"12k + 13.5 + epf13", "MYR", "month", "RM 12,000 + 13.5 (component needs review) + EPF 13 (unit not specified) per month"},
		// "per month" belongs to an amount; wording without one stays as written.
		{"personal loan deducted", "MYR", "month", "personal loan deducted"},
		{"contract role, permanent later", "MYR", "month", "contract role, permanent later"},
		{"16% EPF", "MYR", "month", "16% EPF"},
		{"RM 12,000 + RM 3,200 fixed allowance + 13.5th month fixed/contractual bonus + performance bonus + 13% EPF per month", "MYR", "month", "RM 12,000 + RM 3,200 fixed allowance + 13.5th month fixed/contractual bonus + performance bonus + 13% EPF per month"},
		// 1.129.0: one way of writing it whatever was typed.
		{"RM 9,000, RM 400 allowance", "MYR", "month", "RM 9,000 + RM 400 fixed allowance per month"},
		{"9000, 400 allowance, 1 month bonus", "MYR", "month", "RM 9,000 + RM 400 fixed allowance + 1 month of performance bonus per month"},
		{"9k + 2 months bonus", "MYR", "month", "RM 9,000 + 2 months of performance bonus per month"},
		{"9k + 1 month fixed bonus", "MYR", "month", "RM 9,000 + 1 month fixed/contractual bonus per month"},
		{"RM350 per day", "MYR", "day", "RM 350 per day"},
		// Review of 1.129.0: a component without a figure is a part too; one included in another is not added.
		{"RM 9,000, performance bonus", "MYR", "month", "RM 9,000 + performance bonus per month"},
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
// Review of 1.136.1: "per month" goes with the amount, before the remark.
func TestARemarkWithAFigureIsNotAdded(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 8,000, 2 months notice":            "RM 8,000 per month, 2 months notice",
		"RM 8,000 per month, 2 months notice":  "RM 8,000 per month, 2 months notice",
		"RM 12,000, last drawn Dec 2024":       "RM 12,000 per month, last drawn Dec 2024",
		"RM 9,000, 3 years experience":         "RM 9,000 per month, 3 years experience",
		"RM 120,000 per year, 2 months notice": "RM 120,000 per year, 2 months notice",
		"RM 9,000, RM 400":                     "RM 9,000 + RM 400 per month",
		"9000, 400 transport":                  "RM 9,000 + RM 400 fixed transport per month",
		"RM 12,000, 13.5 months total":         "RM 12,000 + 13.5th month fixed/contractual bonus per month",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
}

// Review of 1.136.1: pay items before a remark are still read one by one,
// and the remark is kept after them as typed.
func TestPayBeforeARemarkIsStillJoined(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 8,000, 14 months bonus, 2 months notice": "RM 8,000 + 14th month fixed/contractual bonus per month, 2 months notice",
		"RM 8,000, 14 months bonus, negotiable":      "RM 8,000 + 14th month fixed/contractual bonus per month, negotiable",
		"RM 8,000 + AWS, 2 months notice":            "RM 8,000 + 13th month fixed/contractual bonus per month, 2 months notice",
		"RM 8,000, RM 400 allowance, 1 month notice": "RM 8,000 + RM 400 fixed allowance per month, 1 month notice",
		"RM 9,000, inclusive of 2,000 allowance":     "RM 9,000 per month, inclusive of 2,000 allowance",
		// Review of the 1.136.1 fixes: a remark stays on its line, and a later
		// line is read as before 1.136.1.
		"RM 8,000, 2 months notice\nRM 400 allowance":              "RM 8,000, 2 months notice + RM 400 fixed allowance per month",
		"RM 8,000, 2 months notice\nRM 400 allowance, per month":   "RM 8,000, 2 months notice + RM 400 fixed allowance, per month",
		"RM 8,000, 14 months bonus, 2 months notice\nRM 400 bonus": "RM 8,000 + 14th month fixed/contractual bonus, 2 months notice + RM 400 bonus per month",
		"RM 8,000, 2 months notice\n  ":                            "RM 8,000 per month, 2 months notice",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	// The breakdown counts the same months as the calculator.
	assert.InDelta(t, 13, Calculate("RM 8,000 + AWS, 2 months notice", "", DefaultRules()).AnnualMonths, 0)
}

// Review of the 1.136.1 fixes: a period typed after a comma is the pay's
// period, not a remark, so a yearly or daily figure never reads "per month"
// and a monthly one says it once.
func TestAPeriodAfterACommaIsThePaysPeriod(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 96,000, per annum":                      "RM 96,000 per annum",
		"SGD 120,000, per year":                     "SGD 120,000 per year",
		"RM 96,000, annually":                       "RM 96,000 annually",
		"RM 96,000, p.a.":                           "RM 96,000 p.a.",
		"RM 96k, per annum":                         "RM 96,000 per annum",
		"RM 96,000, annual package":                 "RM 96,000 annual package",
		"RM 500, daily":                             "RM 500 daily",
		"RM 500, weekly":                            "RM 500 weekly",
		"RM 500, hourly":                            "RM 500 hourly",
		"RM 8,000, per month":                       "RM 8,000 per month",
		"RM 8,000, monthly":                         "RM 8,000 per month",
		"RM 8,000, /month":                          "RM 8,000 per month",
		"RM 8,000, per month, 2 months notice":      "RM 8,000 per month, 2 months notice",
		"RM 8,000, 14 months bonus, per month":      "RM 8,000 + 14th month fixed/contractual bonus per month",
		"RM 96,000, per annum, 2 months notice":     "RM 96,000 per annum, 2 months notice",
		"RM 96,000 + RM 4,800 allowance, per annum": "RM 96,000 + RM 4,800 fixed allowance per annum",
		"RM 96,000 per annum, 2 months notice":      "RM 96,000 per annum, 2 months notice",
		"RM 96,000 per annum, per annum":            "RM 96,000 per annum, per annum",
		"RM 8,000, annual leave 14 days":            "RM 8,000 per month, annual leave 14 days",
		// Review of the 1.136.1 fixes, again: read without brackets or closing
		// punctuation, and with a pay word before or after it.
		"RM 96,000, per annum.":                  "RM 96,000 per annum",
		"RM 96,000, (per annum)":                 "RM 96,000 per annum",
		"RM 96,000, (p.a.)":                      "RM 96,000 p.a.",
		"RM 96,000, (annual)":                    "RM 96,000 annual",
		"RM 96,000, per annum (gross)":           "RM 96,000 per annum (gross)",
		"RM 96,000, gross per annum":             "RM 96,000 gross per annum",
		"RM 96,000, nett per annum":              "RM 96,000 nett per annum",
		"RM 96,000, CTC per annum":               "RM 96,000 CTC per annum",
		"RM 96,000, total annual package":        "RM 96,000 total annual package",
		"RM 500, rate per day":                   "RM 500 rate per day",
		"RM 50, rate per hour":                   "RM 50 rate per hour",
		"RM 500, daily.":                         "RM 500 daily",
		"RM 8,000, nett per month":               "RM 8,000 nett per month",
		"RM 8,000, monthly gross":                "RM 8,000 gross per month",
		"RM 8,000, annual increment 5%":          "RM 8,000 per month, annual increment 5%",
		"RM 96,000, per annum, RM 400 allowance": "RM 96,000 per annum + RM 400 fixed allowance",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	assert.Equal(t, "RM 8,000 monthly", FormatBreakdown("RM 8,000, monthly", "MYR", "year"), "kept when no per month is written")
}

// Review of the 1.136.1 fixes, again: only a period right after the base is
// the pay's period. One after a later item, or on a later line, stays where it
// was typed and never takes the place of the base's "per month".
func TestAPeriodAfterALaterItemStaysWithIt(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 2,500 per month, OT, hourly":                  "RM 2,500 per month, OT, hourly",
		"RM 2,500 per month, RM 15 meal allowance, daily": "RM 2,500 + RM 15 fixed meal allowance per month, daily",
		"SGD 8,000 per month, AWS, annually":              "SGD 8,000 + 13th month fixed/contractual bonus per month, annually",
		"RM 6,000 per month, RM 6,000 bonus, yearly":      "RM 6,000 + RM 6,000 bonus per month, yearly",
		"RM 8,000/month, RM 12,000 bonus, per annum":      "RM 8,000 + RM 12,000 bonus per month, per annum",
		"Basic RM 6,000, monthly\nBonus RM 6,000, yearly": "Basic RM 6,000 monthly + bonus RM 6,000, yearly",
		"RM 96,000, per annum\nRM 400 allowance, monthly": "RM 96,000 per annum + RM 400 fixed allowance, monthly",
		"RM 8,000 per month, per annum":                   "RM 8,000 per month, per annum",
		"RM 8,000, 2 months notice per month":             "RM 8,000, 2 months notice per month",
		// As before 1.136.1, a clear period in the remark means no "per month".
		"RM 96,000, 2 months notice, per annum": "RM 96,000, 2 months notice, per annum",
		"RM 8,000, RM 30 meal allowance, daily": "RM 8,000 + RM 30 fixed meal allowance, daily",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	// The calculator stores these per month, as the breakdown says.
	assert.Equal(t, "month", Calculate("RM 2,500 per month, OT, hourly", "", DefaultRules()).CurrentPeriod)
	assert.Equal(t, "2500.00", Calculate("RM 2,500 per month, OT, hourly", "", DefaultRules()).Monthly.String())
}

// Review of the 1.136.0 fix: every part the calculator reads as pay is still
// joined with +, so the line does not fall back to the raw text.
func TestCommaPartsTheCalculatorReadsAreJoined(t *testing.T) {
	for raw, want := range map[string]string{
		"RM 16,000, RM 400 allowance, AWS, 3 months performance, 16% EPF": "RM 16,000 + RM 400 fixed allowance + 13th month fixed/contractual bonus + 3 months performance + 16% EPF per month",
		"RM 8,000, 500 fixed":               "RM 8,000 + RM 500 fixed per month",
		"RM 8,000, 500 guaranteed":          "RM 8,000 + RM 500 guaranteed per month",
		"RM 12,000, 200 shift, 1 month AWS": "RM 12,000 + RM 200 shift + 1 month fixed/contractual bonus per month",
		"RM 9,000, 2 months variable":       "RM 9,000 + 2 months variable per month",
		"RM 9,000, RSU 20k":                 "RM 9,000 + RSU 20k per month",
		"RM 9,000, 300 overtime":            "RM 9,000 + RM 300 overtime per month",
		"RM 9,000, 2 months":                "RM 9,000 + 2 months per month",
		"RM 9,000, 14 months bonus":         "RM 9,000 + 14th month fixed/contractual bonus per month",
	} {
		assert.Equal(t, want, FormatBreakdown(raw, "MYR", "month"), raw)
	}
	assert.Equal(t, "8500.00", Calculate("RM 8,000, 500 fixed", "", DefaultRules()).Monthly.String(), "the calculator adds the 500 the breakdown shows")
	for _, raw := range []string{"RM 9,000, negotiable", "RM 9,000, 1 month notice, negotiable", "RM 9,000, 30 days notice"} {
		assert.NotContains(t, FormatBreakdown(raw, "MYR", "month"), "+", raw)
	}
}
