package emails

// The formatting of an Outlook draft: a reply's or forward's quoted message
// keeps how it looks (its colours, lines, fonts and spacing) for whoever gets
// it. A draft is edited and written back without style blocks, so what they
// say is put on the elements they style first. The draft is edited on
// HyPlug's own page, not in a frame: nothing may place, hide or lay anything
// over it, so only the styles listed here stay, and no spacing below zero.

import (
	"regexp"
	"strings"

	"github.com/microcosm-cc/bluemonday"
	"golang.org/x/net/html"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/mailcss"
)

// outlookPlainPolicy keeps what the composer makes (html.go), and pictures
// sent with the message; outlookHTMLPolicy the look of a quoted message too.
var outlookPlainPolicy = messageHTMLPolicy(true)
var outlookHTMLPolicy = quotedHTMLPolicy()

func quotedHTMLPolicy() *bluemonday.Policy {
	p := messageHTMLPolicy(true)
	more := []string{"tfoot", "center", "h5", "h6", "pre", "code", "small", "big", "caption", "colgroup", "col"}
	p.AllowElements(more...)
	p.AllowNoAttrs().OnElements(more...) // a col that says nothing still counts as a column
	styles := func(names ...string) func(elements ...string) {
		return func(elements ...string) {
			for _, name := range names {
				allow := p.AllowStyles(name).MatchingHandler(func(v string) bool { _, ok := mailcss.Value(name, v); return ok })
				if len(elements) == 0 {
					allow.Globally()
				} else {
					allow.OnElements(elements...)
				}
			}
		}
	}
	styles("color", "background-color", "background", "background-image", "font", "font-family", "font-size", "font-weight", "font-style", "font-variant",
		"text-decoration", "text-decoration-line", "text-decoration-style", "text-decoration-color", "text-align", "text-indent", "text-transform",
		"line-height", "letter-spacing", "white-space", "white-space-collapse", "text-wrap-mode", "vertical-align", "direction", "list-style-type",
		"margin", "margin-top", "margin-right", "margin-bottom", "margin-left", "margin-block", "margin-block-start", "margin-block-end",
		"padding", "padding-top", "padding-right", "padding-bottom", "padding-left",
		"border", "border-top", "border-right", "border-bottom", "border-left", "border-color", "border-style", "border-width", "border-radius")()
	styles("border-collapse", "border-spacing", "table-layout")("table")
	// A table of fixed columns (Google Sheets', Excel's) says how wide they are on its cols alone.
	styles("width")("table", "col", "colgroup", "td", "th", "hr")
	styles("height")("tr", "td", "th")
	for _, side := range []string{"top", "right", "bottom", "left"} {
		styles("border-"+side+"-color", "border-"+side+"-style", "border-"+side+"-width")()
	}
	p.AllowStyles("display").MatchingEnum("block", "inline", "inline-block").OnElements("a", "span", "hr", "img")
	// How a table was written by hand or by an older app: its lines, spacing and shading as attributes.
	small, size := regexp.MustCompile(`^[0-9]{1,3}$`), regexp.MustCompile(`^[0-9]{1,4}%?$`)
	p.AllowAttrs("border", "cellpadding", "cellspacing").Matching(small).OnElements("table")
	p.AllowAttrs("width").Matching(size).OnElements("table", "col", "colgroup", "td", "th", "hr", "img")
	p.AllowAttrs("span").Matching(regexp.MustCompile(`^[1-9][0-9]{0,2}$`)).OnElements("col", "colgroup")
	p.AllowAttrs("height").Matching(size).OnElements("tr", "td", "th", "img")
	p.AllowAttrs("bgcolor").Matching(regexp.MustCompile(`^(?:#?[0-9a-fA-F]{6}|[a-zA-Z]{3,20})$`)).OnElements("table", "tr", "td", "th")
	p.AllowAttrs("align", "valign").Matching(regexp.MustCompile(`(?i)^(?:left|center|right|justify|top|middle|bottom|baseline)$`)).
		OnElements("table", "tr", "td", "th", "hr")
	// A list's numbers: an answer to "point b" or "point 4" still names the same one.
	p.AllowAttrs("type").Matching(bluemonday.ListType).OnElements("ol", "ul", "li")
	p.AllowAttrs("start").Matching(listNumber).OnElements("ol")
	p.AllowAttrs("reversed").Matching(regexp.MustCompile(`^(?i:reversed)?$`)).OnElements("ol")
	p.AllowAttrs("value").Matching(listNumber).OnElements("li")
	p.AllowAttrs("dir").Matching(regexp.MustCompile(`^(?i:rtl|ltr)$`)).Globally()
	return p
}

// listNumber is what a list starts at, or an item's own number.
var listNumber = regexp.MustCompile(`^-?[0-9]{1,6}$`)

// besideText is a first line set back from the margin (a list's bullet).
var besideText = regexp.MustCompile(`^-(?:[0-9]{1,2}(?:\.[0-9]+)?(?:pt|px)|[01]?(?:\.[0-9]+)?(?:in|cm))$`)

// quotedStyle: a style may stay in a draft. Nothing below zero, which could
// draw over what is beside it, but for a list's bullet.
func quotedStyle(d mailcss.Decl) bool {
	if d.Name == "text-indent" && besideText.MatchString(d.Value) {
		return true
	}
	return !belowZero.MatchString(d.Value)
}

var belowZero = regexp.MustCompile(`(?:^|\s)-[0-9.]`)

// sanitizeOutlookHTML is a draft's message made safe to edit and to send. One
// too long to be edited with all of its formatting keeps less of it: first
// not what its style blocks say (but for the page's own colours, which the
// rest is written for), then what the composer makes alone.
func sanitizeOutlookHTML(s string) string {
	var page []mailcss.Decl
	for _, blocks := range []bool{true, false} {
		if len(s) > readingHTMLLimit { // far too long to edit here, whatever is left out
			break
		}
		clean, look, ok := quotedHTML(s, blocks, page)
		if ok && len(clean) <= maxDraftHTML {
			return clean
		}
		page = look
	}
	return withoutLostPictures(outlookPlainPolicy.Sanitize(s))
}

// quotedHTML also gives the look of the message's page (pageLook), which one
// without its style blocks is given as page.
func quotedHTML(s string, blocks bool, page []mailcss.Decl) (string, []mailcss.Decl, bool) {
	doc, err := html.Parse(strings.NewReader(s))
	if err != nil {
		return "", nil, false
	}
	body := bodyOf(doc)
	if body == nil {
		return "", nil, false
	}
	css := []string{bodyTagRules(body)}
	if blocks {
		eachStyle(doc, func(text, media string) {
			if media == "" || strings.EqualFold(media, "all") || strings.EqualFold(media, "screen") {
				css = append(css, text)
			}
		})
	}
	ok := mailcss.Inline(body.Parent, css, quotedStyle)
	if blocks {
		page = pageLook(body)
	}
	if !ok {
		return "", page, false
	}
	putOnPage(body, page)
	var b strings.Builder
	for n := body.FirstChild; n != nil; n = n.NextSibling {
		if err := html.Render(&b, n); err != nil {
			return "", page, false
		}
	}
	return withoutLostPictures(outlookHTMLPolicy.Sanitize(b.String())), page, true
}

func withoutLostPictures(clean string) string {
	return strings.TrimSpace(imgWithoutBanner.ReplaceAllString(clean, ""))
}
