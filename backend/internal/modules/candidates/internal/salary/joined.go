package salary

// Pay joined with "&" or "and" ("RM 8,000 & RM 500 allowance") is added up,
// and shown, as if a + stood there (1.308.1); it was asked about, and the
// salary had no figure. Only where nothing else can be meant: one sum of
// money before it, and after it an allowance with a smaller sum of its own,
// a bonus or other extra, or what is given without a sum ("& housing
// provided"), in words that say no more than that; or two extras of which one
// is guaranteed ("AWS & performance bonus"). "RM 8,000 & above", "RM 8,000 &
// RM 9,000" and "travel & meal allowance" stay as typed.

import (
	"math/big"
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

var (
	joinRE = regexp.MustCompile(`(?i)&|\b(?:and|dan)\b`)
	nameRE = regexp.MustCompile(`(?i)\b[a-z]{1,2}&[a-z]{1,2}\b`)
	wordRE = regexp.MustCompile(`[a-z]+`)
	// asideRE says the sum before the join is no basic salary on its own:
	// what is joined may be in it, or left out of it.
	asideRE = regexp.MustCompile(`\b(?:incl\w*|excl\w*|with|without|no|not|or|if|less|minus|except|total|of\s+which|compris\w*|cover\w*|consist\w*)\b`)
	// What an allowance or an extra after the join may say besides its sum,
	// its currency and what it is for.
	allowanceSaysRE = regexp.MustCompile(`^(?:a|an|another|extra|additional|also|fixed|guaranteed|monthly|per|months?|pm|p|m|once|every|each|year|yearly|annum|annual|for|of|in|cash|flat|card|subsidy|allowances?)$`)
	extraSaysRE     = regexp.MustCompile(`^(?:a|an|no|without|up|to|of|on|per|th|st|nd|rd|months?|bonus|aws|thr|epf|socso|eis|commissions?|incentives?|rsus?|esop|stocks?|options?|one|off|time|sign|joining|` +
		`kpi|sales|variable|performance|annual|yearly|quarterly|discretionary|contractual|guaranteed|fixed|average|avg|festive|hari|raya|employer|contribution|` +
		`claims?|medical|dental|optical|mileage|company|individual|based|depend(?:s|ing))$`)
	// salarySaysRE are the words of a salary with nothing else beside it.
	salarySaysRE = regexp.MustCompile(`^(?:basic|base|gross|nett?|salary|pay|fixed|current\w*|now|at|is|monthly|per|a|months?|pm|p|m)$`)
	// notAKindOfRE are words that are no kind of allowance ("5 days travel allowance").
	notAKindOfRE = regexp.MustCompile(`^(?:is|was|are|it|its|the|this|that|which|then|now|new|old|previous|last|current\w*|expect\w*|ask\w*|basic|base|gross|nett?|salary|package|total|` +
		`with\w*|incl\w*|excl\w*|no|not|non|or|to|from|at|after|before|until|times?|way|trips?|nights?|days?|weeks?|years?|hours?|percent|unpaid|half|double)$`)
)

// joined is raw with a + for every "&" or "and" that adds pay to pay.
func joined(raw string) string {
	if len(joinsIn(raw)) == 0 {
		return raw
	}
	var out strings.Builder
	most, from := new(big.Rat), 0 // most: the largest sum so far
	for to := range len(raw) + 1 {
		if to < len(raw) && (!partEnd(rune(raw[to])) || raw[to] == ',' && insideFigure(raw, to)) {
			continue
		}
		out.WriteString(joinedPart(raw[from:to], most))
		if to < len(raw) {
			out.WriteByte(raw[to])
		}
		from = to + 1
	}
	return out.String()
}

// insideFigure: the comma at i is one of a figure's ("8,000").
func insideFigure(text string, i int) bool {
	digit := func(i int) bool { return i >= 0 && i < len(text) && text[i] >= '0' && text[i] <= '9' }
	return digit(i-1) && digit(i+1)
}

// joinedPart is joined for one part. most is the largest sum before it, and
// takes in the part's own.
func joinedPart(part string, most *big.Rat) string {
	pieces, joins := piecesOf(part)
	out, last := pieces[0], pieces[0] // last: what was typed since the last +
	for i, next := range pieces[1:] {
		if addsTo(cleanPiece(last), next, most) {
			out, last = out+"+"+next, next
			continue
		}
		out, last = out+joins[i]+next, last+joins[i]+next
	}
	if sum, ok := oneSum(cleanPiece(last)); ok && !isTotal(last) && sum.Cmp(most) > 0 {
		most.Set(sum)
	}
	return out
}

// piecesOf cuts a part at its joins. Words without a figure that name no extra
// go on with what is before them ("RM 500 car & phone allowance" is one piece),
// but for what comes with the salary ("RM 8,000 & housing provided").
func piecesOf(part string) (pieces, between []string) {
	joins := append(joinsIn(part), []int{len(part), len(part)}) // and its end
	pieces = []string{part[:joins[0][0]]}
	for i, at := range joins[:len(joins)-1] {
		join, text := part[at[0]:at[1]], part[at[1]:joins[i+1][0]]
		if !strings.ContainsAny(text, "0123456789") {
			words, last := cleanPiece(text), len(pieces)-1
			if !namesExtra(words) && (!isAllowance(words) || !onlyASalary(cleanPiece(pieces[last]))) {
				pieces[last] += join + text
				continue
			}
		}
		pieces, between = append(pieces, text), append(between, join)
	}
	return pieces, between
}

// addsTo reports whether next is pay on top of before. most, the largest sum
// typed earlier, takes in that of before.
func addsTo(before, next string, most *big.Rat) bool {
	if asideRE.MatchString(before) {
		return false
	}
	next, _ = cutTotal(next)
	after := cleanPiece(next)
	onlyExtras := namesExtra(after) && !slices.ContainsFunc(wordsIn(after), func(w string) bool { return !extraSaysRE.MatchString(w) })
	if namesExtra(before) { // "RSU 20k & RM 200 parking", after the salary
		if namesExtra(after) {
			return onlyExtras && oneGuaranteed(before, after)
		}
		figure, name := numberRE.FindStringIndex(after), allowanceRE.FindStringIndex(after)
		return figure != nil && name != nil && (figure[0] < name[0] || numberRE.MatchString(before)) && anAllowance(after, most, yearly(after))
	}
	sum, ok := oneSum(before)
	if !ok || most.Sign() > 0 && !allowanceRE.MatchString(before) {
		return false // of two salaries, which one it adds to is asked
	}
	if sum.Cmp(most) > 0 {
		most.Set(sum)
	}
	if namesExtra(after) {
		return onlyExtras
	}
	return !numberRE.MatchString(after) || anAllowance(after, most, yearly(before)) // without a sum: piecesOf kept it apart
}

// oneGuaranteed: two extras are not guaranteed for the same months, but at
// least one is: left in one part, both were left out ("AWS & commission").
func oneGuaranteed(a, b string) bool {
	guaranteed := func(text string) *big.Rat {
		if months, _, known := bonusMonths(text); known && len(bonusNumberRE.FindAllString(text, 2)) < 2 {
			return months
		}
		return new(big.Rat)
	}
	return guaranteed(a).Cmp(guaranteed(b)) != 0
}

// isAllowance: words name an allowance, or pay that depends on something.
func isAllowance(words string) bool {
	return allowanceRE.MatchString(words) || conditionalRE.MatchString(words)
}

// onlyASalary: the words beside a figure say no more than what a salary is.
func onlyASalary(text string) bool {
	return !slices.ContainsFunc(wordsIn(text), func(w string) bool { return !salarySaysRE.MatchString(w) })
}

// anAllowance reports whether text is one allowance with a sum of its own,
// smaller than most, for a year when forAYear and else for a month.
func anAllowance(text string, most *big.Rat, forAYear bool) bool {
	sum, ok := oneSum(text)
	return ok && !isCount(sum, text) && sum.Cmp(most) < 0 && allowanceRE.MatchString(text) && onlyAnAllowance(wordsIn(text)) && yearly(text) == forAYear
}

// onlyAnAllowance reports whether words say no more than what an allowance is
// for: at most two not known here, right before a word that names one ("home
// office allowance").
func onlyAnAllowance(words []string) bool {
	names := func(i int) bool { return i < len(words) && allowanceRE.MatchString(words[i]) }
	for i, w := range words {
		if !allowanceSaysRE.MatchString(w) && !names(i) && (notAKindOfRE.MatchString(w) || !names(i+1) && !names(i+2)) {
			return false
		}
	}
	return true
}

// namesExtra: a bonus or other pay that is no allowance.
func namesExtra(text string) bool {
	return !allowanceRE.MatchString(text) && (bonusRE.MatchString(text) || guaranteedRE.MatchString(text) || ordinalRE.MatchString(text) ||
		monthBonusRE.MatchString(text) || variableRE.MatchString(text))
}

// oneSum is the only figure in text (a range's higher end), not a percentage.
func oneSum(text string) (*big.Rat, bool) {
	if strings.Contains(text, "%") || negativeMoney(text) {
		return nil, false
	}
	if higher, _, ok := higherOfRange(text); ok {
		text = higher
	}
	if len(numberRE.FindAllString(text, -1)) != 1 {
		return nil, false
	}
	return amount(text)
}

// joinsIn is where "&" and "and" stand in text, but in a short name ("R&D", "A&B").
func joinsIn(text string) [][]int {
	names := nameRE.FindAllStringIndex(text, -1)
	return slices.DeleteFunc(joinRE.FindAllStringIndex(text, -1), func(at []int) bool {
		return slices.ContainsFunc(names, func(name []int) bool { return name[0] < at[0] && at[1] < name[1] })
	})
}

// cleanPiece is clean for words whose own joins ("travel & meal") say nothing here.
func cleanPiece(text string) string {
	for _, at := range slices.Backward(joinsIn(text)) {
		text = text[:at[0]] + " " + text[at[1]:]
	}
	return strings.TrimSpace(clean(text))
}

// wordsIn are a clean text's words without its figures and currencies.
func wordsIn(text string) []string {
	for _, f := range slices.Backward(currencies.In(text)) {
		text = text[:f.From] + " " + text[f.To:]
	}
	return wordRE.FindAllString(numberRE.ReplaceAllString(text, " "), -1)
}
