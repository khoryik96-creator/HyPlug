// Package htmlstyles lets formatted text (an email, a signature, an
// appointment's notes) hold the styles whose value is several words, without
// a made-up value keeping the server busy.
package htmlstyles

import (
	"regexp"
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

// space is the room on one side of a paragraph: none, or up to 99 of a unit
// mail apps know; never below zero, which would draw one over another.
const space = `(?:0|(?:[0-9]{1,2}(?:\.[0-9]{1,4})?|\.[0-9]{1,4})(?:pt|px|em|cm|in))`

var (
	paragraphSpace = regexp.MustCompile(`^` + space + `$`)
	// paragraphMargin is the room on all four sides, in one to four values.
	paragraphMargin = regexp.MustCompile(`^` + space + `(?:\s+` + space + `){0,3}$`)
)

// AllowParagraphSpace permits the room above and below a paragraph, a list or
// its items, as the editor's line spacing menu writes it (1.262.0). Outlook on
// Windows goes by these margins on paragraphs and list items. A paragraph
// that says all four sides, as Word's do, has them as one margin: a browser
// writes it back so when one side changes.
func AllowParagraphSpace(p *bluemonday.Policy) {
	elements := []string{"p", "div", "ul", "ol", "li", "blockquote", "h1", "h2", "h3", "h4"}
	p.AllowStyles("margin-top", "margin-bottom").Matching(paragraphSpace).OnElements(elements...)
	p.AllowStyles("margin").Matching(paragraphMargin).OnElements(elements...)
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
