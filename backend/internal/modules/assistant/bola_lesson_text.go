package assistant

// Bola learns (1.244.0): how a lesson's words are cleaned before they are
// kept. A lesson may reach colleagues who may not see what the giver sees, so
// it keeps no one's name, no company, no contact detail and no number at all
// (a lesson about where to look or how to answer never needs a figure). Names
// it knows go (those the giver may see whose words it holds, their short
// forms and a Chinese given name alone, whatever their case, with no
// everyday-word exception), and so does anything written like a name or a
// company (bola_lesson_names.go), and any word in a script a lesson never
// needs (Tamil, Jawi and the like). Pure functions.

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// LessonNames are the names the giver may see, to take out of a lesson.
type LessonNames struct {
	People    []string // candidates' and contacts' names (and Owl's page person)
	Companies []string // clients' names
}

// What names become in a lesson.
const (
	lessonPerson  = "a candidate"
	lessonSomeone = "someone"
	lessonClient  = "a client"
)

// numberMark stands for a number while numbers are taken out; a run of them
// becomes one N.
const numberMark = "\uE000"

var (
	// A chat's labels ("Candidate 2", "Contact 3") mean someone else in every
	// other chat.
	lessonLabel = regexp.MustCompile(`(?i)\b(?:candidate|contact)s?\s+\d+\b`)
	// Percent in any of HyPlug's languages: the number before it goes too.
	lessonPercent = regexp.MustCompile(`(?i)%|％|百分之|\b(percent|per\s?cent|pct|perc|peratus|persen)\b`)
	lessonDigits  = regexp.MustCompile(`\p{N}+(?:[.,:/]\p{N}+)*`)
	lessonNumWord = regexp.MustCompile(`(?i)\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fourty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|` + //nolint:misspell // "fourty" is how some write it
		`kosong|sifar|satu|dua|tiga|empat|lima|enam|tujuh|lapan|sembilan|sepuluh|sebelas|seratus|seribu|sejuta|belas|puluh|ratus|ribu|juta|bilion)\b`)
	// Chinese numerals, formal ones too: a run with one other than 一 alone
	// (一下, 一起 stay).
	lessonHanNum = regexp.MustCompile(`[` + hanNums + `一]*[` + hanNums + `][` + hanNums + `一]*`)
	// Roman numerals written as a word ("Grade XII"); "I" is a word.
	lessonRoman = regexp.MustCompile(`\b[MDCLXVI]+\b`)
	romanOK     = regexp.MustCompile(`^M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$`)
	notRoman    = setOf("I", "CV", "MD", "DC", "CC", "CD", "MC", "CI", "DI", "LI", "MI", "DIV", "MIX", "CIVIL", "DIM", "MID", "DID", "LID", "VIC", "VIM", "MCM", "CM", "DL")
	lessonMarks = regexp.MustCompile(numberMark + `(?:[\s,.-]*` + numberMark + `)*`)
	// A script a lesson never needs (Tamil, Jawi and other Indic and Arabic
	// writing): any word in it goes.
	lessonOtherScript = regexp.MustCompile(`[\p{Tamil}\p{Arabic}\p{Malayalam}\p{Telugu}\p{Devanagari}\p{Gurmukhi}\p{Kannada}\p{Bengali}\p{Sinhala}][\p{Tamil}\p{Arabic}\p{Malayalam}\p{Telugu}\p{Devanagari}\p{Gurmukhi}\p{Kannada}\p{Bengali}\p{Sinhala}\p{M}\x{200C}\x{200D}]*`)
	lessonSpaces      = regexp.MustCompile(`[ \t]+`)
)

// Chinese numerals but 一, everyday and formal.
const hanNums = `零〇二两兩三四五六七八九十百千万萬亿億壹贰貳叁參肆伍陆陸柒捌玖拾佰仟`

// LessonText is a lesson's text as it is kept and given to the AI: no
// contact details or links; the names given, the chat's labels and anything
// written like a name or a company as "a candidate", "someone" or "a client";
// no word in a script a lesson never needs; no numbers (each run of them N);
// at most n characters.
func LessonText(text string, names LessonNames, n int) string {
	text = redact.Scrub(text, redact.Identity{})
	text = lessonLabel.ReplaceAllStringFunc(text, func(m string) string {
		switch said := strings.ToLower(m); {
		case strings.HasPrefix(said, "candidates"):
			return "some candidates"
		case strings.HasPrefix(said, "contacts"):
			return "some contacts"
		case strings.HasPrefix(said, "contact"):
			return "a contact"
		}
		return lessonPerson
	})
	text = withoutNumbers(text)
	text = lessonOtherScript.ReplaceAllString(text, " ")
	text = foldHan(text)
	text = withoutTitled(text)
	text = replaceAll(text, companyForms(names.Companies), lessonClient)
	text = replaceAll(text, personForms(names.People), lessonPerson)
	text = withoutHanNames(text)
	text = withoutLegalNames(text)
	text = withoutCapitals(text)
	text = withoutNameLike(text)
	lines := strings.Split(text, "\n")
	kept := lines[:0]
	for _, l := range lines {
		if l = strings.TrimSpace(lessonSpaces.ReplaceAllString(l, " ")); l != "" {
			kept = append(kept, l)
		}
	}
	return clipRunes(strings.Join(kept, "\n"), n)
}

// withoutNumbers takes every number out: digits and other number signs,
// numbers in words (English, Malay, Chinese, formal Chinese), Roman numerals
// and percent, each run of them one N.
func withoutNumbers(text string) string {
	text = redact.WithoutAmounts(redact.WithoutMoney(text))
	text = lessonPercent.ReplaceAllString(text, " ")
	text = lessonDigits.ReplaceAllString(text, numberMark)
	text = lessonNumWord.ReplaceAllString(text, numberMark)
	text = lessonHanNum.ReplaceAllString(text, numberMark)
	text = withoutRoman(text)
	text = lessonMarks.ReplaceAllString(text, numberMark)
	return strings.ReplaceAll(text, numberMark, "N")
}

// withoutRoman takes out Roman numerals written as a word ("Grade XII"),
// but for a word ("I", "CV", "MIX"), a single letter other than V and X
// ("Plan C") and a letter in "A/L".
func withoutRoman(text string) string {
	var b strings.Builder
	last := 0
	for _, loc := range lessonRoman.FindAllStringIndex(text, -1) {
		m := text[loc[0]:loc[1]]
		slash := (loc[0] > 0 && text[loc[0]-1] == '/') || (loc[1] < len(text) && text[loc[1]] == '/')
		if notRoman[m] || !romanOK.MatchString(m) || slash || (len(m) == 1 && m != "V" && m != "X") {
			continue
		}
		b.WriteString(text[last:loc[0]])
		b.WriteString(numberMark)
		last = loc[1]
	}
	b.WriteString(text[last:])
	return b.String()
}

// LessonWords are the words of a lesson's text to look up among the names
// the giver may see: lowercase, at least 3 letters, no common word, no
// Chinese (matched by the desk's names), at most 60.
func LessonWords(texts ...string) []string {
	seen := map[string]bool{}
	var out []string
	for _, t := range texts {
		for _, w := range strings.FieldsFunc(t, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsMark(r) }) {
			w = strings.ToLower(w)
			if utf8.RuneCountInString(w) < 3 || seen[w] || lessonCommon[w] || lessonStarters[w] || lessonKeep[w] || lessonNumWord.MatchString(w) || strings.IndexFunc(w, func(r rune) bool { return unicode.Is(unicode.Han, r) }) >= 0 {
				continue
			}
			seen[w] = true
			out = append(out, w)
			if len(out) == 60 {
				return out
			}
		}
	}
	return out
}

// Words never looked up as names: what every lesson is made of.
var lessonCommon = setOf(
	"the", "and", "for", "she", "her", "his", "him", "with", "that", "this", "from", "have", "has", "was", "are", "not", "but",
	"you", "your", "our", "they", "them", "there", "what", "when", "where", "which", "who", "how", "why", "should", "would",
	"could", "about", "into", "than", "then", "also", "just", "only", "look", "check", "candidate", "candidates", "answer",
	"question", "say", "said", "shorter", "longer", "first", "please", "under", "after", "before", "notice", "period",
	"yang", "dan", "untuk", "dengan", "dia", "ini", "itu", "tidak", "boleh", "calon", "someone", "client",
)
