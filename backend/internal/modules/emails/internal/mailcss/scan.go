package mailcss

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

func isSpace(c byte) bool { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' }

// scan is where the first of stops is, from i, outside strings, brackets,
// comments, escapes and unquoted url( ); len(s) when there is none.
func scan(s string, i int, stops string) int {
	var closing []byte // of the brackets open
	for i < len(s) {
		c := s[i]
		if len(closing) == 0 && strings.IndexByte(stops, c) >= 0 {
			return i
		}
		switch c {
		case '\\':
			i += 2
			continue
		case '"', '\'':
			i = stringEnd(s, i)
			continue
		case '/':
			if strings.HasPrefix(s[i:], "/*") {
				i = commentEnd(s, i)
				continue
			}
		case '(':
			if end, ok := plainURLEnd(s, i); ok {
				i = end
				continue
			}
			closing = append(closing, ')')
		case '[':
			closing = append(closing, ']')
		case '{':
			closing = append(closing, '}')
		case ')', ']', '}':
			if n := len(closing); n > 0 && closing[n-1] == c {
				closing = closing[:n-1]
			}
		}
		i++
	}
	return len(s)
}

// commentEnd is just after the comment that starts at i.
func commentEnd(s string, i int) int {
	if end := strings.Index(s[i+2:], "*/"); end >= 0 {
		return i + 2 + end + 2
	}
	return len(s)
}

// stringEnd is just after the string that starts at i; a line's end ends it
// too, as in a browser.
func stringEnd(s string, i int) int {
	quote := s[i]
	for i++; i < len(s); i++ {
		switch s[i] {
		case '\\':
			i++
		case quote:
			return i + 1
		case '\n', '\r', '\f':
			return i
		}
	}
	return len(s)
}

// plainURLEnd is just after url(…) without quotes, whose "(" is at i: what
// is in it (quotes, //, ;) is its address, not styles.
func plainURLEnd(s string, i int) (int, bool) {
	if i < 3 || !strings.EqualFold(s[i-3:i], "url") {
		return 0, false
	}
	j := i + 1
	for j < len(s) && isSpace(s[j]) {
		j++
	}
	if j < len(s) && (s[j] == '"' || s[j] == '\'') {
		return 0, false
	}
	for ; j < len(s) && s[j] != ')'; j++ {
		if s[j] == '\\' {
			j++
		}
	}
	return min(j+1, len(s)), true
}

func withoutComments(s string) string {
	if !strings.Contains(s, "/*") {
		return s
	}
	var b strings.Builder
	for i := 0; i < len(s); {
		switch {
		case strings.HasPrefix(s[i:], "/*"):
			i = commentEnd(s, i)
			b.WriteByte(' ')
		case s[i] == '"' || s[i] == '\'':
			end := stringEnd(s, i)
			b.WriteString(s[i:end])
			i = end
		default:
			b.WriteByte(s[i])
			i++
		}
	}
	return b.String()
}

type kind int

const (
	word   kind = iota // red, solid, Calibri
	number             // 11.0pt, 107%, 1.5, 0
	hash               // #FFC000
	quoted             // "Segoe UI"
	call               // rgb(31, 73, 125)
	comma
	slash
)

// token is a part of a value, its escapes resolved.
type token struct {
	kind kind
	text string // as written; a call's with its name and brackets, a quoted one's without quotes
	name string // a call's name
	args string // what a call was given, as written
	unit string // a number's, lower case ("" for none, "%")
}

func (t token) lower() string { return strings.ToLower(t.text) }

var numberRe = regexp.MustCompile(`^[+-]?(?:[0-9]{1,6}(?:\.[0-9]{0,12})?|\.[0-9]{1,12})`)

const maxTokens = 64 // in one value

// tokens reads a value into its parts; false when it holds anything else.
func tokens(s string) ([]token, bool) {
	var out []token
	for i := 0; i < len(s); {
		if len(out) > maxTokens {
			return nil, false
		}
		c := s[i]
		switch {
		case isSpace(c):
			i++
		case strings.HasPrefix(s[i:], "/*"):
			i = commentEnd(s, i)
		case c == ',':
			out = append(out, token{kind: comma})
			i++
		case c == '/':
			out = append(out, token{kind: slash})
			i++
		case c == '"' || c == '\'':
			end := stringEnd(s, i)
			if end-i < 2 || s[end-1] != c {
				return nil, false
			}
			text, _ := unescape(s[i+1:end-1], func(rune) bool { return true })
			out = append(out, token{kind: quoted, text: text})
			i = end
		case c == '#':
			text, n := unescape(s[i+1:], nameRune)
			out = append(out, token{kind: hash, text: "#" + text})
			i += 1 + n
		default:
			if m := numberRe.FindString(s[i:]); m != "" {
				i += len(m)
				unit, n := "", 0
				if i < len(s) && s[i] == '%' {
					unit, n = "%", 1
				} else {
					unit, n = unescape(s[i:], nameRune)
				}
				out = append(out, token{kind: number, text: m + unit, unit: strings.ToLower(unit)})
				i += n
				continue
			}
			text, n := unescape(s[i:], nameRune)
			if n == 0 {
				return nil, false
			}
			start := i
			i += n
			if i >= len(s) || s[i] != '(' {
				out = append(out, token{kind: word, text: text})
				continue
			}
			end, plain := plainURLEnd(s, i)
			if !plain {
				if end = scan(s, i+1, ")"); end >= len(s) {
					return nil, false
				}
				end++
			}
			out = append(out, token{kind: call, text: s[start:end], name: text, args: strings.TrimSuffix(s[i+1:end], ")")})
			i = end
		}
	}
	return out, true
}

func nameRune(r rune) bool {
	return r == '-' || r == '_' || r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r > 0x9f
}

func hexDigit(c byte) (rune, bool) {
	switch {
	case c >= '0' && c <= '9':
		return rune(c - '0'), true
	case c >= 'a' && c <= 'f':
		return rune(c-'a') + 10, true
	case c >= 'A' && c <= 'F':
		return rune(c-'A') + 10, true
	default:
		return 0, false
	}
}

// unescape reads s while in says a character belongs, resolving CSS escapes
// (\75 is u), and gives how much of s it read.
func unescape(s string, in func(rune) bool) (string, int) {
	var b strings.Builder
	i := 0
	for i < len(s) {
		r, size := utf8.DecodeRuneInString(s[i:])
		if r != '\\' {
			if !in(r) {
				break
			}
			b.WriteRune(r)
			i += size
			continue
		}
		i++
		if i >= len(s) {
			break
		}
		n, code := 0, rune(0)
		for n < 6 && i+n < len(s) {
			d, ok := hexDigit(s[i+n])
			if !ok {
				break
			}
			code = code<<4 | d
			n++
		}
		if n == 0 { // the character itself (a line's end: nothing)
			r, size = utf8.DecodeRuneInString(s[i:])
			if r != '\n' && r != '\r' && r != '\f' {
				b.WriteRune(r)
			}
			i += size
			continue
		}
		i += n
		if i < len(s) && isSpace(s[i]) {
			i++
		}
		if code == 0 || !utf8.ValidRune(code) {
			code = unicode.ReplacementChar
		}
		b.WriteRune(code)
	}
	return b.String(), i
}
