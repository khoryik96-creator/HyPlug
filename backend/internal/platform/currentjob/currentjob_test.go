package currentjob

import (
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestTheJobShownIsTheSelectedThenCurrentThenLatestThenFirst(t *testing.T) {
	oldestFirst := []Job{{Start: "2012-01", End: "2015-12"}, {Start: "2016-01", End: "2020-12"}, {Start: "2021-01", End: "2025-06"}}
	assert.Equal(t, 1, Shown(oldestFirst, 1), "the employer identified")
	assert.Equal(t, 2, Shown(oldestFirst, -1), "the latest by its dates, never the oldest listed first")
	assert.Equal(t, 1, Shown([]Job{{Start: "2012", End: "2015"}, {Start: "2019", Current: true}, {Start: "2016", End: "2018"}}, -1), "the current one")
	assert.Equal(t, 1, Shown([]Job{{Start: "2012", End: "2015"}, {Start: "2019"}}, -1), "a start alone dates it too")
	assert.Equal(t, 0, Shown([]Job{{}, {}}, -1), "undated: the first listed")
	assert.Equal(t, -1, Shown(nil, -1))
	assert.Equal(t, 0, Shown([]Job{{Start: "2020", End: "2022"}, {Start: "2018", End: "2022"}}, -1), "a tie: the first listed")
}

func TestABoundIsADatesFirstOrLastMoment(t *testing.T) {
	end, ok := Bound("2024-02", true)
	assert.True(t, ok)
	assert.Equal(t, "2024-02-29", end.Format("2006-01-02"))
	_, ok = Bound("2025-02-30", false)
	assert.False(t, ok)
}
