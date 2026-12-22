package emails

// The page a message was written on: the background, text colour and font of
// its body tag, which the rest of it counts on (white words on a navy page).
// A draft has no body tag of its own, so in a reply or forward the quoted
// message goes in a box that carries them. What is written above it, and
// Outlook's From, Sent and To lines, stay on white; and the rule or quote that
// starts the quoted message stays where the composer looks for it, at the top
// level (web: outlookSignature.ts, quoteStart).

import (
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/emails/internal/mailcss"
)

const shades = "background background-color background-image color"

func isShade(d mailcss.Decl) bool { return slices.Contains(strings.Fields(shades), d.Name) }

// pageLook is the look of a message's page, its styles already on its body
// tag (mailcss.Inline); nil when it is a plain one, black on white.
func pageLook(body *html.Node) []mailcss.Decl {
	var look, room []mailcss.Decl
	shaded := false
	for _, n := range []*html.Node{body.Parent, body} {
		for _, d := range mailcss.Declarations(attr(n, "style")) {
			switch {
			case isShade(d):
				shaded = shaded || !plainPage(d)
				look = append(look, d)
			case strings.HasPrefix(d.Name, "font") || d.Name == "line-height" || d.Name == "text-align" || d.Name == "direction":
				look = append(look, d)
			case strings.HasPrefix(d.Name, "padding"):
				room = append(room, d)
			}
		}
	}
	if strings.EqualFold(attr(body, "dir"), "rtl") {
		look = append(look, mailcss.Decl{Name: "direction", Value: "rtl"})
	}
	if shaded {
		return append(look, room...)
	}
	return slices.DeleteFunc(look, isShade)
}

func plainPage(d mailcss.Decl) bool {
	v := strings.ToLower(strings.ReplaceAll(d.Value, " ", ""))
	if d.Name == "color" {
		return slices.Contains(strings.Fields("black #000 #000000 rgb(0,0,0)"), v)
	}
	return slices.Contains(strings.Fields("none transparent white #fff #ffffff rgb(255,255,255)"), v)
}

// putOnPage gives a draft's quoted message the look of its page.
func putOnPage(body *html.Node, page []mailcss.Decl) {
	if len(page) == 0 {
		return
	}
	var top []*html.Node
	for n := body.FirstChild; n != nil; n = n.NextSibling {
		top = append(top, n)
	}
	look := mailcss.Style(page)
	// Outlook's lines above the message answered: all below them is that message.
	if header := slices.IndexFunc(top, func(n *html.Node) bool { return attr(n, "id") == "divRplyFwdMsg" }); header >= 0 {
		for i, n := range top[:header+1] {
			if i == header || blank(n) {
				withoutShades(n) // on white: not in the colours of a dark page
			}
		}
		box(top[header+1:], look)
		return
	}
	start := slices.IndexFunc(top, startsQuote)
	if start < 0 {
		box(top, look)
		return
	}
	box(top[:start], look)
	if top[start].DataAtom != atom.Hr {
		setAttr(top[start], "style", strings.TrimSuffix(look+"; "+attr(top[start], "style"), "; "))
	}
	box(top[start+1:], look)
}

// startsQuote: a rule or a quote, where the composer takes the quoted message to start.
func startsQuote(n *html.Node) bool {
	if n.DataAtom == atom.Hr || n.DataAtom == atom.Blockquote {
		return true
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if c.DataAtom == atom.Hr {
			return true
		}
	}
	return false
}

// box puts nodes that stand side by side into one div with the page's look;
// an empty line to write on is left as it is.
func box(nodes []*html.Node, look string) {
	if !slices.ContainsFunc(nodes, func(n *html.Node) bool { return !blank(n) }) {
		for _, n := range nodes {
			withoutShades(n)
		}
		return
	}
	div := &html.Node{Type: html.ElementNode, Data: "div", DataAtom: atom.Div, Attr: []html.Attribute{{Key: "style", Val: look}}}
	parent := nodes[0].Parent
	parent.InsertBefore(div, nodes[0])
	for _, n := range nodes {
		parent.RemoveChild(n)
		div.AppendChild(n)
	}
}

// blank: nothing to see in it.
func blank(n *html.Node) bool {
	if n.Type == html.TextNode {
		return strings.TrimSpace(n.Data) == "" // a no-break space too
	}
	if n.DataAtom == atom.Img || n.DataAtom == atom.Hr || n.DataAtom == atom.Table {
		return false
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if !blank(c) {
			return false
		}
	}
	return true
}

func withoutShades(n *html.Node) {
	if style := attr(n, "style"); style != "" {
		setAttr(n, "style", mailcss.Style(slices.DeleteFunc(mailcss.Declarations(style), isShade)))
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		withoutShades(c)
	}
}
