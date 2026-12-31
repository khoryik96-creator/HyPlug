package salary

import (
	"math/big"
	"regexp"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

var (
	// aYearRE is "a year" after a figure with its currency or words for pay
	// between: "120,000 swiss francs a year", "120k total package a yr",
	// "6,000 travel allowance once a year".
	aYearRE = regexp.MustCompile(`(?i)\d\s*(?:k|m|mil|million|lakhs?|lacs?|l|crores?|cr)?(?:\s*(?:gross|nett?|total|basic|base|fixed|salary|package|ctc|once|(?:` + allowanceWords + `)s?|` +
		currencies.Any() + `))*\s+(?:a|in\s+a|every|each)\s+(?:year|yr)\b`)
	quarterRE = regexp.MustCompile(`(?i)\b(?:a|per|every|each)\s+quarter\b|\bquarterly\b|/\s*(?:qtr|quarter)\b`)
	// otherYearRE goes on to say the year is not how it is paid: "8,000
	// ringgit a year ago", "a year contract", "every year increment".
	otherYearRE = regexp.MustCompile(`(?i)^\s+(?:ago|back|contracts?|increments?|increases?|raise|review|extension|renewal|renewable)\b`)
	// eachYearRE is what happens once a year, and says nothing of the pay
	// beside it: "8,000 and yearly increment".
	eachYearRE = regexp.MustCompile(`(?i)\b(?:annual|yearly)\s+(?:salary\s+)?(?:increments?|increases?|raise|reviews?|appraisals?|adjustments?|leaves?)\b`)
)

// aMonth is n, written for a year or a quarter, as a month's.
func aMonth(n *big.Rat, text string) *big.Rat {
	switch {
	case yearly(text):
		return quo(n, twelve)
	case quarterRE.MatchString(text):
		return quo(n, big.NewRat(3, 1))
	}
	return n
}

// otherPeriod says pay is written for another time than a month.
func otherPeriod(text string) bool {
	return yearly(text) || nonMonthlyRE.MatchString(text) || quarterRE.MatchString(text)
}

// yearly says pay is written for a year.
func yearly(text string) bool {
	if annualRE.MatchString(eachYearRE.ReplaceAllString(text, " ")) {
		return true
	}
	for _, at := range aYearRE.FindAllStringIndex(text, -1) {
		if !otherYearRE.MatchString(text[at[1]:]) {
			return true
		}
	}
	return false
}
