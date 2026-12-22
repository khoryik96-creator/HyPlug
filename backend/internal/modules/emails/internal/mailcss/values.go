package mailcss

import (
	"regexp"
	"strings"
)

// check is what a property may hold: its value written again from its parts.
type check func(ts []token) (string, bool)

// part is one part of a value, as it is written again.
type part func(t token) (string, bool)

// everywhere are the words any property may be.
var everywhere = set("inherit initial unset revert")

// properties are what an email's styles may set: how its text, tables and
// spacing look. None places anything on the page (position, z-index, top,
// transform), hides behind a filter, or loads (pictures, fonts, content).
// These are for a message read in its own frame; a draft, on HyPlug's own
// page, keeps fewer (outlook_quote.go).
var properties = map[string]check{
	"color":            one(colour),
	"background-color": one(colour),
	"background":       background,
	"background-image": one(either(words("none"), gradient)),

	"font":            font,
	"font-family":     family,
	"font-size":       one(fontSize),
	"font-weight":     one(weight),
	"font-style":      one(words("normal italic oblique")),
	"font-variant":    one(words("normal none small-caps")),
	"line-height":     one(lineHeight),
	"letter-spacing":  one(either(words("normal"), anyLength)),
	"word-spacing":    one(either(words("normal"), anyLength)),
	"text-align":      one(words("left right center justify start end")),
	"text-indent":     one(anyLength),
	"text-transform":  one(words("none uppercase lowercase capitalize")),
	"vertical-align":  one(either(words("baseline sub super top text-top middle bottom text-bottom"), anyLength)),
	"direction":       one(words("ltr rtl")),
	"white-space":     one(words("normal nowrap pre pre-wrap pre-line break-spaces")),
	"word-break":      one(words("normal break-all keep-all break-word")),
	"word-wrap":       one(words("normal break-word anywhere")),
	"overflow-wrap":   one(words("normal break-word anywhere")),
	"text-decoration": upTo(5, either(decoration, colour, length)),

	// What a browser of today writes for white-space, in text copied from a page or a chat.
	"white-space-collapse": one(words("collapse preserve preserve-breaks preserve-spaces break-spaces")),
	"text-wrap-mode":       one(words("wrap nowrap")),
	"text-wrap":            one(words("wrap nowrap balance pretty stable")),

	"text-decoration-line":  upTo(4, words("none underline overline line-through")),
	"text-decoration-style": one(words("solid double dotted dashed wavy")),
	"text-decoration-color": one(colour),

	"margin": upTo(4, either(words("auto"), anyLength)), "padding": upTo(4, length),
	"border": line, "border-color": upTo(4, lineColour), "border-style": upTo(4, lineStyle), "border-width": upTo(4, lineWidth),
	"border-radius":   upTo(4, length),
	"border-collapse": one(words("collapse separate")),
	"border-spacing":  upTo(2, length),
	"table-layout":    one(words("auto fixed")),
	"empty-cells":     one(words("show hide")),

	"width": one(size), "min-width": one(size), "max-width": one(size),
	"height": one(size), "min-height": one(size), "max-height": one(size),
	"box-sizing": one(words("border-box content-box")),

	"display": one(words("none block inline inline-block contents flex inline-flex list-item table inline-table table-caption table-cell " +
		"table-column table-column-group table-row table-row-group table-header-group table-footer-group")),
	"visibility": one(words("visible hidden collapse")),
	"float":      one(words("left right none")),
	"clear":      one(words("left right both none")),

	// A box laid out in a row or a column: as one with display: flex, or not at all.
	"flex-direction": one(words("row row-reverse column column-reverse")), "flex-wrap": one(words("nowrap wrap wrap-reverse")),
	"flex-flow":       upTo(2, words("row row-reverse column column-reverse nowrap wrap wrap-reverse")),
	"justify-content": one(placed), "align-content": one(placed), "align-items": one(placed), "align-self": one(placed),
	"gap": upTo(2, spaced), "row-gap": one(spaced), "column-gap": one(spaced),
	"flex": upTo(3, either(size, words("content"), plainNumber)), "flex-basis": one(either(size, words("content"))),
	"flex-grow": one(plainNumber), "flex-shrink": one(plainNumber), "order": one(wholeNumber),

	// What a box holds that is larger than it, and a preview line made to be seen only in a list of messages.
	"overflow": upTo(2, words(overflows)), "overflow-x": one(words(overflows)), "overflow-y": one(words(overflows)),
	"text-overflow": one(words("clip ellipsis")),
	"opacity":       one(opacity),

	"list-style":          upTo(2, either(listType, words("inside outside"))),
	"list-style-type":     one(listType),
	"list-style-position": one(words("inside outside")),
}

func init() {
	// By the way the text runs, as a browser writes them in what is copied from a page.
	for _, run := range []string{"-block", "-inline"} {
		properties["margin"+run], properties["padding"+run] = upTo(2, either(words("auto"), anyLength)), upTo(2, length)
		for _, end := range []string{"-start", "-end"} {
			properties["margin"+run+end], properties["padding"+run+end] = one(either(words("auto"), anyLength)), one(length)
		}
	}
	for _, side := range []string{"top", "right", "bottom", "left"} {
		properties["margin-"+side] = one(either(words("auto"), anyLength))
		properties["padding-"+side] = one(length)
		properties["border-"+side] = line
		properties["border-"+side+"-color"] = one(lineColour)
		properties["border-"+side+"-style"] = one(lineStyle)
		properties["border-"+side+"-width"] = one(lineWidth)
	}
}

func set(list string) map[string]bool {
	out := map[string]bool{}
	for _, w := range strings.Fields(list) {
		out[w] = true
	}
	return out
}

func one(p part) check { return upTo(1, p) }

func upTo(n int, p part) check {
	return func(ts []token) (string, bool) {
		if len(ts) > n {
			return "", false
		}
		out := make([]string, len(ts))
		for i, t := range ts {
			v, ok := p(t)
			if !ok {
				return "", false
			}
			out[i] = v
		}
		return strings.Join(out, " "), true
	}
}

func either(ps ...part) part {
	return func(t token) (string, bool) {
		for _, p := range ps {
			if v, ok := p(t); ok {
				return v, true
			}
		}
		return "", false
	}
}

func words(list string) part {
	allowed := set(list)
	return func(t token) (string, bool) { return t.text, t.kind == word && allowed[t.lower()] }
}

// units are the lengths a message may use. Not the window's height (vh): the
// message's frame is as tall as the message, so it would grow for ever.
var units = set("px pt pc in cm mm q em rem ex ch vw %")

func anyLength(t token) (string, bool) {
	return t.text, t.kind == number && (units[t.unit] || t.unit == "" && strings.Trim(t.text, "+-0.") == "")
}

func length(t token) (string, bool) {
	v, ok := anyLength(t)
	return v, ok && !strings.HasPrefix(v, "-")
}

var (
	size       = either(words("auto none fit-content max-content min-content"), length)
	fontSize   = either(words("xx-small x-small small medium large x-large xx-large smaller larger"), length)
	lineHeight = either(words("normal"), plainNumber, length)
	lineWidth  = either(words("thin medium thick"), length)
	lineStyle  = words("none hidden dotted dashed solid double groove ridge inset outset")
	decoration = words("none underline overline line-through solid double dotted dashed wavy")
	placed     = words("normal stretch start end center left right flex-start flex-end self-start self-end baseline space-between space-around space-evenly auto")
	spaced     = either(words("normal"), length)
	listType   = words("none disc circle square decimal decimal-leading-zero lower-alpha upper-alpha lower-latin upper-latin lower-roman upper-roman lower-greek")
)

const overflows = "visible hidden clip scroll auto"

func opacity(t token) (string, bool) {
	return t.text, t.kind == number && (t.unit == "" || t.unit == "%") && !strings.HasPrefix(t.text, "-")
}

var whole = regexp.MustCompile(`^-?[0-9]{1,4}$`)

func wholeNumber(t token) (string, bool) {
	return t.text, t.kind == number && whole.MatchString(t.text)
}

func plainNumber(t token) (string, bool) {
	return t.text, t.kind == number && t.unit == "" && !strings.HasPrefix(t.text, "-")
}

var weightNumber = regexp.MustCompile(`^[1-9][0-9]{0,2}$`)

func weight(t token) (string, bool) {
	if t.kind == number {
		return t.text, weightNumber.MatchString(t.text)
	}
	return words("normal bold bolder lighter")(t)
}

var (
	hexColour   = regexp.MustCompile(`^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$`)
	colourCalls = set("rgb rgba hsl hsla")
	colourArgs  = regexp.MustCompile(`^[0-9.,%/\s+-]{1,60}$`)
)

// colour is a colour: its name, #rgb, rgb() or hsl(). A system's own (Word
// and Excel write windowtext and window) as the plain colour it is in Outlook.
func colour(t token) (string, bool) {
	switch t.kind {
	case word:
		if plain := systemColours[t.lower()]; plain != "" {
			return plain, true
		}
		return t.text, colourNames[t.lower()]
	case hash:
		return t.text, hexColour.MatchString(t.text)
	case call:
		return t.name + "(" + strings.Join(strings.Fields(t.args), " ") + ")", colourCalls[strings.ToLower(t.name)] && colourArgs.MatchString(t.args)
	default:
		return "", false
	}
}

func lineColour(t token) (string, bool) {
	if t.kind == word && t.lower() == "auto" { // Word's "automatic"
		return "black", true
	}
	return colour(t)
}

// line is a border as every app writes it, in any order: "solid windowtext
// 1.0pt" (Word), ".5pt solid windowtext" (Excel), "medium none".
func line(ts []token) (string, bool) {
	var out []string
	kinds := []part{lineWidth, lineStyle, lineColour}
	for _, t := range ts {
		found := false
		for i, p := range kinds {
			if p == nil {
				continue
			}
			if v, ok := p(t); ok {
				out, kinds[i], found = append(out, v), nil, true // each once
				break
			}
		}
		if !found {
			return "", false
		}
	}
	return strings.Join(out, " "), true
}

// background is the shorthand's colour and gradient: a picture in it is left
// out and the colour under it stays (what Outlook shows until it loads one).
func background(ts []token) (string, bool) {
	shade, under := "", ""
	for _, t := range ts {
		if v, ok := colour(t); ok {
			if under != "" {
				return "", false
			}
			under = v
		} else if v, ok := gradient(t); ok && shade == "" {
			shade = v
		}
	}
	if shade == "" && under == "" {
		return "none", len(ts) == 1 && ts[0].lower() == "none"
	}
	return strings.TrimSpace(shade + " " + under), true
}

var (
	gradients = set("linear-gradient radial-gradient repeating-linear-gradient repeating-radial-gradient")
	angles    = set("deg turn rad grad")
	direction = words("to at top right bottom left center circle ellipse closest-side closest-corner farthest-side farthest-corner")
)

// gradient is a shade from one colour to another (a newsletter's header, with
// white words on it): drawn, never loaded.
func gradient(t token) (string, bool) {
	if t.kind != call || !gradients[strings.ToLower(t.name)] {
		return "", false
	}
	ts, ok := tokens(t.args)
	if !ok || len(ts) == 0 {
		return "", false
	}
	step := either(colour, anyLength, direction, func(t token) (string, bool) { return t.text, t.kind == number && angles[t.unit] })
	var b strings.Builder
	for i, t := range ts {
		if t.kind == comma {
			b.WriteString(",")
			continue
		}
		v, ok := step(t)
		if !ok {
			return "", false
		}
		if i > 0 {
			b.WriteString(" ")
		}
		b.WriteString(v)
	}
	return strings.ToLower(t.name) + "(" + b.String() + ")", true
}

var fontName = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N} _.&+-]{0,63}$`)

// family is a list of fonts, each quoted or not; a name that could not be one is left out.
func family(ts []token) (string, bool) {
	var out, name []string
	bad, isQuoted := false, false
	end := func() {
		n := strings.TrimSpace(strings.Join(name, " "))
		switch {
		case bad || !fontName.MatchString(n):
		case isQuoted:
			out = append(out, `"`+n+`"`)
		default:
			out = append(out, n)
		}
		name, bad, isQuoted = nil, false, false
	}
	for _, t := range ts {
		switch t.kind {
		case comma:
			end()
		case quoted:
			bad = bad || len(name) > 0
			name, isQuoted = append(name, t.text), true
		case word:
			bad = bad || isQuoted
			name = append(name, t.text)
		default:
			bad = true
		}
	}
	end()
	return strings.Join(out, ", "), len(out) > 0
}

var beforeSize = either(words("normal italic oblique small-caps bold bolder lighter condensed expanded"), func(t token) (string, bool) {
	return t.text, t.kind == number && t.unit == "" && weightNumber.MatchString(t.text)
})

// font is the shorthand: style and weight, the size (and the lines' height), the fonts.
func font(ts []token) (string, bool) {
	var out []string
	for i, t := range ts {
		if v, ok := beforeSize(t); ok && i < 4 {
			out = append(out, v)
			continue
		}
		v, ok := fontSize(t)
		if !ok {
			return "", false
		}
		rest := ts[i+1:]
		if len(rest) > 1 && rest[0].kind == slash {
			h, ok := lineHeight(rest[1])
			if !ok {
				return "", false
			}
			v, rest = v+"/"+h, rest[2:]
		}
		fonts, ok := family(rest)
		return strings.Join(append(out, v, fonts), " "), ok
	}
	return "", false
}

var (
	generic  = regexp.MustCompile(`(?i)(?:^|[\s,])(?:sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+|inherit|initial|unset|revert)\s*$`)
	serifs   = regexp.MustCompile(`(?i)times|georgia|cambria|garamond|palatino|book antiqua|bookman|century|baskerville|didot|bodoni|serif|song|ming|batang`)
	mono     = regexp.MustCompile(`(?i)courier|consolas|mono|menlo|lucida console`)
	pictures = regexp.MustCompile(`(?i)symbol|wingdings|webdings|emoji`)
	emoji    = regexp.MustCompile(`(?i)"Segoe UI Emoji"|Segoe UI Emoji`)
)

// Fonts is a list of fonts that ends in a kind of font, so a reader without
// Calibri or Aptos (a Mac, a phone) sees a font of its kind, not Times; and
// Windows' coloured emoji come with a Mac's and Android's.
func Fonts(list string) string {
	if emoji.MatchString(list) && !strings.Contains(list, "Color Emoji") {
		list = emoji.ReplaceAllString(list, `"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"`)
	}
	switch {
	case list == "" || generic.MatchString(list) || pictures.MatchString(list):
		return list
	case mono.MatchString(list):
		return list + ", monospace"
	case serifs.MatchString(list):
		return list + ", serif"
	default:
		return list + ", sans-serif"
	}
}

func withFallback(decls []Decl) []Decl {
	for i := range decls {
		if decls[i].Name == "font-family" || decls[i].Name == "font" {
			decls[i].Value = Fonts(decls[i].Value)
		}
	}
	return decls
}

// systemColours are the desktop's colours that Office writes, as Windows has them.
var systemColours = map[string]string{
	"windowtext": "black", "window": "white", "windowframe": "#646464", "canvas": "white", "canvastext": "black",
	"buttonface": "#f0f0f0", "buttontext": "black", "buttonhighlight": "white", "buttonshadow": "#a0a0a0",
	"threedface": "#f0f0f0", "threedshadow": "#a0a0a0", "threeddarkshadow": "#696969", "threedhighlight": "white", "threedlightshadow": "#e3e3e3",
	"captiontext": "black", "activecaption": "#99b4d1", "inactivecaption": "#bfcddb", "inactivecaptiontext": "black",
	"activeborder": "#b4b4b4", "inactiveborder": "#f4f7fc", "appworkspace": "#ababab", "background": "black", "scrollbar": "#c8c8c8",
	"graytext": "#6d6d6d", "highlight": "#0078d7", "highlighttext": "white", "infobackground": "#ffffe1", "infotext": "black",
	"menu": "#f0f0f0", "menutext": "black", "linktext": "#0563c1", "visitedtext": "#954f72",
}

var colourNames = set(`transparent currentcolor aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod
darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue
darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen
fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender
lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink
lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon
mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen
paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown
salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle
tomato turquoise violet wheat white whitesmoke yellow yellowgreen`)
