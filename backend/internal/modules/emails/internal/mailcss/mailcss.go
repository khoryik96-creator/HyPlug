// Package mailcss reads the styles of an email somebody else wrote (its style
// blocks and its style attributes, as Word, Excel, Outlook on the web, Gmail
// and Apple Mail write them) and gives back only what is safe to show.
//
// It never edits the text it was given: every value is read into its parts
// (comments taken out and escapes such as \75rl resolved first), each part is
// checked against what its property may hold, and the value is written again
// from those parts. So nothing it does not know can come out: no url(), no
// other function than a colour's, no @import, no "<", no backslash. What is
// refused is one declaration, one selector or one rule, never the whole block:
// losing p.MsoNormal {margin:0cm} is what made messages look unlike Outlook.
package mailcss

import (
	"regexp"
	"strings"
)

// Decl is one declaration, checked: its value is safe to write as it is.
type Decl struct {
	Name, Value string
	Important   bool
}

// Rule is a style block's rule, checked: its selectors and what they set.
type Rule struct {
	Selectors []string
	Decls     []Decl
}

const (
	maxDecls     = 200  // in one rule or style attribute
	maxSelectors = 100  // of one rule
	maxDepth     = 3    // of @media inside @media
	maxMedia     = 1000 // letters of the media a block is for
)

// Value is a property's value written again from its checked parts; false
// when the property is not one an email may set, or its value is not one the
// property may hold.
func Value(name, raw string) (string, bool) {
	check, ok := properties[strings.ToLower(name)]
	if !ok {
		return "", false
	}
	ts, ok := tokens(raw)
	if !ok || len(ts) == 0 {
		return "", false
	}
	if len(ts) == 1 && ts[0].kind == word && everywhere[ts[0].lower()] {
		return ts[0].text, true
	}
	return check(ts)
}

// Declarations are a style attribute's (or a rule's) declarations that are safe.
func Declarations(style string) []Decl {
	var out []Decl
	for i := 0; i < len(style) && len(out) < maxDecls; {
		end := scan(style, i, ";")
		if d, ok := declaration(style[i:end]); ok {
			out = append(out, d)
		}
		i = end + 1
	}
	return out
}

func declaration(s string) (Decl, bool) {
	colon := scan(s, 0, ":")
	if colon >= len(s) {
		return Decl{}, false
	}
	name := strings.ToLower(strings.TrimSpace(withoutComments(s[:colon])))
	if properties[name] == nil {
		return Decl{}, false
	}
	value, important := s[colon+1:], false
	if bang := scan(value, 0, "!"); bang < len(value) {
		if !strings.EqualFold(strings.TrimSpace(withoutComments(value[bang+1:])), "important") {
			return Decl{}, false
		}
		value, important = value[:bang], true
	}
	clean, ok := Value(name, value)
	return Decl{Name: name, Value: clean, Important: important}, ok
}

// Style writes declarations as a style attribute's value.
func Style(decls []Decl) string {
	var b strings.Builder
	for i, d := range decls {
		if i > 0 {
			b.WriteString("; ")
		}
		b.WriteString(d.Name + ": " + d.Value)
		if d.Important {
			b.WriteString(" !important")
		}
	}
	return b.String()
}

// Sheet is a message's style block (and the media its element names, if any),
// written again from its safe rules, at most limit bytes: a longer one stops
// at the end of a rule.
func Sheet(css, media string, limit int) string {
	var b strings.Builder
	eachRule(css, media, func(media string, r Rule) bool {
		text := strings.Join(r.Selectors, ", ") + " { " + Style(withFallback(r.Decls)) + " }"
		if media != "" {
			text = "@media " + media + " { " + text + " }"
		}
		if b.Len()+len(text)+1 > limit {
			return false
		}
		b.WriteString(text + "\n")
		return true
	})
	return strings.TrimSpace(b.String())
}

// Attribute is a style attribute's value written again from what is safe in
// it, for showing the message ("" when nothing is).
func Attribute(style string) string { return Style(withFallback(Declarations(style))) }

// eachRule gives each safe rule of a style block, in order, with the media it
// is for ("" for every), until emit says to stop.
func eachRule(css, media string, emit func(media string, r Rule) bool) {
	if strings.TrimSpace(media) != "" {
		if media = mediaQuery(media); media == "" {
			return
		}
	}
	rules(withoutMarkers(css), media, 0, emit)
}

func rules(css, media string, depth int, emit func(media string, r Rule) bool) bool {
	for i := 0; i < len(css); {
		if c := css[i]; c == ';' || c == '}' || isSpace(c) {
			i++
			continue
		}
		if strings.HasPrefix(css[i:], "/*") {
			i = commentEnd(css, i)
			continue
		}
		stops := "{"
		if css[i] == '@' {
			stops = "{;" // @import and the like end at a semicolon
		}
		open := scan(css, i, stops)
		if open >= len(css) {
			return true
		}
		if css[open] == ';' {
			i = open + 1
			continue
		}
		end := scan(css, open+1, "}")
		prelude, block := strings.TrimSpace(withoutComments(css[i:open])), css[open+1:end]
		i = end + 1
		if strings.HasPrefix(prelude, "@") {
			// Only @media: never @import, @font-face, @page, @supports or one not known.
			inner, ok := cutMedia(prelude)
			if !ok || depth >= maxDepth {
				continue
			}
			if inner = mediaQuery(inner); inner == "" {
				continue
			}
			if media != "" && media != inner {
				if strings.Contains(media, ",") || strings.Contains(inner, ",") {
					continue // two lists do not join into one
				}
				inner = media + " and " + strings.TrimPrefix(strings.TrimPrefix(inner, "only screen and "), "screen and ")
				if mediaQuery(inner) == "" {
					continue
				}
			}
			if !rules(block, inner, depth+1, emit) {
				return false
			}
			continue
		}
		r := Rule{Selectors: selectors(prelude), Decls: Declarations(block)}
		if len(r.Selectors) > 0 && len(r.Decls) > 0 && !emit(media, r) {
			return false
		}
	}
	return true
}

func cutMedia(prelude string) (string, bool) {
	if len(prelude) < len("@media") || !strings.EqualFold(prelude[:len("@media")], "@media") {
		return "", false
	}
	rest := prelude[len("@media"):]
	return rest, rest != "" && (isSpace(rest[0]) || rest[0] == '(')
}

// What wraps a style block for apps that read none: Word, Excel and Outlook
// put all of theirs inside <!-- -->. A part written for one app only (between
// [if …] and [endif]) goes with its condition, as browsers leave it out;
// one shown to every other app ([if !mso]> <!-->) stays.
var (
	shownCondition  = regexp.MustCompile(`(?i)<!--\[if[^\]<>]*\]>\s*(?:<!-->|<!--\s*-->)|<!--<!\[endif\]-->`)
	hiddenCondition = regexp.MustCompile(`(?is)<!--\s*\[if[^\]<>]*\]>.*?<!\[endif\]\s*-->`)
	openCondition   = regexp.MustCompile(`(?i)<!\[(?:if[^\]<>]*|endif)\]>`)
	markers         = strings.NewReplacer("<!--", " ", "-->", " ", "<![CDATA[", " ", "]]>", " ")
)

func withoutMarkers(css string) string {
	if !strings.ContainsAny(css, "<>") {
		return css
	}
	css = shownCondition.ReplaceAllString(css, " ")
	css = hiddenCondition.ReplaceAllString(css, " ")
	css = openCondition.ReplaceAllString(css, " ")
	return markers.Replace(css)
}

// Selectors as messages write them: tags, classes, ids, attributes (Outlook
// on the web's [class*="x_"]) and the pseudo-classes that only pick elements.
const (
	selName = `-?[_a-zA-Z\x{A0}-\x{FFFD}][\w\x{A0}-\x{FFFD}-]*`
	selPart = `(?:[.#]` + selName +
		`|\[\s*[a-zA-Z][\w-]*\s*(?:[~|^$*]?=\s*(?:"[^"\\<>]*"|'[^'\\<>]*'|[\w-]+)\s*(?:[isIS]\s*)?)?\]` +
		`|:(?i:link|visited|hover|active|focus|root|empty|(?:first|last|only)-(?:child|of-type)|nth-(?:last-)?(?:child|of-type)\(\s*[0-9nevod+\s-]{1,12}\)))`
	selOne = `(?:(?:\*|[a-zA-Z][\w-]*)` + selPart + `*|` + selPart + `+)`
)

var selector = regexp.MustCompile(`^` + selOne + `(?:(?:\s*[>+~]\s*|\s+)` + selOne + `)*$`)

// selectors are a rule's selectors that are understood; one that is not (an
// app's own, an escape) is left out and the others stay.
func selectors(prelude string) []string {
	var out []string
	for i := 0; i <= len(prelude) && len(out) < maxSelectors; {
		end := scan(prelude, i, ",")
		s := strings.Join(strings.Fields(prelude[i:end]), " ")
		if len(s) <= 300 && selector.MatchString(s) {
			out = append(out, s)
		}
		i = end + 1
	}
	return out
}

// The media a message may set styles for: screens of a width. Not a dark
// screen's (the message is always shown on white) nor paper's.
var mediaOne = regexp.MustCompile(`^(?:(?:only )?(?:all|screen)|` + mediaFeature + `)(?: and ` + mediaFeature + `)*$`)

const mediaFeature = `\((?:(?:min-|max-)?(?:device-)?width: ?[0-9]{1,5}(?:\.[0-9]{1,4})?(?:px|em|rem)|orientation: ?(?:portrait|landscape))\)`

var mediaSpaces = strings.NewReplacer("( ", "(", " )", ")", " :", ":")

// mediaQuery is the media a block is for, written again from what is known in
// it; "" when nothing is, or it is far longer than any app writes.
func mediaQuery(raw string) string {
	if len(raw) > maxMedia {
		return ""
	}
	var out []string
	for _, q := range strings.Split(strings.ToLower(raw), ",") {
		q = mediaSpaces.Replace(strings.Join(strings.Fields(q), " "))
		if len(q) <= 200 && mediaOne.MatchString(q) {
			out = append(out, q)
		}
	}
	return strings.Join(out, ", ")
}
