package leads

// An ad's text as it is kept and shown: plain text, one paragraph a line.

import (
	"context"
	"html"
	"strings"

	htmltoken "golang.org/x/net/html"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/leads/internal/store"
)

// MaxAdText is how much of an ad's text is kept (in characters); a longer ad
// is cut there and marked as cut.
const MaxAdText = 16_000

// AdText is an ad's text to keep: lines with their spaces tidied, blank ones
// dropped, cut at MaxAdText characters (truncated says so). Markup (an ad's
// HTML from a feed or a careers page) becomes text first: script and style
// left out, paragraphs and list items on lines of their own. ok is false when
// no text is left.
func AdText(raw string, markup bool) (text string, truncated, ok bool) {
	if markup {
		raw = markupText(html.UnescapeString(raw))
	}
	lines := []string{}
	for line := range strings.SplitSeq(raw, "\n") {
		if line = strings.Join(strings.Fields(line), " "); line != "" {
			lines = append(lines, line)
		}
	}
	runes := []rune(strings.Join(lines, "\n"))
	if len(runes) == 0 {
		return "", false, false
	}
	if len(runes) > MaxAdText {
		return strings.TrimSpace(string(runes[:MaxAdText])), true, true
	}
	return string(runes), false, true
}

func markupText(raw string) string {
	t := htmltoken.NewTokenizer(strings.NewReader(raw))
	var b strings.Builder
	skip := false
	for b.Len() < 4*MaxAdText*2 {
		token := t.Next()
		switch token {
		case htmltoken.ErrorToken:
			return b.String()
		case htmltoken.StartTagToken, htmltoken.SelfClosingTagToken, htmltoken.EndTagToken:
			tag, _ := t.TagName()
			switch string(tag) {
			case "script", "style":
				skip = token == htmltoken.StartTagToken
			case "p", "li", "div", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "ul", "ol":
				if !skip {
					b.WriteByte('\n')
				}
			}
		case htmltoken.TextToken:
			if !skip {
				b.Write(t.Text())
			}
		default: // comments, doctypes
		}
	}
	return b.String()
}

// saveAdText keeps a lead's ad text; none (a source that does not give it)
// keeps what was saved before.
func saveAdText(ctx context.Context, q *store.Queries, leadID string, raw *string, markup bool) error {
	if raw == nil {
		return nil
	}
	text, truncated, ok := AdText(*raw, markup)
	if !ok {
		return nil
	}
	return q.SaveLeadEvidence(ctx, store.SaveLeadEvidenceParams{LeadID: leadID, Description: text, Truncated: truncated})
}
