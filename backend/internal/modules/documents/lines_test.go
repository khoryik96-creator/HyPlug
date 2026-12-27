package documents

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

// Words of a line count together where they stand close in a CV, however
// often each is there.
func TestTheWordsOfALineThatStandTogether(t *testing.T) {
	t.Parallel()
	assert.Zero(t, together(nil))
	assert.Equal(t, 1, together([][]int32{{5, 6, 7}}), "one word, three times")
	assert.Equal(t, 3, together([][]int32{{1, 200}, {210}, {29, 229}}), "the closest there are: 200 to 229")
	assert.Equal(t, 1, together([][]int32{{1}, {31}, {61}}), "each about something else")
	assert.Equal(t, 2, together([][]int32{{1}, {30}, {60}}))
	assert.Equal(t, 1, together([][]int32{{4}, nil}), "a word whose places are not known")
}
