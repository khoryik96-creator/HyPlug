package assistant

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The AI worker's prompt names this section: the two must stay the same words.
func TestWhatsNewSectionIsAsBolaIsToldToReadIt(t *testing.T) {
	assert.Equal(t, "HyPlug's What's new (its update notes, newest first)", WhatsNewTitle)
	assert.Nil(t, WhatsNewSections(nil), "none sent: no section")
	assert.Nil(t, WhatsNewSections([]WhatsNewEntry{{Version: "1.234.0", Lines: []string{"  "}}}), "no words: no section")

	entries := []WhatsNewEntry{{Version: "1.234.0", Lines: []string{"Ask Bola\n  to remind you.", strings.Repeat("x", 400)}}}
	for i := range 14 {
		entries = append(entries, WhatsNewEntry{Version: "1.1.0", Lines: []string{"Old change " + string(rune('a'+i))}})
	}
	got := WhatsNewSections(entries)
	require.Len(t, got, 1)
	lines := strings.Split(got[0].Text, "\n")
	assert.Len(t, lines, maxWhatsNew, "at most 12 versions")
	assert.Equal(t, "- 1.234.0 (the version they run): Ask Bola to remind you. "+strings.Repeat("x", 300), lines[0])
	assert.Equal(t, "- 1.1.0: Old change a", lines[1])
}
