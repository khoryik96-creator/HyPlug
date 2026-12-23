package intake

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestOnlyALargeShareOfTheMonthIsAskedAbout(t *testing.T) {
	of := func(files int, left int64) AIUse {
		return UseOf(files, ReadingCost{PerCV: 3_000, Left: left, Month: 2_000_000})
	}
	// 100 CVs: 300,000 tokens of 2,000,000 left is 15%.
	got := of(100, 2_000_000)
	assert.False(t, got.Ask)
	assert.Equal(t, int64(300_000), got.Tokens)
	assert.Equal(t, 15, got.PercentOfLeft)
	assert.Equal(t, 15, *got.PercentOfMonth)
	// 200 CVs: 30%.
	assert.True(t, of(200, 2_000_000).Ask)
	assert.False(t, of(166, 2_000_000).Ask, "just under a quarter")
	assert.True(t, of(167, 2_000_000).Ask, "just over a quarter")
	// A drop past the whole month says 100%, not 300%.
	assert.Equal(t, 100, of(2_000, 2_000_000).PercentOfLeft)
	// Small uploads see no question, whatever is left.
	assert.False(t, of(19, 10_000).Ask)
	assert.True(t, of(20, 10_000).Ask)
	// Nothing left, or no AI: the free rules read them anyway.
	assert.False(t, of(500, 0).Ask)
	assert.Equal(t, AIUse{}, UseOf(500, ReadingCost{}))
	// A limit set as an amount of money: no share of the month in tokens.
	assert.Nil(t, UseOf(500, ReadingCost{PerCV: 3_000, Left: 1_000_000}).PercentOfMonth)
}
