package emails

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// Download all makes two zips at once per person and four on the server; a
// slot given back is free again, once.
func TestZipSlotsAreTwoPerPersonAndFourInAll(t *testing.T) {
	z := newZipSlots()
	take := func(user string) func() {
		t.Helper()
		release, ok := z.take(user)
		require.True(t, ok, user)
		return release
	}
	a1, _ := take("t/aina"), take("t/aina")
	_, ok := z.take("t/aina")
	assert.False(t, ok, "a third for the same person")
	take("t/wei")
	b2 := take("t/wei")
	_, ok = z.take("t/farid")
	assert.False(t, ok, "a fifth on the server")

	a1()
	a1() // given back once only
	take("t/farid")
	_, ok = z.take("t/nur")
	assert.False(t, ok, "four again")
	b2()
	take("t/aina")
	_, ok = z.take("t/aina")
	assert.False(t, ok)
}
