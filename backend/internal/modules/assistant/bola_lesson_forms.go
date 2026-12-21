package assistant

// Bola learns (1.244.0): the names the giver may see, as a lesson may write
// them, and taking them out. Pure functions.

import (
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// companyForms are a client's names as a lesson may write them: whole, and
// without its legal form, and its first one or two words before it
// ("Zenith Petroleum Sdn Bhd": "Zenith Petroleum", "Zenith").
func companyForms(companies []string) []string {
	var out []string
	for _, c := range companies {
		c = strings.TrimSpace(c)
		out = append(out, c)
		loc := lessonLegal.FindStringIndex(c)
		if loc == nil || loc[0] == 0 {
			if ws := strings.Fields(c); len(ws) > 1 && !lessonKeep[strings.ToLower(ws[0])] {
				out = append(out, ws[0])
			}
			continue
		}
		ws := strings.Fields(strings.TrimSpace(c[:loc[0]]))
		out = append(out, strings.Join(ws, " "))
		if len(ws) > 2 {
			out = append(out, strings.Join(ws[:2], " "))
		}
		if len(ws) > 1 && !lessonKeep[strings.ToLower(ws[0])] {
			out = append(out, ws[0])
		}
	}
	return out
}

// personForms are a person's names as a lesson may write them: whole, each
// two words together and each word but a joiner ("bin", "a/l"), and a
// Chinese name's given name alone ("陈伟明": "伟明").
func personForms(people []string) []string {
	var out []string
	for _, p := range people {
		p = strings.TrimSpace(p)
		out = append(out, p)
		ws := strings.Fields(p)
		for i := range ws {
			if !lessonJoiners[strings.ToLower(ws[i])] {
				out = append(out, ws[i])
			}
			if i+1 < len(ws) {
				out = append(out, ws[i]+" "+ws[i+1])
			}
		}
		if han := strings.Join(ws, ""); allHan(han) && utf8.RuneCountInString(han) >= 3 {
			r := []rune(han)
			out = append(out, string(r[len(r)-2:]))
		}
	}
	return out
}

func allHan(s string) bool {
	for _, r := range s {
		if !unicode.Is(unicode.Han, r) {
			return false
		}
	}
	return s != ""
}

// replaceAll replaces each of the names (longest first, ignoring case, the
// traditional way of writing Chinese read as simplified) with what they
// become: a Chinese name wherever it is, any other as a whole word (its
// possessive kept). A name shorter than 3 letters is left (2 for Chinese).
func replaceAll(text string, names []string, as string) string {
	seen := map[string]bool{}
	var keep []string
	for _, n := range names {
		k := foldHan(strings.ToLower(strings.TrimSpace(n)))
		short := utf8.RuneCountInString(k) < 3 && (!allHan(k) || utf8.RuneCountInString(k) < 2)
		if k == "" || short || seen[k] {
			continue
		}
		seen[k] = true
		keep = append(keep, k)
	}
	sort.SliceStable(keep, func(i, j int) bool { return utf8.RuneCountInString(keep[i]) > utf8.RuneCountInString(keep[j]) })
	for _, k := range keep {
		var re *regexp.Regexp
		if allHan(strings.ReplaceAll(k, " ", "")) {
			re = regexp.MustCompile(regexp.QuoteMeta(k))
			text = re.ReplaceAllString(text, as)
			continue
		}
		words := strings.Fields(k)
		for i := range words {
			words[i] = regexp.QuoteMeta(words[i])
		}
		re = regexp.MustCompile(`(?i)(^|[^\pL\pN])` + strings.Join(words, `\s+`) + `('s|’s)?($|[^\pL\pN])`)
		for prev := ""; prev != text; { // overlapping matches share a separator: run again
			prev = text
			text = re.ReplaceAllString(text, "${1}"+as+"${2}${3}")
		}
	}
	return text
}

// withoutLegalNames takes out a company written with its legal form: the
// one to three words before "Sdn Bhd", "Berhad", "Pte Ltd" and the like.
func withoutLegalNames(text string) string {
	for {
		loc := lessonLegal.FindStringIndex(text)
		if loc == nil {
			return text
		}
		start := loc[0]
		before := strings.Fields(text[:loc[0]])
		for n := 0; n < 3 && len(before) > 0; n++ {
			w := before[len(before)-1]
			lw := strings.ToLower(strings.Trim(w, ",.;:"))
			if lessonNotCompany[lw] || lessonStarters[lw] || strings.ContainsAny(w, ",.;:") {
				break
			}
			start = strings.LastIndex(text[:start], w)
			before = before[:len(before)-1]
		}
		text = text[:start] + lessonClient + text[loc[1]:]
	}
}
