// Package personname puts a person's name in normal capitals (1.224.3): a
// word written all in capitals, "TAN" or "O'BRIEN", keeps a capital first
// letter only ("Tan", "O'Brien"). Words with a small letter in them are kept
// as typed (McDonald, DeVries, binti), as are single letters (initials), the
// joiners A/L, A/P, S/O and D/O, and the numerals II, III and IV; and in a
// name not written all in capitals, a word of two capitals ("CK Tan").
//
// The Python worker's CV reader follows the same rule word for word
// (ai/src/hiringplug_ai/parsing/names.py, tidy_case), and so does the
// migration that tidied the names stored before (00318_name_case.sql); the
// three share their examples, so keep them in step.
package personname

import (
	"strings"
	"unicode"
)

// kept are words left in capitals even though they are all capitals.
var kept = map[string]bool{"A/L": true, "A/P": true, "S/O": true, "D/O": true, "II": true, "III": true, "IV": true}

// Tidy returns the name with every all-capitals word given a capital first
// letter only. The spaces between words are kept as they are. Tidying a
// tidied name changes nothing.
func Tidy(name string) string { return TidyIn(name, name) }

// TidyIn tidies part of a name (the first or the last name) as part of the
// whole name. Where the whole name is not written all in capitals, a word of
// two capitals was meant that way and is kept: initials ("CK Tan") or a tag
// ("Farah (HR)"). "CK TAN", all in capitals, is "Ck Tan".
func TidyIn(part, whole string) string {
	pairs := strings.IndexFunc(whole, unicode.IsLower) >= 0
	var b strings.Builder
	b.Grow(len(part))
	word := []rune{}
	flush := func() {
		b.WriteString(tidyWord(word, pairs))
		word = word[:0]
	}
	for _, r := range part {
		if unicode.IsSpace(r) {
			flush()
			b.WriteRune(r)
			continue
		}
		word = append(word, r)
	}
	flush()
	return b.String()
}

// tidyWord gives an all-capitals word of two letters or more a capital first
// letter, and a capital after a hyphen ("Mary-Anne"), a full stop ("J.R."),
// or an apostrophe that follows a single first letter ("O'Brien", "D'Souza";
// not "Sha'ari"). Other words come back as they are, and so does a word of
// two letters when pairs is set (TidyIn).
func tidyWord(w []rune, pairs bool) string {
	letters := 0
	for _, r := range w {
		if unicode.IsLower(r) {
			return string(w)
		}
		if cased(r) {
			letters++
		}
	}
	if letters < 2 || (letters == 2 && pairs) || kept[string(w)] {
		return string(w)
	}
	out := make([]rune, len(w))
	seen := 0 // letters so far
	for i, r := range w {
		if !cased(r) {
			out[i] = r
			continue
		}
		if seen == 0 || startsAgain(w, i, seen) {
			out[i] = unicode.ToUpper(r) // as Python's upper() and the database's upper(): Ǆ stays Ǆ
		} else if r == 'Σ' && (i+1 == len(w) || !cased(w[i+1])) {
			out[i] = 'ς' // a Greek word ends in the final sigma ("Παπας", not "Παπασ")
		} else {
			out[i] = unicode.ToLower(r)
		}
		seen++
	}
	return string(out)
}

// cased says whether r is a letter with a capital and a small form (not 李
// or a digit). The database's app_name_case asks the same: lower <> upper.
func cased(r rune) bool { return unicode.ToLower(r) != unicode.ToUpper(r) }

// startsAgain says whether the letter at i begins a new part of the word:
// after a hyphen or full stop, or after an apostrophe that follows the word's
// one first letter.
func startsAgain(w []rune, i, seen int) bool {
	if i == 0 {
		return false
	}
	switch w[i-1] {
	case '-', '.':
		return true
	case '\'', '’':
		return seen == 1
	}
	return false
}
