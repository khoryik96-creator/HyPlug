package jobadder

// The CV check's name rule (1.206.0): how the name an archive person's
// résumé gives stands to the name JobAdder has for them. Names are compared
// as the one duplicate check compares them (candidates.SameName): order,
// case, accents and punctuation aside; without bin, binti, a/l, a/p, s/o,
// d/o and a title before the name (Puan, Encik, Dato', Dr, Haji); Mohd for
// Muhammad; an initial for a name ("M. Kumar" is "Muthu Kumar"); a name
// written as one word or two ("Meiling", "Mei Ling"). Unlike it, this rule
// has a direction: the CV's may replace JobAdder's only when it says at
// least as much. Plain functions, unit tested in domain_cvnames_test.go.

import (
	"regexp"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"
)

// placeholderName is the name Bring into HyPlug gives someone JobAdder
// gave none (candidates.archivedProfile).
const placeholderName = "jobadder candidate"

// SortName sorts a résumé's name (cv) against JobAdder's (ja): ok false
// leaves JobAdder's; otherwise kind is KindFix (the CV's is used: JobAdder's
// is empty or junk, the CV's has all of its words and more, or only their
// capitals, spacing, order or punctuation differ) or KindConflict (the
// names do not match: often the wrong CV attached in JobAdder), with why.
func SortName(ja, cv string) (kind, reason string, ok bool) {
	cv = CleanCVName(cv)
	if !looksLikeName(cv) {
		return "", "", false
	}
	ja = squeeze(ja)
	if ja == "" {
		return KindFix, ReasonEmpty, true
	}
	if ja == cv {
		return "", "", false
	}
	rest, junk := withoutJunk(ja)
	jg, jf, jt := nameWordsOf(rest)
	cg, cf, ct := nameWordsOf(cv)
	jw, cw := append(append([]string{}, jg...), jf...), append(append([]string{}, cg...), cf...)
	if len(jw) == 0 {
		return KindFix, ReasonJunk, true
	}
	fixed := func(r string) (string, string, bool) {
		if junk {
			r = ReasonJunk
		}
		return KindFix, r, true
	}
	jInC, cInJ := partsCovered(cg, cf, jg, jf), partsCovered(jg, jf, cg, cf)
	switch {
	case jInC && cInJ: // the same words: which says more, or only their style differs
		switch jl, cl := letters(jw), letters(cw); {
		case junk:
			return KindFix, ReasonJunk, true
		case len(jf) > 0 && len(cf) == 0, !subset(jt, ct), jl > cl:
			return "", "", false // JobAdder's says more (bin ..., a title, a whole name for an initial)
		case len(cf) > 0 && len(jf) == 0, cl > jl:
			return fixed(ReasonFuller)
		case len(ct) > len(jt):
			return "", "", false // the CV's only adds a title: not worth changing a name for
		case allCaps(cv) && !allCaps(ja):
			return "", "", false // the CV's only in capitals: JobAdder's reads better
		default:
			return fixed(ReasonStyle)
		}
	case jInC:
		return fixed(ReasonFuller)
	case cInJ:
		return "", "", false // JobAdder's is the fuller name
	default:
		return KindConflict, ReasonMismatch, true
	}
}

// CleanCVName is a résumé's name as a candidate is named: spaces squeezed,
// and a courtesy title before it left out (Mr, Puan, Encik: HyPlug does not
// keep one in a name; Dato', Dr and Haji are kept as written).
func CleanCVName(name string) string {
	name = squeeze(name)
	for {
		m := courtesy.FindStringIndex(name)
		if m == nil || m[1] >= len(name) {
			return name
		}
		name = strings.TrimSpace(name[m[1]:])
	}
}

var courtesy = regexp.MustCompile(`(?i)^(mr|mrs|ms|miss|mdm|madam|encik|en|puan|pn|cik|tuan)(\.|\s)\s*`)

// looksLikeName reports whether a résumé's name can stand as a person's:
// letters (no digits, no email), at most 100 characters, and a word of two
// letters or more that is not a file-name word.
func looksLikeName(name string) bool {
	if name == "" || len([]rune(name)) > 100 || strings.ContainsAny(name, "@0123456789") || fileExt.MatchString(name) {
		return false
	}
	rest, _ := withoutJunk(name)
	g, f, _ := nameWordsOf(rest)
	for _, w := range append(g, f...) {
		if len([]rune(w)) > 1 {
			return true
		}
	}
	return false
}

// knownName is a JobAdder name as far as it is a person's: without a file's
// words, "" for one that is none (an email, a file's name, the id someone
// without a name is shown by). Two people are told apart by it.
func knownName(name string) string {
	name, _ = withoutJunk(squeeze(name))
	if !looksLikeName(name) {
		return ""
	}
	return name
}

// withoutJunk is a JobAdder name without the words that are a file's name,
// not a person's ("Resume", "CV", "Final", "Updated", a year, the
// placeholder's), and whether it had any. An email, a file's name with its
// extension or the placeholder is all junk ("").
func withoutJunk(name string) (string, bool) {
	lower := strings.ToLower(name)
	if strings.Contains(name, "@") || fileExt.MatchString(name) || lower == placeholderName {
		return "", true
	}
	var keep []string
	junk := false
	for _, w := range strings.FieldsFunc(name, func(r rune) bool { return unicode.IsSpace(r) || r == '_' || r == '-' }) {
		key := strings.Trim(strings.ToLower(w), ".,;:()[]'\"")
		if junkWords[key] || strings.ContainsAny(key, "0123456789") {
			junk = true
			continue
		}
		keep = append(keep, w)
	}
	return strings.Join(keep, " "), junk
}

var (
	fileExt   = regexp.MustCompile(`(?i)\.(pdf|docx?|rtf|txt|odt|pages)\b`)
	junkWords = map[string]bool{
		"resume": true, "résumé": true, "resumé": true, "cv": true, "curriculum": true, "vitae": true, "final": true, "updated": true,
		"update": true, "latest": true, "new": true, "copy": true, "draft": true, "version": true, "ver": true, "doc": true,
		"docx": true, "pdf": true, "profile": true, "candidate": true, "applicant": true, "test": true, "unknown": true, "na": true,
		"n/a": true, "none": true, "name": true, "file": true, "document": true, "jobadder": true, "linkedin": true,
		"jobstreet": true, "seek": true, "indeed": true, "untitled": true, "dummy": true, "tbc": true, "tba": true, "my": true,
		"of": true, "the": true,
	}
)

// nameWordsOf are a name's words as compared: folded to lower case without
// accents or punctuation, Muhammad's short forms as Muhammad; the titles
// before it apart (titles), and what follows the first connector (bin,
// binti, a/l...) as the father's name.
func nameWordsOf(name string) (given, father, titles []string) {
	name = sonOf.ReplaceAllString(strings.ToLower(name), " bin ")
	var b strings.Builder
	for _, r := range norm.NFKD.String(name) {
		switch {
		case unicode.Is(unicode.Mn, r):
		case unicode.IsLetter(r):
			b.WriteRune(r)
		case r == '\'' || r == '’':
		default:
			b.WriteByte(' ')
		}
	}
	split := -1
	var out []string
	for i, w := range strings.Fields(b.String()) {
		switch {
		case len(out) == 0 && nameTitles[w]:
			titles = append(titles, w)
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
		return out, nil, titles
	}
	return out[:split], out[split:], titles
}

// partsCovered reports whether every word of the inner name is one of the
// outer's (whole, an initial for it, or two of its words written as one).
// When both say whose child they are, each part is compared with the same
// part; when only the outer does, a word of the inner must be one of its
// given names (a JobAdder "Ismail" is not Ahmad bin Ismail: that is likely
// his father).
func partsCovered(outerGiven, outerFather, innerGiven, innerFather []string) bool {
	if len(innerGiven)+len(innerFather) == 0 {
		return false
	}
	if len(outerFather) > 0 && len(innerFather) > 0 {
		return covered(outerGiven, innerGiven) && covered(outerFather, innerFather)
	}
	outer := append(append([]string{}, outerGiven...), outerFather...)
	inner := append(append([]string{}, innerGiven...), innerFather...)
	if len(outerFather) > 0 && len(innerFather) == 0 && !shareWord(innerGiven, outerGiven) {
		return false
	}
	return covered(outer, inner)
}

// covered reports whether every word of inner is one of outer's, each
// used once: whole words first, then initials.
func covered(outer, inner []string) bool {
	if len(inner) == 0 {
		return len(outer) == 0
	}
	inner, outer = joinedLike(inner, outer), joinedLike(outer, inner)
	used := make([]bool, len(outer))
	matched := make([]bool, len(inner))
	for i, w := range inner {
		for j, v := range outer {
			if !used[j] && w == v {
				used[j], matched[i] = true, true
				break
			}
		}
	}
	for i, w := range inner {
		for j, v := range outer {
			if !matched[i] && !used[j] && initialFor(w, v) {
				used[j], matched[i] = true, true
				break
			}
		}
		if !matched[i] {
			return false
		}
	}
	return true
}

// shareWord: a word of a is one of b's (whole, or an initial for it).
func shareWord(a, b []string) bool {
	a, b = joinedLike(a, b), joinedLike(b, a)
	for _, w := range a {
		for _, v := range b {
			if w == v || initialFor(w, v) {
				return true
			}
		}
	}
	return false
}

// initialFor: one of the two is an initial and the other starts with it.
func initialFor(a, b string) bool {
	ra, rb := []rune(a), []rune(b)
	return (len(ra) == 1 && ra[0] == rb[0]) || (len(rb) == 1 && rb[0] == ra[0])
}

// joinedLike is words with two neighbours that other writes as one word
// put together ("mei", "ling" against "meiling").
func joinedLike(words, other []string) []string {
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

func letters(words []string) int {
	n := 0
	for _, w := range words {
		n += len([]rune(w))
	}
	return n
}

// subset: every word of a is in b.
func subset(a, b []string) bool {
	for _, w := range a {
		found := false
		for _, v := range b {
			found = found || w == v
		}
		if !found {
			return false
		}
	}
	return true
}

// allCaps: letters, all in capitals.
func allCaps(s string) bool {
	has := false
	for _, r := range s {
		if unicode.IsLetter(r) {
			if unicode.IsLower(r) {
				return false
			}
			has = true
		}
	}
	return has
}

// squeeze is s with its spaces trimmed and runs of them made one.
func squeeze(s string) string { return strings.Join(strings.Fields(s), " ") }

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
)

// splitName splits a name into a first and last name as Bring into HyPlug
// fills them: at the first space after the first word that is not a title,
// so "Dato' Ahmad Faiz bin Ali" is first "Dato' Ahmad", last "Faiz bin Ali"
// (never a first name that is only a title).
func splitName(name string) (first, last string) {
	words := strings.Fields(name)
	i := 0
	for i < len(words)-1 && isNameTitle(words[i]) {
		i++
	}
	if len(words) == 0 {
		return "", ""
	}
	return strings.Join(words[:i+1], " "), strings.Join(words[i+1:], " ")
}

// isNameTitle reports whether a word is a title before a name (Dato', Dr., Puan).
func isNameTitle(word string) bool {
	var b strings.Builder
	for _, r := range strings.ToLower(word) {
		if unicode.IsLetter(r) {
			b.WriteRune(r)
		}
	}
	return nameTitles[b.String()]
}
