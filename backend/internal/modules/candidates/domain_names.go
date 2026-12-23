package candidates

// The name rule of the one duplicate check (1.192.0): whether two names are
// one person's as people write them. Plain functions, unit-tested in
// domain_test.go.

import (
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// SameName reports whether two names are one person's as people write them
// (the one duplicate check: the same phone joins only when the names agree,
// 1.192.0). Order, case and accents aside; without bin, binti, bt, b., a/l,
// a/p, s/o, d/o, anak and a title before the name (Encik, Dr, Haji); Mohd
// for Muhammad; an initial for a name ("M. Farid" is "Muhammad Farid"); a
// name written as one word or two ("Nurulhuda", "Nurul Huda"). Every word of
// the shorter name must be one of the longer's (a chat saved as "Mei" is Tan
// Mei Ling), and one of them a whole name that is more than a common first
// part (Muhammad, Nur, Siti alone are too many people). When both names say
// whose child they are (bin, binti, a/l...), each part is compared with the
// same part only: Ahmad bin Ismail and Ismail bin Ahmad are a son and his
// father, who may share a number. When only one says it, the other must
// agree with the given name too, not with the father's alone: "Ismail"
// sending Ahmad bin Ismail's CV is most likely his father. An empty name
// agrees with none.
func SameName(a, b string) bool {
	same, strong := namesAgree(a, b, initialOf)
	return same && strong
}

// AnotherName reports whether two names are clearly two people's, for two
// with one email address or LinkedIn profile (1.261.0): that already says
// they may be one person, so a short form ("Ben" for Benjamin) and a common
// first part alone ("Siti" for Siti Aminah) are no other name here. A name
// not known is none.
func AnotherName(a, b string) bool {
	for _, name := range []string{a, b} {
		if given, father := nameParts(name); len(given)+len(father) == 0 {
			return false
		}
	}
	same, _ := namesAgree(a, b, shortOf)
	return !same
}

// namesAgree reports whether two names agree, a word also with a short one
// for it, and strong as wordsAgree does.
func namesAgree(a, b string, short func(a, b string) bool) (same, strong bool) {
	x, xFather := nameParts(a)
	y, yFather := nameParts(b)
	if len(x) > 0 && len(y) > 0 && len(xFather) > 0 && len(yFather) > 0 {
		given, strongGiven := wordsAgree(x, y, short)
		father, strongFather := wordsAgree(xFather, yFather, short)
		return given && father, strongGiven || strongFather
	}
	if len(xFather) > 0 && len(x) > 0 && len(yFather) == 0 && !agreesWithGiven(y, x, short) ||
		len(yFather) > 0 && len(y) > 0 && len(xFather) == 0 && !agreesWithGiven(x, y, short) {
		return false, false
	}
	return wordsAgree(append(x, xFather...), append(y, yFather...), short)
}

// agreesWithGiven reports whether a word of a name written without the
// father's is one of the given name's (whole, or short for it).
func agreesWithGiven(plain, given []string, short func(a, b string) bool) bool {
	plain, given = joinSplitWords(plain, given), joinSplitWords(given, plain)
	for _, w := range plain {
		for _, v := range given {
			if w == v || short(w, v) {
				return true
			}
		}
	}
	return false
}

// wordsAgree reports whether every word of the shorter of two names is one
// of the longer's (whole, or short for it), and strong when one of the
// words that agree is a whole name more than a common first part.
func wordsAgree(x, y []string, short func(a, b string) bool) (same, strong bool) {
	if len(x) == 0 || len(y) == 0 {
		return false, false
	}
	if strings.Join(x, "") == strings.Join(y, "") && len(strings.Join(x, "")) > 1 {
		return true, hasStrongWord(x)
	}
	x, y = joinSplitWords(x, y), joinSplitWords(y, x)
	if len(x) > len(y) {
		x, y = y, x
	}
	used := make([]bool, len(y))
	matched := make([]bool, len(x))
	// Whole words first, then initials against what is left.
	for i, w := range x {
		for j, v := range y {
			if !used[j] && w == v {
				used[j], matched[i] = true, true
				strong = strong || (len([]rune(w)) > 1 && !commonFirstPart[w])
				break
			}
		}
	}
	for i, w := range x {
		for j, v := range y {
			if !matched[i] && !used[j] && short(w, v) {
				used[j], matched[i] = true, true
				break
			}
		}
		if !matched[i] {
			return false, false
		}
	}
	return true, strong
}

// nameParts are a name's words for SameName: folded to lower case without
// accents or punctuation, with leading titles left out, and Muhammad's short
// forms as Muhammad. A connector (bin, binti, a/l...) is left out too, and
// what follows the first one is the father's name (nil without one).
func nameParts(name string) (given, father []string) {
	name = sonOf.ReplaceAllString(strings.ToLower(name), " bin ")
	var b strings.Builder
	for _, r := range norm.NFKD.String(name) {
		switch {
		case unicode.Is(unicode.Mn, r):
		case unicode.IsLetter(r):
			b.WriteRune(r)
		case r == '\'' || r == '’': // Dato' and O'Neil: one word
		default:
			b.WriteByte(' ')
		}
	}
	split := -1
	var out []string
	for i, w := range strings.Fields(b.String()) {
		switch {
		case len(out) == 0 && nameTitles[w]:
		case nameConnectors[w], w == "b" && i > 0:
			if split < 0 {
				split = len(out)
			}
		default:
			if same, ok := nameForms[w]; ok {
				w = same
			}
			out = append(out, w)
		}
	}
	if split < 0 {
		return out, nil
	}
	return out[:split], out[split:]
}

// sonOf is "son of" and "daughter of" as Malaysian Indian names write it
// (a/l, a/p, s/o, d/o), with or without spaces around the slash.
var sonOf = regexp.MustCompile(`(^|[^\p{L}])(a|s|d)\s*/\s*(l|p|o)([^\p{L}]|$)`)

var (
	nameConnectors = map[string]bool{"bin": true, "binti": true, "binte": true, "bte": true, "bt": true, "bn": true, "ibn": true, "anak": true, "ak": true}
	nameTitles     = map[string]bool{
		"dr": true, "mr": true, "mrs": true, "ms": true, "miss": true, "mdm": true, "madam": true, "encik": true, "en": true, "puan": true,
		"pn": true, "cik": true, "tuan": true, "hj": true, "haji": true, "hjh": true, "hajah": true, "hajjah": true, "dato": true,
		"datuk": true, "datin": true, "ir": true, "prof": true, "sir": true,
	}
	nameForms = map[string]string{
		"mohd": "muhammad", "muhd": "muhammad", "md": "muhammad", "mhd": "muhammad", "mohamad": "muhammad", "mohammad": "muhammad",
		"mohamed": "muhammad", "mohammed": "muhammad", "muhamad": "muhammad", "muhammed": "muhammad", "abd": "abdul", "noor": "nur", "nor": "nur",
	}
	// commonFirstPart: names so many people start with that agreeing on one alone says little.
	commonFirstPart = map[string]bool{
		"muhammad": true, "nur": true, "nurul": true, "siti": true, "abdul": true, "wan": true, "nik": true, "che": true,
		"syed": true, "sharifah": true, "tengku": true, "raja": true, "megat": true, "puteri": true,
	}
)

// hasStrongWord: a whole word more than a common first part.
func hasStrongWord(words []string) bool {
	for _, w := range words {
		if len([]rune(w)) > 1 && !commonFirstPart[w] {
			return true
		}
	}
	return false
}

// initialOf: one of the two is an initial and the other starts with it.
func initialOf(a, b string) bool {
	ra, rb := []rune(a), []rune(b)
	return (len(ra) == 1 && ra[0] == rb[0]) || (len(rb) == 1 && rb[0] == ra[0])
}

// shortOf: an initial, or a short form: three letters or more that the other
// starts with, three or more left out ("Alex" for Alexander; Farid and
// Farida are two people).
func shortOf(a, b string) bool {
	if len(a) > len(b) {
		a, b = b, a
	}
	return initialOf(a, b) || (len([]rune(a)) >= 3 && len([]rune(b)) >= len([]rune(a))+3 && strings.HasPrefix(b, a))
}

// joinSplitWords is words with two neighbours that other writes as one word
// put together ("mei", "ling" against "meiling").
func joinSplitWords(words, other []string) []string {
	in := map[string]bool{}
	for _, w := range other {
		in[w] = true
	}
	out := make([]string, 0, len(words))
	for i := 0; i < len(words); i++ {
		if i+1 < len(words) && in[words[i]+words[i+1]] && !in[words[i]] {
			out = append(out, words[i]+words[i+1])
			i++
			continue
		}
		out = append(out, words[i])
	}
	return out
}
