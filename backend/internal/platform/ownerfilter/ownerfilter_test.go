package ownerfilter_test

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/ownerfilter"
)

func TestParse(t *testing.T) {
	assert.False(t, ownerfilter.Parse(nil, "usr_me").On(), "nothing given: everyone's")
	assert.Nil(t, ownerfilter.Of(nil, "usr_me").Owners())

	f := ownerfilter.Parse([]string{"me", "usr_b", "me", "usr_b"}, "usr_me")
	assert.Equal(t, []string{"usr_me", "usr_b"}, f.IDs, "each once, me as the user")
	assert.False(t, f.None)

	none := ownerfilter.Parse([]string{"none"}, "usr_me")
	assert.True(t, none.On())
	assert.Equal(t, []string{}, none.Owners(), "only nobody's: an empty list, not everyone's")

	assert.Equal(t, []string{""}, ownerfilter.Parse([]string{"me"}, "").Owners(), "a caller with no id owns nothing")

	both := ownerfilter.Of(&[]string{"none", "usr_b"}, "usr_me")
	assert.Equal(t, []string{"usr_b"}, both.Owners())
	assert.True(t, both.None)
}
