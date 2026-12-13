package emails

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
)

// An email's Message-ID as reactions are kept by it, counted in characters as
// the database counts it (1.182.2): an internationalised one too short there
// was taken, and saving it failed.
func TestReactionKeyIsTheMessageIDCountedInCharacters(t *testing.T) {
	assert.Equal(t, "cab1x9q@mail.hyppies.test", ReactionKey(" <CAB1x9Q@MAIL.hyppies.test> "))
	assert.Empty(t, ReactionKey("<é1>"), "two characters (three bytes): too short")
	assert.Equal(t, "é12", ReactionKey("<é12>"))
	assert.Empty(t, ReactionKey("a b@x"), "never with spaces")
	assert.Equal(t, 500, len([]rune(ReactionKey(strings.Repeat("é", 500)))), "500 characters (1000 bytes) fit")
	assert.Empty(t, ReactionKey(strings.Repeat("a", 501)))
}
