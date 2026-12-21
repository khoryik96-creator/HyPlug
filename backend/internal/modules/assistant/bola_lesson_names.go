package assistant

// Bola learns (1.244.0): taking names out of a lesson. The names the giver
// may see go whatever their case; so does anything written like a name: a
// word after a title ("en. ahmad"), a run in capitals ("AHMAD BIN ISMAIL"),
// a capitalised word that is no everyday one ("ask Will"), a company by its
// legal form, and a short Chinese word that begins with a family name or
// stands beside 先生 or 说. Pure functions.

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

var (
	// A company by its legal form: "zenith petroleum sdn bhd".
	lessonLegal = regexp.MustCompile(`(?i)\b(sdn\.?\s*bhd|bhd|berhad|pte\.?\s*ltd|pty\.?\s*ltd|ltd|inc|corp|plc|llc|gmbh)\b\.?`)
	// A word written like a name: a capital and a small letter in it.
	lessonCapRun = regexp.MustCompile(`\p{Lu}[\p{L}\p{M}'’]*\p{Ll}[\p{L}\p{M}'’]*(?:[ \t]+\p{Lu}[\p{L}\p{M}'’]*\p{Ll}[\p{L}\p{M}'’]*)*`)
	// A run of words in capitals: "AHMAD BIN ISMAIL", "KUMAR A/L RAJU".
	lessonCapsRun = regexp.MustCompile(`\p{Lu}[\p{Lu}\p{M}'’]+(?:[ \t]+(?:\p{Lu}[\p{Lu}\p{M}'’]+|[AaSsDd]/[LlPpOo]))*`)
	// A word as titles and names are read: "en.", "dato'", "a/l".
	lessonWord = regexp.MustCompile(`\p{L}[\p{L}\p{M}'’]*(?:/\p{L}+)?\.?`)
	lessonHan  = regexp.MustCompile(`\p{Han}+`)
	// English after a short Chinese word that makes it someone.
	lessonHanSaid = regexp.MustCompile(`^\s*(wants|wanted|said|says|prefers|asked|asks|told|needs|likes|is|was)\b`)
)

// Chinese words after a name: titles (taken with the name) and 说.
var (
	lessonHanTitles = []string{"先生", "小姐", "女士", "太太", "经理", "总监", "老板"}
	lessonHanSpoke  = []string{"说"}
)

// lowerWord is a word as the word lists hold it: small letters, without a
// stop after it or a possessive.
func lowerWord(w string) string {
	w = strings.ToLower(strings.TrimRight(w, ".,;:!?"))
	return strings.TrimSuffix(strings.TrimSuffix(w, "'s"), "’s")
}

// possessive is "'s" when the word ends with one, so "Grace's" becomes
// "someone's".
func possessive(w string) string {
	w = strings.TrimRight(w, ".,;:!?")
	if strings.HasSuffix(w, "'s") || strings.HasSuffix(w, "’s") || strings.HasSuffix(w, "'S") || strings.HasSuffix(w, "’S") {
		return "'s"
	}
	return ""
}

func capitalised(w string) bool {
	r, _ := utf8.DecodeRuneInString(w)
	return unicode.IsUpper(r)
}

// everyday is a word no name is: a common, sentence or HyPlug word.
func everyday(lw string) bool {
	return lessonStarters[lw] || lessonCommon[lw] || lessonKeep[lw] || lessonMonths[lw] || lessonDateWords[lw]
}

// withoutTitled takes out someone named with a title: "Mr Wong", "en.
// ahmad", "Tuan haji ahmad bin ismail", "Puan Siti Aminah's". The name after
// the title may be in small letters, unless it is an everyday word ("miss
// the deadline").
func withoutTitled(text string) string {
	locs := lessonWord.FindAllStringIndex(text, -1)
	word := func(i int) string { return text[locs[i][0]:locs[i][1]] }
	joined := func(i int) bool { return strings.TrimSpace(text[locs[i-1][1]:locs[i][0]]) == "" }
	isTitle := func(i int) bool {
		lw := lowerWord(word(i))
		if lw == "tan" { // only "Tan Sri": Tan alone is a family name
			return i+1 < len(locs) && joined(i+1) && lowerWord(word(i+1)) == "sri"
		}
		return lessonTitles[lw] && (lw != "sri" || (i > 0 && joined(i) && lowerWord(word(i-1)) == "tan"))
	}
	var b strings.Builder
	last := 0
	for i := 0; i < len(locs); {
		if !isTitle(i) {
			i++
			continue
		}
		j := i + 1
		for j < len(locs) && joined(j) && isTitle(j) {
			j++
		}
		if j >= len(locs) || !joined(j) || (!capitalised(word(j)) && everyday(lowerWord(word(j)))) {
			i = j
			continue
		}
		end := j + 1
		for end < len(locs) && joined(end) {
			lw := lowerWord(word(end))
			if lessonJoiners[lw] && end+1 < len(locs) && joined(end+1) {
				end += 2
				continue
			}
			if !capitalised(word(end)) || lessonKeep[lw] || strings.ContainsAny(word(end-1), ".,;:") {
				break
			}
			end++
		}
		lastWord := word(end - 1)
		stop := ""
		if strings.HasSuffix(lastWord, ".") {
			stop = "."
		}
		b.WriteString(text[last:locs[i][0]])
		b.WriteString(lessonSomeone + possessive(lastWord) + stop)
		last = locs[end-1][1]
		i = end
	}
	b.WriteString(text[last:])
	return b.String()
}

// withoutHanNames takes out Chinese names: a short Chinese word among other
// writing that begins with a family name or is followed by "said" and the
// like ("call 王伟", "伟明 wants"), and in Chinese the name before a title
// (王伟明先生) or before 说 (李明说).
func withoutHanNames(text string) string {
	var b strings.Builder
	last := 0
	for _, loc := range lessonHan.FindAllStringIndex(text, -1) {
		r := []rune(text[loc[0]:loc[1]])
		var out string
		if len(r) >= 2 && len(r) <= 4 && (lessonHanSurnames[string(r[0])] || lessonHanSaid.MatchString(text[loc[1]:])) {
			out = lessonSomeone
		} else {
			out = hanWithoutNames(r)
		}
		b.WriteString(text[last:loc[0]])
		b.WriteString(out)
		last = loc[1]
	}
	b.WriteString(text[last:])
	return b.String()
}

// hanWithoutNames takes the name out of a run of Chinese: before a title
// from a family name up to three characters back (else the two before it),
// title and all; before 说 a name of two or three that begins with a family
// name, or two that are no everyday characters.
func hanWithoutNames(r []rune) string {
	var out []rune
	written := 0 // r up to here is past a mark: no name reaches back into it
	takeName := func(from, k int) bool {
		if from = max(from, written); from >= k {
			return false
		}
		out = append(out[:len(out)-(k-from)], []rune(lessonSomeone)...)
		return true
	}
	for k := 0; k < len(r); {
		if t := hanMarkAt(r, k, lessonHanTitles); t > 0 && k > written {
			from := hanNameStart(r, k, 1)
			if from < 0 {
				from = k - 2
			}
			if takeName(from, k) {
				k += t
				written = k
				continue
			}
		}
		if t := hanMarkAt(r, k, lessonHanSpoke); t > 0 && k-written >= 2 {
			from := hanNameStart(r, k, 2)
			if from < 0 && !lessonHanCommon[string(r[k-2])] && !lessonHanCommon[string(r[k-1])] {
				from = k - 2
			}
			if from >= 0 {
				takeName(from, k)
			}
			out = append(out, r[k:k+t]...)
			k += t
			written = k
			continue
		}
		out = append(out, r[k])
		k++
	}
	return string(out)
}

// hanMarkAt is the length of the mark at k, or 0.
func hanMarkAt(r []rune, k int, marks []string) int {
	for _, m := range marks {
		mr := []rune(m)
		if k+len(mr) <= len(r) && string(r[k:k+len(mr)]) == m {
			return len(mr)
		}
	}
	return 0
}

// hanNameStart is where a name before k begins: the earliest family name
// from three characters back to least characters back, or -1.
func hanNameStart(r []rune, k, least int) int {
	for i := max(k-3, 0); i <= k-least; i++ {
		if lessonHanSurnames[string(r[i])] {
			return i
		}
	}
	return -1
}

// withoutCapitals takes out a run in capitals with a word of three letters
// or more that is no everyday word or common short form: "AHMAD BIN
// ISMAIL", "ask PETRONAS"; "NEVER SAY THE SALARY" and "CV" stay.
func withoutCapitals(text string) string {
	var b strings.Builder
	last := 0
	for _, loc := range lessonCapsRun.FindAllStringIndex(text, -1) {
		if loc[0] > 0 {
			if r, _ := utf8.DecodeLastRuneInString(text[:loc[0]]); unicode.IsLetter(r) || unicode.IsDigit(r) {
				continue
			}
		}
		if r, _ := utf8.DecodeRuneInString(text[loc[1]:]); unicode.IsLetter(r) || unicode.IsDigit(r) {
			continue // "CVs" is a word written like a name, looked at below
		}
		words := strings.Fields(text[loc[0]:loc[1]])
		name := false
		for _, w := range words {
			lw := lowerWord(w)
			if utf8.RuneCountInString(lw) >= 3 && !lessonJoiners[lw] && !everyday(lw) && !lessonAcronyms[lw] && !lessonTitles[lw] {
				name = true
			}
		}
		if !name {
			continue
		}
		b.WriteString(text[last:loc[0]])
		b.WriteString(lessonSomeone + possessive(words[len(words)-1]))
		last = loc[1]
	}
	b.WriteString(text[last:])
	return b.String()
}

// withoutNameLike takes out words written like a name (a capital and a small
// letter: "Siew Ling", "Grace", "Zenith"), but for HyPlug's own words, days,
// months as a date, languages and job titles, and a common word that begins
// a sentence ("Look", "Usually"). Mid-sentence a common word written so is
// someone ("ask Will", "Tell May she won").
func withoutNameLike(text string) string {
	var b strings.Builder
	last := 0
	for _, loc := range lessonCapRun.FindAllStringIndex(text, -1) {
		if loc[0] > 0 {
			if r, _ := utf8.DecodeLastRuneInString(text[:loc[0]]); unicode.IsLetter(r) || unicode.IsDigit(r) {
				continue
			}
		}
		words := strings.Fields(text[loc[0]:loc[1]])
		prev := ""
		if ws := strings.Fields(text[:loc[0]]); len(ws) > 0 {
			prev = lowerWord(ws[len(ws)-1])
		}
		lead := ""
		if sentenceStart(text[:loc[0]]) && lessonStarters[lowerWord(words[0])] {
			if len(words) == 1 {
				continue
			}
			lead, prev, words = words[0]+" ", lowerWord(words[0]), words[1:]
		}
		if allKept(words, prev, text[loc[1]:]) {
			continue
		}
		b.WriteString(text[last:loc[0]])
		b.WriteString(lead + lessonSomeone + possessive(words[len(words)-1]))
		last = loc[1]
	}
	b.WriteString(text[last:])
	return b.String()
}

// allKept reports whether every word is one that stays: HyPlug's own words,
// days, languages and job titles, and a month as a date (after "in", "by"
// and the like, or before a number).
func allKept(words []string, prev, after string) bool {
	for i, w := range words {
		lw := lowerWord(w)
		if i > 0 {
			prev = lowerWord(words[i-1])
		}
		if lessonMonths[lw] {
			next := strings.TrimLeft(after, " \t")
			number := i == len(words)-1 && (strings.HasPrefix(next, "N") && !startsWithLetterAfter(next) || startsWithDigit(next))
			if !lessonDateWords[prev] && !number {
				return false
			}
			continue
		}
		if !lessonKeep[lw] {
			return false
		}
	}
	return true
}

func startsWithLetterAfter(s string) bool {
	r, _ := utf8.DecodeRuneInString(s[1:])
	return unicode.IsLetter(r)
}

func startsWithDigit(s string) bool {
	r, _ := utf8.DecodeRuneInString(s)
	return unicode.IsDigit(r)
}

// sentenceStart reports whether what comes before begins a sentence: nothing,
// or a stop, a colon, a quote or a bracket and spaces.
func sentenceStart(before string) bool {
	t := strings.TrimRight(before, " \t")
	if t == "" {
		return true
	}
	r, _ := utf8.DecodeLastRuneInString(t)
	return strings.ContainsRune(".!?:;\"“'‘(\n-–—", r) || strings.HasSuffix(before, "\n")
}
