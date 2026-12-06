package identity

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestDeviceLabel(t *testing.T) {
	t.Parallel()
	assert.Equal(t, "Chrome on Windows", DeviceLabel("  Chrome\non \t Windows "))
	assert.Equal(t, "A browser", DeviceLabel(" \x00\n"))
	long := DeviceLabel(strings.Repeat("é", 100))
	assert.Equal(t, 80, len([]rune(long)), "cut by characters, not bytes")
}

func TestRememberDaysProblem(t *testing.T) {
	t.Parallel()
	assert.Empty(t, RememberDaysProblem(0, 0), "not remembering is always fine")
	assert.Empty(t, RememberDaysProblem(30, 30))
	assert.Empty(t, RememberDaysProblem(90, 90))
	assert.Contains(t, RememberDaysProblem(45, 90), "30, 60 or 90")
	assert.Contains(t, RememberDaysProblem(30, 0), "does not let")
	assert.Contains(t, RememberDaysProblem(60, 30), "at most 30 days")
}

func TestDeviceTokens(t *testing.T) {
	t.Parallel()
	a, ha := newDeviceToken()
	b, hb := newDeviceToken()
	assert.NotEqual(t, a, b)
	assert.Len(t, a, 43, "32 random bytes")
	assert.Equal(t, ha, hashDeviceToken(a))
	assert.NotEqual(t, ha, hb)
}
