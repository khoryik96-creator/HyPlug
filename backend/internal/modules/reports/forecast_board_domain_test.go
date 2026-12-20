package reports

import (
	"math/big"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func amount(v string) *big.Rat {
	r, _ := new(big.Rat).SetString(v)
	return r
}

// line is a counted line: fee at percent, in MYR.
func line(name, stage, month string, recruiter *string, fee string, percent int) Line {
	l := Line{ApplicationID: "appl_" + name, CandidateName: name, Stage: stage, Month: month, RecruiterID: recruiter, Currency: "MYR", Percent: percent}
	if fee != "" {
		l.Fee = amount(fee)
		l.Worked = Weighted(l.Fee, percent)
		l.Expected = l.Worked
	} else {
		l.Currency, l.Gap = "", GapNoBudget
	}
	return l
}

func TestApplyTyped(t *testing.T) {
	moved := time.Date(2026, 12, 1, 9, 30, 0, 0, time.UTC)
	l := line("Dana", "interview", "2026-12", nil, "20000", 30)
	l.StageChangedAt = moved
	typed := func(stage, currency string, at time.Time) Typed {
		return Typed{Stage: stage, Currency: currency, StageChangedAt: at, Amount: amount("9000")}
	}
	assert.False(t, ApplyTyped(&l, typed("offer", "MYR", moved)), "typed at another stage: worked out again")
	assert.False(t, ApplyTyped(&l, typed("interview", "MYR", moved.Add(-time.Hour))), "moved since (away and back): worked out again")
	assert.False(t, ApplyTyped(&l, typed("interview", "SGD", moved)), "not in the fee's currency")
	assert.Equal(t, "6000.00", Money(l.Expected))
	require.True(t, ApplyTyped(&l, typed("interview", "MYR", moved)))
	assert.Equal(t, "9000.00", Money(l.Expected))
	assert.Equal(t, "6000.00", Money(l.Worked), "the worked-out one is kept")
	assert.True(t, l.Typed)

	gap := line("Arif", "offer", "2026-12", nil, "", 70)
	require.True(t, ApplyTyped(&gap, Typed{Stage: "offer", Currency: "SGD", Amount: amount("5000")}), "no fee: any currency")
	assert.Equal(t, "SGD", gap.Currency)
	assert.Nil(t, gap.Fee)
}

func TestBoardGroups(t *testing.T) {
	mei, farah := s("usr_mei"), s("usr_farah")
	typed := line("Cara", "interview", "2026-12", farah, "", 30)
	ApplyTyped(&typed, Typed{Stage: "interview", Currency: "MYR", Amount: amount("4000")})
	lines := []Line{
		line("Dana", "submitted", "2026-12", mei, "20000", 10), // 2,000
		line("Arif", "placed", "2026-12", mei, "15000", 100),   // 15,000
		line("Bea", "offer", "2026-12", mei, "30000", 70),      // 21,000
		line("Aina", "offer", "2027-01", mei, "10000", 70),     // another month
		line("Farah", "interview", "2026-12", farah, "", 30),   // no fee: not counted
		typed, // typed over: 4,000, no fee
		line("Ali", "interview", "2026-12", nil, "10000", 30), // no recruiter: last
	}
	groups := BoardGroups(lines, "2026-12", map[string]string{"usr_mei": "Mei Tan", "usr_farah": "Farah Aziz"})
	require.Len(t, groups, 3)
	assert.Equal(t, "usr_mei", groups[0].Key, "the most forecast first")
	var names []string
	for _, r := range groups[0].Rows {
		names = append(names, r.CandidateName)
	}
	assert.Equal(t, []string{"Arif", "Bea", "Dana"}, names, "placed, offer, then submitted")
	require.Len(t, groups[0].Totals, 1)
	assert.Equal(t, "38000.00", Money(groups[0].Totals[0].Expected), "the forecast")
	assert.Equal(t, "65000.00", Money(groups[0].Totals[0].Full), "the pipeline value")

	assert.Equal(t, "usr_farah", groups[1].Key)
	assert.Equal(t, "Cara", groups[1].Rows[0].CandidateName, "counted before those with nothing")
	assert.Equal(t, "4000.00", Money(groups[1].Totals[0].Expected))
	assert.Equal(t, "0.00", Money(groups[1].Totals[0].Full), "a typed forecast with no fee adds no value")
	assert.Empty(t, groups[2].Key, "no recruiter last")

	assert.Equal(t, []string{"2026-12", "2027-01"}, BoardMonths(lines, "2026-12"))
	assert.Equal(t, []string{"2026-11", "2026-12", "2027-01"}, BoardMonths(lines, "2026-11"), "this month always")
	assert.Len(t, CreditedTo(lines, "usr_farah"), 2)
}

func TestBoardGroupsWithoutMoneyByName(t *testing.T) {
	lines := []Line{
		line("Dana", "offer", "2026-12", s("usr_mei"), "20000", 70),
		line("Arif", "offer", "2026-12", s("usr_bea"), "90000", 70),
	}
	HideMoney(lines)
	for _, l := range lines {
		assert.Nil(t, l.Fee)
		assert.Nil(t, l.Expected)
		assert.Empty(t, l.Currency)
		assert.Empty(t, l.Gap)
	}
	groups := BoardGroups(lines, "2026-12", map[string]string{"usr_mei": "Mei Tan", "usr_bea": "Bea Lim"})
	require.Len(t, groups, 2)
	assert.Equal(t, "usr_bea", groups[0].Key, "by name when nothing is counted")
	assert.Empty(t, groups[0].Totals)
}
