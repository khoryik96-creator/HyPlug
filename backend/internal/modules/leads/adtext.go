package leads

// An ad's text as it is kept and shown: plain text, paragraphs apart.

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

// AdText is an ad's text to keep: lines with their spaces tidied, one blank
// line between paragraphs (more are dropped, so headings stand apart from
// their text), cut at MaxAdText characters (truncated says so). Markup (an
// ad's HTML from a feed or a careers page) becomes text first: script and
// style left out, paragraphs and headings apart, list items on lines of their
// own. ok is false when no text is left.
func AdText(raw string, markup bool) (text string, truncated, ok bool) {
	if markup {
		raw = markupText(html.UnescapeString(raw))
	}
	lines := []string{}
	for line := range strings.SplitSeq(raw, "\n") {
		line = strings.Join(strings.Fields(line), " ")
		if line == "" && (len(lines) == 0 || lines[len(lines)-1] == "") {
			continue
		}
		lines = append(lines, line)
	}
	runes := []rune(strings.TrimSpace(strings.Join(lines, "\n")))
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
			case "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "table":
				if !skip {
					b.WriteString("\n\n") // a paragraph apart
				}
			case "li", "br", "tr":
				if !skip && token != htmltoken.EndTagToken {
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
// keeps what was saved before, and so does replace false (a source's check).
func saveAdText(ctx context.Context, q *store.Queries, leadID string, raw *string, markup, replace bool) error {
	if raw == nil {
		return nil
	}
	text, truncated, ok := AdText(*raw, markup)
	if !ok {
		return nil
	}
	return q.SaveLeadEvidence(ctx, store.SaveLeadEvidenceParams{LeadID: leadID, Description: text, Truncated: truncated, Replace: replace})
}
