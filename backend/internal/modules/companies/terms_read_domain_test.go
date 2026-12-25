package companies

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestCleanTermsReadKeepsWhatTheFormTakes(t *testing.T) {
	t.Parallel()
	s := func(v string) *string { return &v }
	n := func(v int) *int { return &v }
	when := time.Date(2026, 3, 3, 0, 0, 0, 0, time.UTC)
	got := CleanTermsRead(TermsRead{
		Tiers: []Tier{
			{SalaryBelow: s("60001.00"), FeePercent: s("18.50"), GuaranteeDays: n(90), PaymentTermsDays: n(0), Remarks: s("  Half on signing \n half on start ")},
			{SalaryFrom: s("60001"), SalaryBelow: s("60001"), FeePercent: s("200"), GuaranteeDays: n(900), PaymentTermsDays: n(-1)},
			{FeePercent: s("0"), Remarks: s("  ")},
			{SalaryFrom: s("not a number")},
		},
		SalaryCurrency: s("sgd"), SignedOn: &when, Notes: s("  Exclusive for 14 days.  "), CheckThese: []string{"A", " a ", "", "B"},
	})
	require.Len(t, got.Tiers, 2, "a rate saying nothing the form takes goes")
	assert.Equal(t, Tier{SalaryBelow: s("60001"), FeePercent: s("18.5"), GuaranteeDays: n(90), PaymentTermsDays: n(0), Remarks: s("Half on signing \n half on start")}, got.Tiers[0])
	assert.Equal(t, Tier{SalaryFrom: s("60001")}, got.Tiers[1], "a value out of the form's limits is left empty, never changed")
	assert.Equal(t, "SGD", *got.SalaryCurrency)
	assert.Equal(t, when, *got.SignedOn)
	assert.Equal(t, "Exclusive for 14 days.", *got.Notes)
	assert.Equal(t, []string{"A", "B"}, got.CheckThese)
	_, errs := NormalizeTerms(Terms{Tiers: got.Tiers[:1]})
	assert.NoError(t, errs.Err(), "what is kept can be saved")

	long := strings.Repeat("x", 3000)
	old := time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)
	odd := CleanTermsRead(TermsRead{Tiers: make([]Tier, 3), SalaryCurrency: s("RM"), SignedOn: &old, Notes: &long})
	assert.Equal(t, []Tier{}, odd.Tiers, "a list, never null")
	assert.Equal(t, []string{}, odd.CheckThese)
	assert.Nil(t, odd.SalaryCurrency)
	assert.Nil(t, odd.SignedOn)
	assert.Len(t, *odd.Notes, 2000)

	many := make([]Tier, 30)
	for i := range many {
		many[i] = Tier{FeePercent: s("20")}
	}
	assert.Len(t, CleanTermsRead(TermsRead{Tiers: many}).Tiers, 20)
}
