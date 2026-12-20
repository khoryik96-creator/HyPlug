package salary

// A bonus in months written one way (1.228.2): months of bonus that are not
// stated as 13th, fixed or contractual are a performance bonus.

import (
	"math/big"
	"regexp"
)

// monthsBonus: "1 month bonus", "2 months of bonus": months of pay as a bonus,
// not guaranteed ones (those read as the 13th month), so a performance bonus.
// However it is written (1.228.2): "3 months avg bonus", "average 3 months
// bonus", "3 months variable bonus", "3 months performance", "up to 3 months
// bonus", "3 months bonus (average)"; group 1 or 3 an average, 2 "up to".
var monthsBonus = regexp.MustCompile(`(?i)^\s*(?:(avg\.?|average)(?:\s+of)?\s+|(up\s+to)\s+)?(\d+(?:\.\d+)?)\s*(?:months?|mths?)\s+(?:of\s+)?` +
	`(?:(avg\.?|average)\s+)?(?:(?:performance|variable)\s+)?(?:bonus|performance)(?:\s*\(?\s*(?:on\s+)?(avg\.?|average)\s*\)?)?\s*$`)

// bonusMonthsFirst: the same with the bonus first: "bonus 3 months", "performance bonus avg 3 months".
var bonusMonthsFirst = regexp.MustCompile(`(?i)^\s*(?:(?:performance|variable)\s+)?bonus\s+(?:of\s+)?(?:(avg\.?|average)(?:\s+of)?\s+|(up\s+to)\s+)?(\d+(?:\.\d+)?)\s*(?:months?|mths?)(?:\s*\(?\s*(?:on\s+)?(avg\.?|average)\s*\)?)?\s*$`)

// performanceBonus is a part written as months of bonus that is not fixed or
// contractual, in one wording: "[average |up to ]N month(s) of performance
// bonus" (1.228.2). Twelve months or more read as the 13th month elsewhere.
func performanceBonus(text string) (string, bool) {
	var average, upTo, count string
	if m := monthsBonus.FindStringSubmatch(text); m != nil {
		average, upTo, count = m[1]+m[4]+m[5], m[2], m[3]
	} else if m := bonusMonthsFirst.FindStringSubmatch(text); m != nil {
		average, upTo, count = m[1]+m[4], m[2], m[3]
	} else {
		return "", false
	}
	n, ok := decimal(count)
	if !ok || n.Cmp(twelve) >= 0 {
		return "", false
	}
	unit := "months"
	if n.Cmp(big.NewRat(1, 1)) == 0 {
		unit = "month"
	}
	prefix := ""
	switch {
	case upTo != "":
		prefix = "up to "
	case average != "":
		prefix = "average "
	}
	return prefix + count + " " + unit + " of performance bonus", true
}
