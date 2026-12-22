package emails

// Reading a received message as Outlook shows it: its formatting (tables,
// fonts, colours, the sender's signature and logo) made safe to show. The
// web app puts it in a sandboxed frame with no scripts, so its styles stay
// inside the message. Nothing runs and nothing loads from elsewhere until
// the web app shows it: pictures sent with the message (cid:) are included,
// pictures from the web are marked (data-hp-src) and counted, for the web
// app to load (or, in Junk Email, to hold back until asked).

import (
	"regexp"
	"strings"

	"github.com/microcosm-cc/bluemonday"
	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/mailcss"
)

const (
	readingHTMLLimit   = 2 << 20 // a message's HTML shown at most (bigger: plain text)
	readingStyleLimit  = 64 << 10
	inlineImageLimit   = 3 << 20  // one picture sent with a message
	inlineImagesLimit  = 10 << 20 // all of them
	inlineImagesAtMost = 30
)

var readingPolicy = func() *bluemonday.Policy {
	p := bluemonday.UGCPolicy()
	p.AllowElements("font", "center", "span", "div", "u", "s", "strike", "small", "big", "caption", "col", "colgroup")
	p.AllowAttrs("class").Globally()
	p.AllowAttrs("align", "valign", "width", "height", "bgcolor", "border", "cellpadding", "cellspacing", "colspan", "rowspan", "nowrap").
		OnElements("table", "thead", "tbody", "tfoot", "tr", "td", "th", "col", "colgroup", "caption")
	p.AllowAttrs("align").OnElements("p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "img", "center")
	p.AllowAttrs("bordercolor", "frame", "rules").OnElements("table", "tr", "td", "th")
	p.AllowAttrs("color", "face", "size").OnElements("font")
	p.AllowAttrs("width", "height", "alt", "title", "align", "border", "hspace", "vspace").OnElements("img")
	p.AllowURLSchemes("http", "https", "mailto", "tel", "cid")
	p.AllowDataURIImages()
	p.RequireNoFollowOnLinks(false)
	p.AddTargetBlankToFullyQualifiedLinks(true)
	p.AllowAttrs("size", "width", "align", "color", "noshade").OnElements("hr")
	// A list that goes on after a paragraph starts at its own number.
	p.AllowAttrs("start").Matching(listNumber).OnElements("ol")
	p.AllowAttrs("reversed").OnElements("ol")
	p.AllowAttrs("clear").Matching(regexp.MustCompile(`^(?i:all|left|right|both)$`)).OnElements("br") // what is under a photo, not beside it
	// Styles pass here and are cleaned one by one in readableHTML (mailcss).
	p.AllowAttrs("style").Globally()
	return p
}()

// messageStyles are a message's style blocks, made safe rule by rule, after
// the colours its body tag sets (a style block outweighs them, as in a browser).
func messageStyles(doc *html.Node) string {
	var b strings.Builder
	add := func(css, media string) {
		if clean := mailcss.Sheet(css, media, readingStyleLimit-b.Len()); clean != "" {
			b.WriteString(clean + "\n")
		}
	}
	if body := bodyOf(doc); body != nil {
		add(bodyTagRules(body), "")
	}
	eachStyle(doc, add)
	return strings.TrimSpace(b.String())
}

// bodyTagRules are the colours a body tag sets, as a style block's rules.
func bodyTagRules(body *html.Node) string {
	return "body{background-color:" + tagColour(body, "bgcolor") + ";color:" + tagColour(body, "text") + "}a:link{color:" + tagColour(body, "link") +
		"}a:visited{color:" + tagColour(body, "vlink") + "}"
}

// eachStyle gives each of a message's style blocks, and the media it is for.
func eachStyle(n *html.Node, do func(css, media string)) {
	if n.Type == html.ElementNode && n.Data == "style" && n.Namespace == "" {
		var b strings.Builder
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			b.WriteString(c.Data)
		}
		do(b.String(), attr(n, "media"))
		return
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		eachStyle(c, do)
	}
}

// bodyOf is a parsed message's body element.
func bodyOf(doc *html.Node) *html.Node {
	for n := doc.FirstChild; n != nil; n = n.NextSibling {
		if n.DataAtom != atom.Html {
			continue
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			if c.DataAtom == atom.Body {
				return c
			}
		}
	}
	return nil
}

// tagColour is a colour set by a tag (bgcolor="FFC000"), as a style writes it.
func tagColour(n *html.Node, key string) string {
	v := strings.TrimSpace(attr(n, key))
	if bareHex.MatchString(v) {
		return "#" + v
	}
	return v
}

var bareHex = regexp.MustCompile(`^[0-9a-fA-F]{6}$`)

// bodyTag is the message's own body tag (its class, style and which way it
// reads), for the frame it is shown in to take on; "" when it has none of them.
func bodyTag(doc *html.Node) string {
	body, tag := bodyOf(doc), ""
	if body == nil {
		return ""
	}
	if class := attr(body, "class"); class != "" {
		tag += ` class="` + html.EscapeString(class) + `"`
	}
	if style := mailcss.Attribute(attr(body, "style")); style != "" {
		tag += ` style="` + html.EscapeString(style) + `"`
	}
	if dir := strings.ToLower(attr(body, "dir")); dir == "rtl" || dir == "ltr" {
		tag += ` dir="` + dir + `"`
	}
	if tag == "" {
		return ""
	}
	return "<body" + tag + ">"
}

// readableHTML is a message's HTML made safe to show: its style blocks, its
// body tag when it says how the message looks, then what is in it. Pictures
// sent with it (cid:) come from inline (content id -> data: URI); pictures
// from the web are held back as data-hp-src and counted.
func readableHTML(raw string, inline map[string]string) (string, int) {
	doc, err := html.Parse(strings.NewReader(raw))
	if err != nil {
		return "", 0
	}
	styles := messageStyles(doc)
	clean := readingPolicy.Sanitize(raw)
	nodes, err := html.ParseFragment(strings.NewReader(clean), &html.Node{Type: html.ElementNode, Data: "div", DataAtom: atom.Div})
	if err != nil {
		return "", 0
	}
	blocked := 0
	var fix func(n *html.Node)
	fix = func(n *html.Node) {
		if n.Type == html.ElementNode {
			setAttr(n, "style", mailcss.Attribute(attr(n, "style")))
			if n.Data == "font" {
				fonts, _ := mailcss.Value("font-family", attr(n, "face"))
				setAttr(n, "face", mailcss.Fonts(fonts))
			}
		}
		if n.Type == html.ElementNode && n.Data == "img" {
			src := attr(n, "src")
			lower := strings.ToLower(src)
			switch {
			case strings.HasPrefix(lower, "cid:"):
				setAttr(n, "src", inline[contentID(src[4:])])
			case strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://"):
				setAttr(n, "src", "")
				// Loaded only over https, as the page is (an old http address is tried over https).
				setAttr(n, "data-hp-src", "https://"+src[strings.Index(src, "://")+3:])
				blocked++
			case strings.HasPrefix(lower, "data:image/"):
			default:
				setAttr(n, "src", "")
			}
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			fix(c)
		}
	}
	var b strings.Builder
	if styles != "" {
		b.WriteString("<style>" + styles + "</style>")
	}
	b.WriteString(bodyTag(doc))
	for _, n := range nodes {
		fix(n)
		if err := html.Render(&b, n); err != nil {
			return "", 0
		}
	}
	return b.String(), blocked
}

// contentIDs are the pictures a message's HTML shows from its own files.
func contentIDs(raw string) map[string]bool {
	out := map[string]bool{}
	for _, m := range cidRe.FindAllStringSubmatch(raw, inlineImagesAtMost) {
		out[contentID(m[1])] = true
	}
	return out
}

var cidRe = regexp.MustCompile(`(?i)["']cid:([^"'\s]{1,300})["']`)

// contentID is a content id as Outlook files and links name it: no angle
// brackets, any case.
func contentID(s string) string {
	return strings.ToLower(strings.Trim(strings.TrimSpace(s), "<>"))
}

func setAttr(n *html.Node, key, value string) {
	for i, a := range n.Attr {
		if a.Key == key {
			if value == "" {
				n.Attr = append(n.Attr[:i], n.Attr[i+1:]...)
				return
			}
			n.Attr[i].Val = value
			return
		}
	}
	if value != "" {
		n.Attr = append(n.Attr, html.Attribute{Key: key, Val: value})
	}
}

var imageTypes = map[string]bool{"image/png": true, "image/jpeg": true, "image/jpg": true, "image/gif": true, "image/webp": true, "image/bmp": true}
