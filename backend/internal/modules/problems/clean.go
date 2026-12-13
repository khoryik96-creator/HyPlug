package problems

// Cleaning a problem's texts before they are kept: what could name or reach
// a person, or show money, is taken out. Pure functions (unit tested).

import (
	"net/url"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

var (
	// A database refusing a value says the value: invalid input syntax for type uuid: "…".
	pgValueRe = regexp.MustCompile(`(invalid input (?:syntax|value) for [^:"\n]{1,60}: )"[^"\n]*"`)
	// A link of any kind (https, wss, postgres, smtp, chrome-extension…): a
	// password or token in it is taken out with its query (cleanLink).
	linkRe = regexp.MustCompile("(?i)\\b[a-z][a-z0-9+.\\-]{0,30}://[^\\s\"'<>()\\[\\]{}`]+")
	// Control characters (a NUL cannot even be kept); tabs and lines stay.
	controlRe = regexp.MustCompile(`[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]`)
	// A query string anywhere: ?name=value…, up to the next space or quote.
	queryRe = regexp.MustCompile(`\?[^\s"'<>()=?]*=[^\s"'<>()]*`)
	emailRe = regexp.MustCompile(`(?i)[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}`)
	// A record's ID (cand_01h…): kept as its kind.
	idRe   = regexp.MustCompile(`\b([a-z]{2,8})_[0-9a-hjkmnp-tv-z]{26}\b`)
	uuidRe = regexp.MustCompile(`(?i)\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`)
	dateRe = regexp.MustCompile(`\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?`)
	hexRe  = regexp.MustCompile(`(?i)\b[0-9a-f]{16,}\b`)
	// A long run of letters and digits (a token, a key): checked by isToken.
	tokenRe = regexp.MustCompile(`[A-Za-z0-9_\-]{32,}`)
	phoneRe = regexp.MustCompile(`\+?\d[\d\s().\-]{6,}\d`)
	longRe  = regexp.MustCompile(`\d{5,}`)
	spaceRe = regexp.MustCompile(`[ \t\r\f\v]+`)
	// Where in a script a stack frame is (CandidateDetail-1a2b.js:41:2210):
	// a line and column, no person's figures; kept for the helper.
	positionRe = regexp.MustCompile(`\.(?:m?js|jsx|tsx?|go|py)(?::\d{1,7}){1,2}\b`)
	groupRe    = regexp.MustCompile(`\d+`)
)

// Redact cleans one text: no email, phone number (8 digits or more), date,
// long number (5 digits or more), amount of money (a currency, "k", thousands
// commas, four figures that are no year, an amount in words), salary figure
// (from a salary word to the end of its line), query string, record ID or
// token is left, and a link keeps only its address and path. Spaces are
// squeezed (lines are kept when lines is true) and the result is cut to
// max characters.
func Redact(text string, max int, lines bool) string {
	text = controlRe.ReplaceAllString(strings.ToValidUTF8(text, ""), "")
	text = strings.ReplaceAll(text, "%40", "@") // an address written in a link: nurul%40mail.example.my
	text = cutAtSpace(text, 4*max)              // bounded work; never half a word left behind
	text = pgValueRe.ReplaceAllString(text, `$1"[value removed]"`)
	text = linkRe.ReplaceAllStringFunc(text, cleanLink)
	text = queryRe.ReplaceAllString(text, "")
	text, positions := keepPositions(text)
	text = emailRe.ReplaceAllString(text, "[email removed]")
	text = idRe.ReplaceAllString(text, "${1}_[id]")
	text = uuidRe.ReplaceAllString(text, "[id]")
	text = dateRe.ReplaceAllString(text, "[date]")
	text = hexRe.ReplaceAllString(text, "[id]")
	text = tokenRe.ReplaceAllStringFunc(text, func(m string) string {
		if isToken(m) {
			return "[token removed]"
		}
		return m
	})
	text = phoneRe.ReplaceAllStringFunc(text, func(m string) string {
		if isPhone(m) {
			return "[phone removed]"
		}
		return m
	})
	text = redact.WithoutMoney(text) // salary lines, currencies, k, thousands commas
	text = longRe.ReplaceAllString(text, "[number removed]")
	text = redact.WithoutAmounts(text) // four figures that are no year, amounts in words
	for i, p := range positions {
		text = strings.Replace(text, placeholder(i), p, 1)
	}
	return squeeze(text, max, lines)
}

// keepPositions puts a placeholder (no figures in it, so nothing below takes
// it out) where each script position is, and returns them in order (26 at
// most; more are cleaned as any text).
func keepPositions(text string) (string, []string) {
	var kept []string
	text = positionRe.ReplaceAllStringFunc(text, func(m string) string {
		if len(kept) == 26 {
			return m
		}
		kept = append(kept, m)
		return placeholder(len(kept) - 1)
	})
	return text, kept
}

const placeholderLetters = "abcdefghijklmnopqrstuvwxyz"

func placeholder(i int) string { return "\x00pos" + placeholderLetters[i:i+1] + "\x00" }

// cleanLink keeps a link's scheme, host and path, the path's tokens taken
// out: never who signed in with it, its password, port or query.
func cleanLink(link string) string {
	u, err := url.Parse(link)
	if err != nil {
		return "[link removed]"
	}
	segments := strings.Split(u.EscapedPath(), "/")
	for i, s := range segments {
		if routeID(s) {
			segments[i] = "[token]"
		}
	}
	return u.Scheme + "://" + u.Hostname() + strings.Join(segments, "/") // no port, no query
}

// routeID says a path's part names a record or carries a secret: an ID, a
// number, a long hex or a token (20 characters or more with letters and
// digits, not a file's name).
func routeID(s string) bool {
	switch {
	case s == "":
		return false
	case idRe.MatchString(s) && idRe.FindString(s) == s, uuidRe.MatchString(s) && uuidRe.FindString(s) == s:
		return true
	case strings.Trim(s, "0123456789") == "":
		return true
	case len(s) >= 20 && !strings.Contains(s, ".") && isToken(s):
		return true
	}
	return false
}

// isToken: letters and digits mixed, as in a key or a token, not words.
func isToken(s string) bool {
	var letters, digits int
	for _, r := range s {
		switch {
		case unicode.IsDigit(r):
			digits++
		case unicode.IsLetter(r):
			letters++
		}
	}
	return digits >= 2 && letters >= 2
}

// isPhone tells a phone number (8 digits or more) from runs of years
// ("2019-2021") and versions.
func isPhone(m string) bool {
	n := 0
	for _, r := range m {
		if unicode.IsDigit(r) {
			n++
		}
	}
	if n < 8 {
		return false
	}
	for _, g := range groupRe.FindAllString(m, -1) {
		if len(g) != 4 || (g[:2] != "19" && g[:2] != "20") {
			return true
		}
	}
	return false
}

// cutAtSpace cuts text to at most n bytes, at a space, so no email, phone or
// token is cut in two (half of one would no longer be recognised).
func cutAtSpace(text string, n int) string {
	if len(text) <= n {
		return text
	}
	text = text[:n]
	if i := strings.LastIndexAny(text, " \t\n"); i > 0 {
		return text[:i]
	}
	return ""
}

// squeeze squeezes spaces (and lines, unless kept) and cuts to max characters.
func squeeze(text string, max int, lines bool) string {
	if !lines {
		text = strings.ReplaceAll(text, "\n", " ")
	}
	parts := strings.Split(text, "\n")
	kept := parts[:0]
	for _, p := range parts {
		if p = strings.TrimSpace(spaceRe.ReplaceAllString(p, " ")); p != "" {
			kept = append(kept, p)
		}
	}
	text = strings.Join(kept, "\n")
	if utf8.RuneCountInString(text) <= max {
		return text
	}
	r := []rune(text)
	return strings.TrimSpace(string(r[:max-1])) + "…"
}

// Route is the page a problem happened on, without what names a record or
// what it was given: #/candidates/cand_01h…?hl=SAP is #/candidates/:id.
func Route(route string) string {
	route = strings.ToValidUTF8(strings.TrimSpace(route), "")
	if i := strings.IndexAny(route, "?"); i >= 0 {
		route = route[:i]
	}
	segments := strings.Split(route, "/")
	for i, s := range segments {
		if routeID(s) {
			segments[i] = ":id"
		}
	}
	return Redact(strings.Join(segments, "/"), maxRoute, false)
}
