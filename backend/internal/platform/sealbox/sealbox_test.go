package sealbox_test

import (
	"crypto/rand"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/sealbox"
)

func TestASealedSecretOpensOnlyForItsUseAndSecret(t *testing.T) {
	secret := []byte("a-server-secret-of-at-least-32-characters")
	sealed, err := sealbox.Seal(rand.Reader, secret, "search-key:ten_1:tavily", "tvly-synthetic-0000")
	require.NoError(t, err)
	assert.True(t, strings.HasPrefix(sealed, "v1."))
	assert.NotContains(t, sealed, "tvly-synthetic")

	plain, err := sealbox.Open(secret, "search-key:ten_1:tavily", sealed)
	require.NoError(t, err)
	assert.Equal(t, "tvly-synthetic-0000", plain)

	for name, open := range map[string]func() (string, error){
		"another use":    func() (string, error) { return sealbox.Open(secret, "search-key:ten_2:tavily", sealed) },
		"another secret": func() (string, error) { return sealbox.Open([]byte("another-secret-of-32-characters-or-more"), "search-key:ten_1:tavily", sealed) },
		"not sealed":     func() (string, error) { return sealbox.Open(secret, "search-key:ten_1:tavily", "tvly-synthetic-0000") },
	} {
		_, err := open()
		assert.ErrorIs(t, err, sealbox.ErrCannotOpen, name)
	}
}
