package jobs

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// WhatsApp reads "_" around words as italics: a link's secret holds neither it
// nor "-", and one from before 1.295.1, which may, still opens.
func TestALinksSecretIsLettersAndDigits(t *testing.T) {
	seen := map[string]bool{}
	for range 40 {
		secret, err := newSharedSecret()
		require.NoError(t, err)
		assert.Regexp(t, `^[A-Za-z0-9]{43}$`, secret)
		seen[secret] = true
	}
	assert.Len(t, seen, 40, "never the same twice")
	old := "_aB-" + "0123456789012345678901234567890123456_-"
	assert.Equal(t, old, sharedToken.FindStringSubmatch("tnt_01jbz6w0m0k8q9x2r3s4t5v6w7." + old)[2])
}
