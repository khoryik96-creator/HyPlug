package currencies

import (
	"regexp"
	"slices"
	"strings"
)

// Amounts of money in any text: what is kept from the AI in a call, a
// question, a CV or a job.

const figures = `\d[\d,.]*\d\d(?:\s?k\b)?` // three or more, so "PHP 8" (a language) is none

// amountsRe finds an amount beside its currency, before or after it; its
// first group is the amount with its currency.
var amountsRe = func() []*regexp.Regexp {
	beside := strings.Join(slices.Concat(besideOnly, unread), "|")
	var needCountry []string
	for n := range unclear {
		needCountry = append(needCountry, n+"s?")
	}
	return []*regexp.Regexp{
		regexp.MustCompile(`(?i)(` + PlainBefore() + `\s?` + figures + `)`),
		regexp.MustCompile(`(?i)(\b` + figures + `\s?` + PlainAfter() + `)`),
		regexp.MustCompile(`(?i)(\b(?:` + strings.Join(besideOnly, "|") + `)\s?` + figures + `)`),
		regexp.MustCompile(`(?i)(\b` + figures + `\s?(?:` + beside + `|` + longestFirst(needCountry) + `)\b)`),
		regexp.MustCompile(`(?i)(\b\d{1,3}(?:,\d{3})+\s?(?:won|rand|kip)\b|\brand\s?\d{1,3}(?:,\d{3})+)`),
		regexp.MustCompile(`(` + capitalsBefore.String() + `)`),
	}
}()

var (
	dinarAmount = regexp.MustCompile(dinarBefore.String() + `[\d,.]*\d\d(?:\s?k\b)?`)
	// A code that is also a word, with a year: "after CNY 2027", "CAD 2024".
	// A round one is pay ("AED 2000", "CNY 2000").
	wordAndYear = regexp.MustCompile(`(?i)^(?:(?:` + strings.Join(slices.Concat(alsoWords, besideOnly, unread), "|") + `)\s?` + aYear + `|` +
		aYear + `\s?(?:` + strings.Join(slices.Concat(alsoWords, besideOnly, unread), "|") + `))$`)
	// A cable's or a language's number: "RS232", "PHP 8.10".
	notAmount  = regexp.MustCompile(`(?i)^(?:rs\d{3}|php\s?\d\.\d+(?:\.\d+)?)$`)
	figureNext = regexp.MustCompile(`(?i)^\s?\d(?:[\d,.]*\d)?(?:\s?k\b)?`)
	yearFirst  = regexp.MustCompile(`^` + aYear + `\b\s?`)
	paidPer    = regexp.MustCompile(`(?i)^\s?(?:(?:an?|per|each|every|/)\s*(?:month|mth|mo|year|yr|annum|week|day|shift|hour|hr)\b|monthly|yearly|annually|weekly|daily|hourly|gross|nett?\b|basic)`)
)

const aYear = `(?:19|20)(?:\d[1-9]|[1-9]0)`

// AmountsIn is where every amount of money written with its currency is in
// text (from, to), in order: three figures or more, before or after a code, a
// sign or a name. A code that is also a word with a year is not one, unless it
// says how often it is paid ("CNY 2027", but "CNY 2024 a month").
func AmountsIn(text string) [][2]int {
	var at [][2]int
	add := func(from, to int) {
		if m := text[from:to]; notAmount.MatchString(m) || wordAndYear.MatchString(m) && !paidPer.MatchString(text[to:]) {
			return
		}
		at = append(at, [2]int{from, to})
	}
	for _, re := range amountsRe {
		for _, m := range re.FindAllStringSubmatchIndex(text, -1) {
			from, to := m[2], m[3]
			if notsAhead.MatchString(text[to:]) {
				continue
			}
			// "since 2023 AED 12 an hour": the currency is the next figure's,
			// however small that is.
			y, next := yearFirst.FindString(text[from:to]), figureNext.FindString(text[to:])
			if y != "" && next != "" && !wordAndYear.MatchString(text[from:to]) {
				from, to = from+len(y), to+len(next)
			}
			add(from, to)
		}
	}
	for _, m := range dinarAmount.FindAllStringSubmatchIndex(text, -1) {
		add(m[4], m[1])
	}
	slices.SortFunc(at, func(a, b [2]int) int { return a[0] - b[0] })
	var out [][2]int
	for _, a := range at { // "RM 8,000 ringgit" is one
		if n := len(out); n > 0 && a[0] < out[n-1][1] {
			out[n-1][1] = max(out[n-1][1], a[1])
			continue
		}
		out = append(out, a)
	}
	return out
}
