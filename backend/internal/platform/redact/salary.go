package redact

import (
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

var (
	salaryWord = regexp.MustCompile(`(?i)\b(?:salary|salaries|gaji|remuneration|compensation|ctc|take[- ]home|(?:expected|current|last[- ]drawn|basic)\s+pay|pay\s*:)`)
	amount     = regexp.MustCompile(`(?i)(?:rm|myr|sgd|usd|idr|s\$|\$)\s?\d|\d[\d,.]*\s?k\b|\d{1,3}(?:,\d{3})+|\d{4,}`)
	year       = regexp.MustCompile(`^(?:19|20)\d\d$`)
)

// straightAfter is what may stand between a salary word and its figure.
var straightAfter = regexp.MustCompile(`(?i)^[\s:=-]*(?:(?:` + currencies.Any() + `)\s?)?`)

// WithoutSalary takes salary figures out of free text (a CV, a job
// description) before it goes to the AI: on each line, from a salary word to
// the end of the line, when an amount follows it ("Expected salary: RM
// 5,000"). Duties such as "compensation and benefits for 300 staff" are
// kept: no money follows.
func WithoutSalary(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		for _, loc := range salaryWord.FindAllStringIndex(line, -1) {
			if hasAmount(line[loc[1]:]) {
				lines[i] = line[:loc[0]] + "[salary removed]"
				break
			}
		}
	}
	return strings.Join(lines, "\n")
}

// hasAmount reports whether text (after a salary word) holds money. A
// number like a year counts only right after the word ("Salary: 2000",
// "Salary: CNY 2000"), so "salary for staff since 2019" keeps its year. Any
// currency counts, under 1,000 as well ("OMR 850", "850 dinars").
func hasAmount(text string) bool {
	if len(currencies.AmountsIn(text)) > 0 {
		return true
	}
	near := max(3, len(straightAfter.FindString(text)))
	for _, loc := range amount.FindAllStringIndex(text, -1) {
		if !year.MatchString(text[loc[0]:loc[1]]) || loc[0] <= near {
			return true
		}
	}
	return false
}

var money = regexp.MustCompile(`(?i)(?:\b(?:rm|myr|sgd|usd|idr|eur|gbp)|s\$|\$)\s?\d[\d,.]*(?:\s?k\b)?|\b\d[\d,.]*\s?k\b|\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b`)

// WithoutMoney takes every amount of money out of a short free text (a
// question someone typed), salary word or not: "RM 8,765", "$5k", "9k",
// "12,500", "OMR 850". Years and counts ("5 years", "2019") stay.
func WithoutMoney(text string) string {
	return withoutFigures(WithoutSalary(text))
}

// withoutFigures takes every amount out of text: beside any currency HyPlug
// reads, before or after it (currencies.AmountsIn), and as money has it. Both
// read the text as it was written: what one takes out never hides an amount
// from the other ("since 2023 RM 12 an hour").
func withoutFigures(text string) string {
	at := currencies.AmountsIn(text)
	for _, m := range money.FindAllStringIndex(text, -1) {
		at = append(at, [2]int{m[0], m[0] + len(strings.TrimRight(text[m[0]:m[1]], ",."))})
	}
	slices.SortFunc(at, func(a, b [2]int) int { return a[0] - b[0] })
	var out strings.Builder
	last := 0
	for _, a := range at {
		if a[0] >= last {
			out.WriteString(text[last:a[0]])
			out.WriteString(AmountRemoved)
		}
		last = max(last, a[1])
	}
	out.WriteString(text[last:])
	return out.String()
}
