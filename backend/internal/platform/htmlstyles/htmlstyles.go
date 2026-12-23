// Package htmlstyles lets formatted text (an email, a signature, an
// appointment's notes) hold the styles whose value is several words, without
// a made-up value keeping the server busy.
package htmlstyles

import (
	"strings"

	"github.com/microcosm-cc/bluemonday"
	"github.com/microcosm-cc/bluemonday/css"
)

// maxWords is the most words a real line or underline needs, a colour's own
// spaces included: "1px solid rgba(1, 2, 3, 0.5)" is six.
const maxWords = 8

// Allow permits each of these styles as the library's own check does, for a
// value of a few words only. The library tries every way of splitting a value,
// three ways for each word that fits everywhere ("initial"), so twenty of them
// kept a processor busy for hours.
func Allow(p *bluemonday.Policy, names []string, elements ...string) {
	for _, name := range names {
		allowed := p.AllowStyles(name).MatchingHandler(fewWords(css.GetDefaultHandler(name)))
		if len(elements) == 0 {
			allowed.Globally()
		} else {
			allowed.OnElements(elements...)
		}
	}
}

func fewWords(check func(string) bool) func(string) bool {
	return func(value string) bool {
		words := strings.Fields(strings.ToLower(value))
		fits := 0
		for _, w := range words {
			if w == "initial" || w == "inherit" {
				fits++
			}
		}
		return len(words) <= maxWords && (fits == 0 || len(words) == 1) && check(value)
	}
}
