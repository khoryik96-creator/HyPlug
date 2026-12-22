package mailcss

import (
	"slices"
	"sort"
	"strings"

	"golang.org/x/net/html"
)

// compound is one step of a selector: p.MsoNormal, .xl65, #x, a:link.
type compound struct {
	tag     string
	id      string
	classes []string
	link    bool // a:link, an address to open
	child   bool // directly inside the step before it
}

type inlineRule struct {
	steps  []compound // the last is the element itself
	weight int        // how exactly it picks: ids, then classes, then tags
	order  int
	decls  []Decl
}

// How much Inline does at most: a message made to take for ever is given up
// on. The work counts everything that grows with the message's rules times its
// elements: each step tried, each class looked for, each declaration put on.
const (
	maxInlineRules = 3000
	maxInlineWork  = 3_000_000
	maxInlineBytes = 2 << 20
	maxClasses     = 100 // of one element; no app writes more
)

// Inline puts what a message's style blocks say on the elements under
// root, before each element's own style, as a reply is written back without
// its style blocks; every style attribute under root is cleaned on the way,
// keeping only what keep says yes to. Selectors of tags, classes and ids are
// followed; others (attributes, positions) and what holds only on some
// screens are not. False when the message is too large to do it all.
func Inline(root *html.Node, blocks []string, keep func(Decl) bool) bool {
	byKey, count := map[string][]inlineRule{}, 0
	index := func(media string, r Rule) bool {
		if media != "" && media != "all" && media != "screen" && media != "only screen" {
			return true
		}
		for _, s := range r.Selectors {
			steps, weight, ok := inlineSteps(s)
			if !ok {
				continue
			}
			key := steps[len(steps)-1].key()
			byKey[key] = append(byKey[key], inlineRule{steps: steps, weight: weight, order: count, decls: r.Decls})
			count++
		}
		return count < maxInlineRules
	}
	for _, css := range blocks {
		eachRule(css, "", index)
	}
	m, size := matcher{read: map[*html.Node]*element{}, work: maxInlineWork}, 0
	var walk func(n *html.Node)
	walk = func(n *html.Node) {
		if n.Type == html.ElementNode {
			var matched []inlineRule
			if count > 0 {
				for _, key := range m.element(n).keys {
					for _, r := range byKey[key] {
						if m.matches(n, r.steps) {
							matched = append(matched, r)
							m.work -= len(r.decls)
						}
						if m.work <= 0 {
							return
						}
					}
				}
			}
			style := Style(slices.DeleteFunc(merged(matched, Declarations(nodeAttr(n, "style"))), func(d Decl) bool { return !keep(d) }))
			size += len(style)
			setStyle(n, style)
		}
		for c := n.FirstChild; c != nil && m.work > 0 && size <= maxInlineBytes; c = c.NextSibling {
			walk(c)
		}
	}
	walk(root)
	return m.work > 0 && size <= maxInlineBytes
}

// merged are the rules' declarations, then the element's own, the important
// ones last, each property once: what a browser would end up with, with no
// "!important" left to outweigh the page it is shown in.
func merged(matched []inlineRule, own []Decl) []Decl {
	sort.SliceStable(matched, func(i, j int) bool {
		if matched[i].weight != matched[j].weight {
			return matched[i].weight < matched[j].weight
		}
		return matched[i].order < matched[j].order
	})
	var all []Decl
	for _, important := range []bool{false, true} {
		for _, r := range matched {
			all = appendDecls(all, r.decls, important)
		}
		all = appendDecls(all, own, important)
	}
	last := map[string]int{}
	for i, d := range all {
		last[d.Name] = i
	}
	out := all[:0]
	for i, d := range all {
		if last[d.Name] == i {
			d.Important = false
			out = append(out, d)
		}
	}
	return out
}

func appendDecls(all, decls []Decl, important bool) []Decl {
	for _, d := range decls {
		if d.Important == important {
			all = append(all, d)
		}
	}
	return all
}

// inlineSteps reads a selector already checked (selectors); false for one not followed.
func inlineSteps(s string) ([]compound, int, bool) {
	if strings.ContainsAny(s, "[*+~(") {
		return nil, 0, false
	}
	var steps []compound
	weight, child := 0, false
	for _, field := range strings.Fields(strings.ReplaceAll(s, ">", " > ")) {
		if field == ">" {
			child = true
			continue
		}
		c := compound{child: child}
		child = false
		if name, pseudo, ok := strings.Cut(field, ":"); ok {
			if !strings.EqualFold(pseudo, "link") {
				return nil, 0, false
			}
			field, c.link = name, true
			weight += 100
		}
		at := strings.IndexAny(field, ".#")
		if at < 0 {
			at = len(field)
		}
		if c.tag = strings.ToLower(field[:at]); c.tag != "" {
			weight++
		}
		for rest := field[at:]; rest != ""; {
			end := strings.IndexAny(rest[1:], ".#") + 1
			if end == 0 {
				end = len(rest)
			}
			if rest[0] == '#' {
				if c.id != "" {
					return nil, 0, false
				}
				c.id, weight = rest[1:end], weight+10000
			} else {
				c.classes, weight = append(c.classes, rest[1:end]), weight+100
			}
			rest = rest[end:]
		}
		steps = append(steps, c)
	}
	return steps, weight, len(steps) > 0 && len(steps) <= 8
}

// key is what the rule is found by: a class, an id or a tag its element has.
func (c compound) key() string {
	switch {
	case c.id != "":
		return "#" + c.id
	case len(c.classes) > 0:
		return "." + c.classes[0]
	case c.tag != "":
		return c.tag
	default:
		return "a" // :link alone
	}
}

// element is what of an element selectors name, read from its attributes once.
type element struct {
	id      string
	classes map[string]bool
	opens   bool     // a link with an address
	keys    []string // what its rules are found by (compound.key), each once
}

// matcher tells which elements selectors pick, and how much work is left.
type matcher struct {
	read map[*html.Node]*element
	work int
}

func (m *matcher) element(n *html.Node) *element {
	if e := m.read[n]; e != nil {
		return e
	}
	e := &element{id: nodeAttr(n, "id"), classes: map[string]bool{}, opens: n.Data == "a" && nodeAttr(n, "href") != "", keys: []string{n.Data}}
	for class := range strings.FieldsSeq(nodeAttr(n, "class")) {
		if len(e.classes) == maxClasses {
			break
		}
		if !e.classes[class] {
			e.classes[class] = true
			e.keys = append(e.keys, "."+class)
		}
	}
	if e.id != "" {
		e.keys = append(e.keys, "#"+e.id)
	}
	m.read[n] = e
	return e
}

// on: the element is what one step names.
func (m *matcher) on(n *html.Node, c compound) bool {
	m.work -= 1 + len(c.classes)
	if n.Type != html.ElementNode || c.tag != "" && c.tag != n.Data {
		return false
	}
	e := m.element(n)
	if c.link && !e.opens || c.id != "" && c.id != e.id {
		return false
	}
	for _, class := range c.classes {
		if !e.classes[class] {
			return false
		}
	}
	return true
}

// matches: the element is what the steps pick (false too when the work is used up).
func (m *matcher) matches(n *html.Node, steps []compound) bool {
	last := len(steps) - 1
	if m.work <= 0 || !m.on(n, steps[last]) {
		return false
	}
	if last == 0 {
		return true
	}
	for up := n.Parent; up != nil; up = up.Parent {
		if m.matches(up, steps[:last]) {
			return true
		}
		if steps[last].child {
			return false
		}
	}
	return false
}

func nodeAttr(n *html.Node, key string) string {
	for _, a := range n.Attr {
		if a.Key == key {
			return a.Val
		}
	}
	return ""
}

// setStyle sets an element's style attribute, or takes it off.
func setStyle(n *html.Node, style string) {
	for i, a := range n.Attr {
		if a.Key != "style" {
			continue
		}
		if style == "" {
			n.Attr = append(n.Attr[:i], n.Attr[i+1:]...)
		} else {
			n.Attr[i].Val = style
		}
		return
	}
	if style != "" {
		n.Attr = append(n.Attr, html.Attribute{Key: "style", Val: style})
	}
}
