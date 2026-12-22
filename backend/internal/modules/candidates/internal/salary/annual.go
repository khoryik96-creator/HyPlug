package salary

import (
	"regexp"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

var (
	// aYearRE is "a year" after a figure with its currency or words for pay
	// between: "120,000 swiss francs a year", "120k total package a yr".
	aYearRE = regexp.MustCompile(`(?i)\d\s*(?:k|m|mil|million|lakhs?|lacs?|l|crores?|cr)?(?:\s*(?:gross|nett?|total|basic|base|fixed|salary|package|ctc|` + currencies.Any() + `))*\s+(?:a|in\s+a|every|each)\s+(?:year|yr)\b`)
	// otherYearRE goes on to say the year is not how it is paid: "8,000
	// ringgit a year ago", "a year contract", "every year increment".
	otherYearRE = regexp.MustCompile(`(?i)^\s+(?:ago|back|contracts?|increments?|increases?|raise|review|extension|renewal|renewable)\b`)
)

// yearly says pay is written for a year.
func yearly(text string) bool {
	if annualRE.MatchString(text) {
		return true
	}
	for _, at := range aYearRE.FindAllStringIndex(text, -1) {
		if !otherYearRE.MatchString(text[at[1]:]) {
			return true
		}
	}
	return false
}
