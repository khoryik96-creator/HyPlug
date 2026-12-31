package salary

import (
	"math/big"
	"regexp"
	"slices"
	"strings"
)

func negativeMoney(text string) bool {
	first := numberRE.FindStringIndex(text)
	if first == nil {
		return false
	}
	prefix := strings.TrimSpace(text[:first[0]])
	return strings.HasSuffix(prefix, "-") || minusCurrencyRE.MatchString(prefix)
}

func review(out *Result, message string) {
	out.ReviewRequired = true
	inform(out, message)
}

func inform(out *Result, message string) {
	if !slices.Contains(out.Warnings, message) {
		out.Warnings = append(out.Warnings, message)
	}
}

func finish(out *Result) {
	if out.bonusCurrency != "" && out.CurrentCurrency != "" && out.bonusCurrency != out.CurrentCurrency {
		review(out, "Guaranteed bonus currency differs from the basic salary.")
	}
	if out.relativeExpected {
		if !out.HasCurrent {
			review(out, "A current fixed salary is needed for a percentage or lateral expectation.")
			out.ExpectedMin, out.ExpectedMax = nil, nil
		} else if out.ExpectedCurrency != "" && out.ExpectedCurrency != out.CurrentCurrency {
			review(out, "A percentage or lateral expectation cannot change currency without a converted amount.")
			out.ExpectedMin, out.ExpectedMax = nil, nil
		} else {
			out.ExpectedCurrency = out.CurrentCurrency
		}
	}
	for _, n := range []Money{out.Base, out.Allowances, out.Bonus, out.Monthly} {
		if !validMoney(n.rat()) {
			review(out, "The calculated salary is outside the supported range.")
		}
	}

}

// Keep gross/nett alternatives separate from additive package components.
func preferGross(parts []string) []string {
	alternative := func(s string) bool {
		s = clean(s)
		return millionRE.MatchString(s) && !bonusRE.MatchString(s) && !variableRE.MatchString(s)
	}
	first, pick := -1, -1
	for i, part := range parts {
		if !alternative(part) {
			continue
		}
		if first < 0 {
			first = i
			pick = i
		}
		if strings.Contains(clean(part), "gross") {
			pick = i
			break
		}
	}
	if pick < 0 {
		return parts
	}
	chosen := parts[pick]
	if Currency(chosen) == "" {
		if c := Currency(parts[first]); c != "" {
			chosen = c + " " + chosen
		}
	}
	if yearly(clean(parts[first])) && !yearly(clean(chosen)) && !nonMonthlyRE.MatchString(clean(chosen)) {
		chosen = "annual " + chosen
	}
	out := []string{chosen}
	for i, part := range parts {
		if i != pick && !alternative(part) {
			out = append(out, part)
		}
	}
	return out
}

// Named allowances cannot supply the basic-pay figure used for bonus accrual.
// Prefer an explicitly named base; otherwise retain the first eligible amount
// (of "expected RM 9,000, current RM 8,000" the current one).
func preferBase(parts []string) []string {
	best := -1
	for i, part := range parts {
		if !canBeBase(part) {
			continue
		}
		if best < 0 || otherTimeRE.MatchString(parts[best]) && !otherTimeRE.MatchString(part) && halfOfPart(part, parts[best]) {
			best = i
		}
		if baseRE.MatchString(part) {
			best = i
			break
		}
	}
	if best <= 0 {
		return parts
	}
	out := []string{parts[best]}
	out = append(out, parts[:best]...)
	return append(out, parts[best+1:]...)
}

// halfOfPart: the figure of a is at least half of b's.
func halfOfPart(a, b string) bool {
	n, _ := amount(a)
	of, _ := amount(b)
	return halfOf(n, of)
}

// canBeBase: a figure that is no allowance, bonus or other pay beside the basic salary.
func canBeBase(part string) bool {
	if allowanceRE.MatchString(part) || bonusRE.MatchString(part) || guaranteedRE.MatchString(part) ||
		variableRE.MatchString(part) || conditionalRE.MatchString(part) || tenureRE.MatchString(part) {
		return false
	}
	n, ok := amount(part)
	return ok && !isCount(n, part)
}

// isCount: a small figure without a currency counts something, it is no sum:
// "2 travel allowances", "5 days travel allowance", "6 months contract".
func isCount(n *big.Rat, part string) bool {
	return n.Cmp(big.NewRat(20, 1)) <= 0 && Currency(part) == ""
}

var (
	minusCurrencyRE = regexp.MustCompile(`(?i)(^|\s)-\s*(?:[a-z]{1,3}\$|[a-z]{2,3}|[€£₹$])\s*$`)
	millionRE       = regexp.MustCompile(`(?i)\d\s*(mil|million|m)\b`)
	baseRE          = regexp.MustCompile(`(?i)\b(?:basic|base)\b`)
)
