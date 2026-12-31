package salary

// A figure typed right against its word ("RM 1,500fixed allowance", "8kbasic")
// is read, and shown, as if the two stood apart (1.307.2). Without the space
// it was no figure to the reader: the allowance was left out, or the figure's
// first digits were taken for all of it ("1.5kallowance" for 1).

import (
	"regexp"
	"slices"
)

// allowanceWords name an allowance.
const allowanceWords = `allowance|transport|housing|meal|phone|mobile|internet|parking|petrol|fuel|travel|living`

var (
	// payWordRE is a figure, with its k or million, and a word that goes with
	// pay, by how it begins ("fix", "fixd" and "fixed" are one).
	payWordRE = regexp.MustCompile(`(?i)(\d(?:k|mil|million|m|lakhs?|lacs?)?)(` + allowanceWords + `|alow|fix|guar|gaur|garan|contra|bonus|aws\b|` +
		`basic|base|gross|nett?|total|package|salary|car\b|hp\b|medical|mileage|laptop|` +
		`monthly|daily|hourly|weekly|yearly|annual|per\s|p\.?[ma]\b|p\.[dh]\.|nego|above|onward)`)
	// otherAllowanceRE is an allowance of any other kind ("2kdental
	// allowance"); kWordRE one whose own first letter is the k ("300kids").
	otherAllowanceRE = regexp.MustCompile(`(?i)(\d)(k?)([a-z]{3,})((?:\s+[a-z]+)?\s+allowance)`)
	kWordRE          = regexp.MustCompile(`(?i)^k(?:id|it|in|il|ey|n)`)
	// notAKindRE is a count ("5days", "2way"), or may begin with the figure's million or lakh ("2mdental").
	notAKindRE = regexp.MustCompile(`(?i)^(?:th|days?|years?|yrs|weeks?|wks|hours?|hrs|times|way|m|l)`)
	// A bonus in months, whichever is said first: "2months fixed bonus", "AWS 1.5mths".
	monthsFirstRE = regexp.MustCompile(`(?i)(\d)(mo?n?ths?\b[^+;,\n]*(?:bonus|\baws\b|\bthr\b))`)
	monthsLastRE  = regexp.MustCompile(`(?i)((?:bonus|\baws\b|\bthr\b)[^+;,\n\d]*\d+(?:\.\d+)?)(mo?n?ths?\b)`)
	decimalsRE    = regexp.MustCompile(`^\.\d`)
)

// apart puts the space back between a figure and the word typed against it.
func apart(text string) string {
	text = payWordRE.ReplaceAllString(text, "$1 $2")
	return otherAllowanceRE.ReplaceAllStringFunc(text, func(s string) string {
		m := otherAllowanceRE.FindStringSubmatch(s)
		switch {
		case notAKindRE.MatchString(m[3]):
			return s
		case kWordRE.MatchString(m[2] + m[3]):
			return m[1] + " " + m[2] + m[3] + m[4]
		}
		return m[1] + m[2] + " " + m[3] + m[4]
	})
}

// monthsApart does so for the months of a bonus.
func monthsApart(text string) string {
	return monthsLastRE.ReplaceAllString(monthsFirstRE.ReplaceAllString(text, "$1 $2"), "$1 $2")
}

// halfRead reports whether a figure in s is read only up to its decimals, as
// the word right against it is not known ("1.5x" would be 1).
func halfRead(s string) bool {
	return slices.ContainsFunc(numberRE.FindAllStringIndex(s, -1), func(at []int) bool { return decimalsRE.MatchString(s[at[1]:]) })
}
