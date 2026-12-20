package assistant

// What's new (1.235.0): "what's new on Bola?" in HyPlug's own chat comes with
// HyPlug's update notes, newest first, as its What's new panel shows them (the
// web app is built with docs/whats-new.md); Bola answers from them.

import (
	"fmt"
	"strings"
)

// WhatsNewTitle is the section's title, as the AI worker's prompt names it.
const WhatsNewTitle = "HyPlug's What's new (its update notes, newest first)"

const (
	maxWhatsNew     = 12  // versions
	maxWhatsNewLine = 300 // characters, as the panel allows
)

// WhatsNewEntry is one version's What's new: one or two lines.
type WhatsNewEntry struct {
	Version string
	Lines   []string
}

// WhatsNewSections is the AI's section of HyPlug's What's new: each version
// with its lines, the newest (the version they run) first; none when none was sent.
func WhatsNewSections(entries []WhatsNewEntry) []Section {
	var b strings.Builder
	for i, e := range entries[:min(len(entries), maxWhatsNew)] {
		var lines []string
		for _, l := range e.Lines {
			if l = clipRunes(strings.Join(strings.Fields(l), " "), maxWhatsNewLine); l != "" {
				lines = append(lines, l)
			}
		}
		if len(lines) == 0 {
			continue
		}
		now := ""
		if i == 0 {
			now = " (the version they run)"
		}
		fmt.Fprintf(&b, "- %s%s: %s\n", strings.TrimSpace(e.Version), now, strings.Join(lines, " "))
	}
	if b.Len() == 0 {
		return nil
	}
	return []Section{{Title: WhatsNewTitle, Text: strings.TrimSpace(b.String())}}
}
