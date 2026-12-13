package identity

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNormalizePhone(t *testing.T) {
	s := func(v string) *string { return &v }
	got, errs := NormalizePhone(s("  +60 12   345 6789 "))
	require.Empty(t, errs)
	assert.Equal(t, "+60 12 345 6789", *got)
	got, errs = NormalizePhone(s("(03) 2711-0000"))
	require.Empty(t, errs)
	assert.Equal(t, "(03) 2711-0000", *got)
	got, errs = NormalizePhone(s("   "))
	assert.Empty(t, errs)
	assert.Nil(t, got, "blank removes it")
	got, errs = NormalizePhone(nil)
	assert.Empty(t, errs)
	assert.Nil(t, got)
	for _, bad := range []string{"call me", "+60 12 ext 5", "123", "+1 234 567 890 123 456 7"} {
		_, errs = NormalizePhone(s(bad))
		require.Len(t, errs, 1, bad)
		assert.Equal(t, "phone", errs[0].Field, bad)
	}
}
