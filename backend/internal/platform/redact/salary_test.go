package redact

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestSalaryFiguresAreTakenOut(t *testing.T) {
	for in, want := range map[string]string{
		"Expected salary: RM 5,000 negotiable":                      "Expected [salary removed]",
		"Accountant, 2019-2023. Last drawn pay RM8.5k":              "Accountant, 2019-2023. [salary removed]",
		"Gaji semasa: 4500":                                         "[salary removed]",
		"Current package / CTC: MYR 120,000 a year":                 "Current package / [salary removed]",
		"Managed compensation and benefits for 300 staff":           "Managed compensation and benefits for 300 staff",
		"Processed salary for staff, cut errors by half since 2019": "Processed salary for staff, cut errors by half since 2019",
		"Expected salary: 2000":                                     "Expected [salary removed]",
		"Expected salary: 900 francs":                               "Expected [salary removed]",
		"Current pay CHF 9,500":                                     "[salary removed]",
		"Expected salary: OMR 850 per month":                        "Expected [salary removed]",
		"Expected salary: BHD 750 per month":                        "Expected [salary removed]",
		"Current salary: SAR 950 per day":                           "Current [salary removed]",
		"Expected salary: 850 dinars":                               "Expected [salary removed]",
		"Expected salary: CNY 2000":                                 "Expected [salary removed]",
		"Salary reviews for Contoh Sdn Bhd 300 staff, CAD 2024":     "Salary reviews for Contoh Sdn Bhd 300 staff, CAD 2024",
		"Saved RM 1.2 million on audit fees":                        "Saved RM 1.2 million on audit fees",
	} {
		assert.Equal(t, want, WithoutSalary(in), in)
	}
}

func TestWithoutMoneyTakesOutEveryAmount(t *testing.T) {
	got := WithoutMoney("She expects RM 8,765 a month, or $5k, or 9k, or MYR9500, or 12,500; 5 years since 2019.")
	for _, leak := range []string{"8,765", "5k", "9k", "9500", "12,500"} {
		if strings.Contains(got, leak) {
			t.Errorf("%q still has %q", got, leak)
		}
	}
	for _, kept := range []string{"5 years", "2019"} {
		if !strings.Contains(got, kept) {
			t.Errorf("%q lost %q", got, kept)
		}
	}
}

func TestWithoutNumbersHidesEveryNumberAsCallSortingDoes(t *testing.T) {
	got := WithoutNumbers("Expects RM 8,500 (lapan ribu lima ratus), IC 900101-14-5678, notice two months, 3 years.")
	assert.Equal(t, "Expects RM [number] ([number]), IC [number]-[number]-[number], notice two months, [number] years.", got)
}

func TestWithoutAmountsTakesOutFiguresSaidWithAScale(t *testing.T) {
	got := WithoutAmounts("Expecting 9 thousand, or 1.2 juta, or 12 lakh; 5 years since 2019, 1 month notice.")
	assert.Equal(t, "Expecting [amount removed], or [amount removed], or [amount removed]; 5 years since 2019, 1 month notice.", got)
	got = WithoutAmounts("now 8千, 想要 1万2 or 三点五k, last time 兩千五; 5 years, 三个月 notice, 万一 cannot")
	assert.Equal(t, "now [amount removed], 想要 [amount removed] or [amount removed], last time [amount removed]; 5 years, 三个月 notice, 万一 cannot", got)
}

func TestWithoutMoneyTakesOutEveryCurrency(t *testing.T) {
	got := WithoutMoney("Paid CHF 950 a day, 800 swiss francs before, AED 700, JPY 500,000 and ₩900; knows PHP 8.1 and built 3 sites.")
	for _, leak := range []string{"950", "800", "700", "500,000", "900"} {
		assert.NotContains(t, got, leak)
	}
	assert.Contains(t, got, "PHP 8.1")
	assert.Contains(t, got, "3 sites")
}

func TestSmallPayInGulfMoneyIsTakenOutAndADateIsNot(t *testing.T) {
	assert.Equal(t, "Who earns under [amount removed] a month?", WithoutAmounts(WithoutMoney("Who earns under OMR 850 a month?")))
	assert.Equal(t, "On [amount removed] or [amount removed].", WithoutAmounts("On 850 rials or BHD 750."))
	for _, kept := range []string{"Can start after CNY 2027.", "Knows RS232 and RS485 protocols.", "Audited Contoh Sdn Bhd 2019."} {
		assert.Equal(t, kept, WithoutAmounts(WithoutMoney(kept)))
	}
}

func TestAFigureBeforeTheCurrencyNeverHidesTheAmountAfterIt(t *testing.T) {
	for in, want := range map[string]string{
		"Part-timers since 2023 RM 12 per hour": "Part-timers since 2023 [amount removed] per hour",
		"Paid in 2024 SGD 14 an hour":           "Paid in 2024 [amount removed] an hour",
		"From 2022 S$12 an hour":                "From 2022 [amount removed] an hour",
		"Since 2023 AED 12 an hour":             "Since 2023 [amount removed] an hour",
		"Night allowance RM 500 RM 50 parking":  "Night allowance [amount removed] parking",
		"Unit 500 RM 50 parking":                "Unit [amount removed] parking",
		"9,000 won't do":                        "[amount removed] won't do",
		"8,000 ringgit 5 years experience":      "[amount removed] 5 years experience",
	} {
		assert.Equal(t, want, WithoutMoney(in), in)
		assert.Equal(t, want, WithoutAmounts(in), in)
	}
}
