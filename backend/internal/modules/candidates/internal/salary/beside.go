package salary

// What stands beside the basic salary without being paid on top of it
// (1.308.1). Both were added to it, and nothing said so:
//
//   - a total of the parts ("RM 8,000 + RM 500 allowance, total RM 8,500",
//     "... = RM 8,500", "RM 8,000, RM 96,000 a year"): only compared with
//     what they come to;
//   - a salary of its own ("RM 8,000 nett, RM 9,000 gross", "RM 8,000,
//     expected RM 9,000"): which one counts is asked.

import (
	"math/big"
	"regexp"
	"slices"
	"strings"
)

var (
	totalRE = regexp.MustCompile(`(?i)\btotal\b|^[\s(]*=`)
	// totalAfterRE is what may be a total, typed right after a part: "RM 500
	// allowance = RM 8,500", "... total RM 8,500", "... (RM 8,500 in total)".
	totalAfterRE = regexp.MustCompile(`(?i)\w([\s(]*(?:=|\b(?:in\s+)?total\b)[^\d()=]*\d[^=]*|\s*\([^\d()]*\d[^()]*\)\s*)$`)
	totalNameRE  = regexp.MustCompile(`(?i)\b(?:in\s+)?total\b\s*:?`)

	// maybeTotalRE is quick to find: without any of it there is no total.
	maybeTotalRE = regexp.MustCompile(`(?i)total|=|ye?a?r|ann|p\.?a\b`)

	// otherTimeRE says a figure is pay of another time or from someone else.
	otherTimeRE = regexp.MustCompile(`\b(?:expect\w*|ask(?:s|ed|ing)?|want\w*|hop(?:es?|ing)|looking|aim\w*|target\w*|previous\w*|prior|former\w*|was|old|last|drawn|offer\w*|counter\w*)\b|\bbefore\s*$`)
	// raiseRE is pay still to come, or already in the salary: "RM 500 increment in January".
	raiseRE = regexp.MustCompile(`\b(?:increments?|increase[ds]?|raise)\b`)
	// ownSalaryRE names a whole salary, not a part of one.
	ownSalaryRE = regexp.MustCompile(`\b(?:gross|nett?|basic|base|salary|package|ctc|min(?:imum)?|max(?:imum)?)\b`)
)

// totalsApart takes the totals out of the parts, unless nothing is left that
// can be the basic salary ("Total RM 8,500 + RM 500 allowance").
func totalsApart(parts []string) (rest, totals []string) {
	if !slices.ContainsFunc(parts, maybeTotalRE.MatchString) {
		return parts, nil
	}
	month := monthlyBase(parts)
	for _, part := range parts {
		before, total := cutTotal(part)
		if total == "" && (isTotal(part) || isYearOf(part, month)) {
			before, total = "", part
		}
		if total != "" {
			totals = append(totals, total)
		}
		if strings.TrimSpace(before) != "" {
			rest = append(rest, before)
		}
	}
	if len(totals) == 0 || !slices.ContainsFunc(rest, func(p string) bool { return canBeBase(cleanPiece(p)) }) {
		return parts, nil
	}
	return rest, totals
}

// cutTotal is a part and the total typed right after it, "" when there is none.
func cutTotal(part string) (before, total string) {
	m := totalAfterRE.FindStringSubmatchIndex(part)
	if m == nil {
		return part, ""
	}
	before, total = part[:m[2]], part[m[2]:]
	if !isTotal(total) && !isYearOf(total, monthlyBase([]string{before})) || totalRE.MatchString(before) ||
		Currency(before) != "" && Currency(total) != "" && Currency(before) != Currency(total) { // "USD 2,000 = RM 8,500"
		return part, ""
	}
	return before, total
}

func isTotal(part string) bool {
	if !totalRE.MatchString(part) {
		return false
	}
	_, ok := plainPay(part)
	return ok
}

// isYearOf reports whether a part is what the monthly pay comes to in a year
// ("RM 96,000 a year" beside "RM 8,000"): up to twice it, for what else is paid.
func isYearOf(part string, month *big.Rat) bool {
	if month == nil || !yearly(cleanPiece(part)) {
		return false
	}
	sum, ok := plainPay(part)
	if !ok {
		return false
	}
	sum = quo(sum, twelve)
	return (sum.Cmp(month) >= 0 || nearly(sum, month)) && sum.Cmp(add(month, month)) <= 0
}

// monthlyBase is the first monthly salary among the parts, nil when none is.
func monthlyBase(parts []string) *big.Rat {
	for _, part := range parts {
		if p := cleanPiece(part); canBeBase(p) && !yearly(p) {
			if sum, ok := oneSum(p); ok {
				return sum
			}
		}
	}
	return nil
}

// plainPay is the one sum of money in a part that names no allowance, bonus
// or other kind of pay.
func plainPay(part string) (*big.Rat, bool) {
	p := cleanPiece(part)
	sum, ok := oneSum(p)
	return sum, ok && sum.Cmp(hundred) >= 0 && canBeBase(p) // "total 13 months" is no sum
}

// secondSalary is what is asked of a salary beside the first.
const secondSalary = `A second salary is not added to the first: keep the current one, or say what the other is ("fixed allowance").`

// checkBeside asks when a total, for a month or a year, or a salary beside the
// basic one (others, each a month) is not what the parts come to. With
// something left out of the salary a total need not agree.
func checkBeside(out *Result, totals []string, others []*big.Rat, rules Rules) {
	fixed := add(out.Base.rat(), out.Allowances.rat())
	same := func(n *big.Rat) bool { return nearly(n, fixed) || nearly(n, out.Monthly.rat()) }
	for _, total := range totals {
		if sum, _ := oneSum(cleanPiece(total)); len(out.Excluded) == 0 && rules.Allowances && rules.Bonus && !same(sum) && !same(quo(sum, twelve)) {
			review(out, "The total typed is not what its parts add up to: check the figures.")
		}
	}
	if slices.ContainsFunc(others, func(n *big.Rat) bool { return !same(n) }) {
		review(out, secondSalary)
	}
}

// nearly: the same but for rounding ("9,170" for 9,166.67).
func nearly(a, b *big.Rat) bool {
	difference := new(big.Rat).Sub(a, b)
	return difference.Abs(difference).Cmp(quo(b, big.NewRat(200, 1))) <= 0
}

// shownTotals are the totals after the breakdown, as they were typed: " (total
// RM 8,500)", " = RM 8,500", " (RM 96,000 a year)".
func shownTotals(totals []string, currency string) string {
	var b strings.Builder
	for _, total := range totals {
		total = CleanWording(total)
		words := strings.Fields(strings.ReplaceAll(totalNameRE.ReplaceAllString(total, " "), "=", " "))
		figure := displayComponent(strings.Trim(strings.Join(words, " "), "()"), currency, false)
		switch {
		case totalNameRE.MatchString(total):
			b.WriteString(" (total " + figure + ")")
		case strings.Contains(total, "="):
			b.WriteString(" = " + figure)
		default:
			b.WriteString(" (" + figure + ")")
		}
	}
	return b.String()
}

// anotherSalary reports whether a part beside the basic salary, n a month, is
// a salary of its own. It says so, or it is a large sum that no + joins to
// the basic one and nothing names.
func anotherSalary(part string, n, base *big.Rat, plus bool) bool {
	if allowanceRE.MatchString(part) {
		return false
	}
	if otherTimeRE.MatchString(part) {
		return true
	}
	if knownAllowanceRE.MatchString(part) { // "RM 2,000 fixed"
		return !plus && n.Cmp(base) >= 0
	}
	return halfOf(n, base) && (!plus || ownSalaryRE.MatchString(part))
}

// halfOf: n is at least half of base.
func halfOf(n, base *big.Rat) bool { return add(n, n).Cmp(base) >= 0 }

// chains numbers the parts of a text so that those joined by a + have the same
// number: "RM 8,500, RM 8,000 + RM 500" are 0, 1 and 1.
type chains map[string]int

func plusChains(text string) chains {
	chains, n := chains{}, 0
	for _, piece := range strings.Split(text, "+") {
		for i, part := range strings.FieldsFunc(piece, partEnd) {
			if part = strings.TrimSpace(part); part == "" {
				continue
			}
			if i > 0 {
				n++
			}
			chains[part] = n
		}
	}
	return chains
}

// join reports whether a + joins two parts, or may: one was not kept as typed.
func (c chains) join(a, b string) bool {
	first, known := c[a]
	second, found := c[b]
	return !known || !found || first == second
}

func partEnd(r rune) bool { return r == '+' || r == ';' || r == ',' || r == '\n' }
