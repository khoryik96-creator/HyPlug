package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestTheOfferIsAtMostAQuarterOfWhatIsLeftAndTheBudgetCoversIt(t *testing.T) {
	// 2,000,000 left at 3,000 a résumé: a quarter is 500,000, its spare aside.
	assert.Equal(t, 156, OfferCVs(2_000_000, 3_000, 80_000))
	assert.LessOrEqual(t, AIBudgetTokens(156, 3_000), int64(500_000))
	assert.Equal(t, 12, OfferCVs(2_000_000, 3_000, 12), "never more than there are to read")
	// At most what is left, budget and all.
	assert.Equal(t, 656, MostCVs(2_000_000, 3_000))
	assert.LessOrEqual(t, AIBudgetTokens(656, 3_000), int64(2_000_000))
	// Next to nothing left, or nothing known of the cost: none.
	assert.Zero(t, OfferCVs(100_000, 3_000, 80_000))
	assert.Zero(t, MostCVs(AISpare, 3_000))
	assert.Zero(t, MostCVs(2_000_000, 0))
	assert.Equal(t, maxAICVs, MostCVs(1_000_000_000_000, 3_000), "what one request may ask")
}
