package salary

import (
	"math/big"
	"regexp"
	"strings"
)

var displayMoney = regexp.MustCompile(`(?i)^\s*((?:RM|MYR|SGD|USD|HKD|AUD|GBP|EUR|INR|IDR|BND|THB|PHP|VND|CNY|S\$|US\$|HK\$|A\$|\$|£|€)\s*)?([0-9]+(?:,[0-9]{3})*(?:\.[0-9]+)?)\s*(k|mil|million|m)?\b(.*)$`)
var displayMonths = regexp.MustCompile(`(?i)^\s*(\d+(?:\.\d+)?)(?:th|st|nd|rd)?\s*(?:months?|mths?)\b`)
var displayPeriod = regexp.MustCompile(`(?i)\s*(?:per\s+month|monthly|/\s*(?:month|mth|mo))\b`)

// displayedMoney: a component written as an amount ("RM 12,000"); only then
// does the breakdown get "per month".
var displayedMoney = regexp.MustCompile(`(?:^|\+ )(?:RM|[A-Z]{3}) [0-9]`)
var totalMonths = regexp.MustCompile(`(?i)^\s*(1[3-6](?:\.5)?)\s*months?\s+total\s*$`)

// commaParts: "RM 12,000, RM 400 allowance" is two parts (a comma and a space,
// not a thousands comma); used only when every part has a figure.
var commaParts = regexp.MustCompile(`,\s+`)

// monthsBonus: "1 month bonus", "2 months of bonus": months of pay as a bonus,
// not guaranteed ones (those read as the 13th month), so a performance bonus.
var monthsBonus = regexp.MustCompile(`(?i)^\s*(\d+(?:\.\d+)?)\s*(months?|mths?)\s+(?:of\s+)?(?:performance\s+)?bonus\s*$`)

// componentWord: a part that is a salary component even without a figure
// ("performance bonus", "AWS"); included: one that is part of another, not added.
var (
	componentWord = regexp.MustCompile(`(?i)\b(?:bonus|allowances?|aws|epf|commission|incentive|thr)\b`)
	includedWord  = regexp.MustCompile(`(?i)\b(?:incl(?:\.|uding|usive)?|of\s+which|i\.e\.)\b`)
)

// bareAmount: a part that is only a figure ("400", "1.5k").
var bareAmount = regexp.MustCompile(`(?i)^\s*[0-9][0-9,]*(?:\.[0-9]+)?\s*k?\s*$`)

// periodPart: a comma part that only says how often the pay is ("per annum",
// "monthly", "daily", "annual package"): the pay's period, not a remark
// (review of the 1.136.1 fixes). annualRE or nonMonthlyRE reads every word in
// otherPeriods, so FormatBreakdown can tell them from monthPeriods.
const (
	monthPeriods = `per\s+(?:month|mth|mo)|monthly|a\s+month|/\s*(?:month|mth|mo)`
	otherPeriods = `per\s+(?:annum|annual|year|day|week|hour)|annual(?:ly)?|yearly|daily|weekly|hourly|fortnightly|bi[- ]weekly|pa|p\.a\.|lpa|p\.[hdw]\.|an\s+hour|a\s+(?:day|week)|/\s*(?:yr|year|annum|annual|pa|h|hr|hour|d|day|w|wk|week)`
	payNouns     = `package|salary|pay|rate|income|gross|nett?|basic|base|ctc|total|wages?`
)

var periodPart = regexp.MustCompile(`(?i)^\s*(?:paid\s+)?(?:` + monthPeriods + `|(?:` + otherPeriods + `)(?:\s+(?:` + payNouns + `))?)\s*$`)

// withPluses is raw with its parts joined by +: commas between salary
// components ("RM 9,000, RM 400 allowance, performance bonus") become " + "
// (1.129.0). A part that is only a period ("per annum") is given back apart
// as the pay's period. From the first other part that is not pay ("2 months
// notice"), or that says it is included in another ("inclusive of 2,000
// allowance"), the rest of the line is a remark: given back apart, so the pay
// before it is still read one item at a time (review of 1.136.1). A line
// whose first part has no figure, or says what it includes, stays as written.
func withPluses(raw string) (pay string, periods, remarks []string) {
	var out []string
	for _, line := range strings.Split(raw, "\n") {
		parts := commaParts.Split(line, -1)
		if len(parts) > 1 && strings.ContainsAny(parts[0], "0123456789") && !includedWord.MatchString(parts[0]) {
			kept := []string{parts[0]}
			for _, part := range parts[1:] {
				if periodPart.MatchString(part) {
					periods = append(periods, strings.TrimSpace(part))
				} else {
					kept = append(kept, part)
				}
			}
			n := 1
			for n < len(kept) && payPart(kept[n]) && !includedWord.MatchString(kept[n]) {
				n++
			}
			if n < len(kept) {
				remarks = append(remarks, strings.Join(kept[n:], ", "))
			}
			line = strings.Join(kept[:n], " + ")
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n"), periods, remarks
}

// payPart: a part that names pay, not just one with a figure in it: a
// component, an amount in a currency, or a bare amount. "2 months notice",
// "last drawn Dec 2024" and "3 years experience" are remarks (review of 1.136.0).
// Every kind of part Calculate reads as pay counts too ("500 fixed", "200
// shift", "2 months variable", "RSU 20k", "2 months"), so the breakdown joins
// what the calculator adds or sets aside.
func payPart(p string) bool {
	n := clean(p)
	return componentWord.MatchString(p) || knownAllowanceRE.MatchString(n) ||
		variableRE.MatchString(n) || conditionalRE.MatchString(n) || bonusRE.MatchString(n) ||
		guaranteedRE.MatchString(n) || ordinalRE.MatchString(n) || monthBonusRE.MatchString(n) ||
		totalMonths.MatchString(n) || Currency(p) != "" || bareAmount.MatchString(p)
}

// FormatBreakdown expands recruiter shorthand for email presentation. Stored
// figures and original wording stay unchanged; months and percentages never
// become currency amounts and conditional pay is never labelled guaranteed.
func FormatBreakdown(raw, currency, period string) string {
	if strings.TrimSpace(raw) == "" {
		return ""
	}
	pay, periods, remarks := withPluses(raw)
	parts := strings.FieldsFunc(componentPlus(pay), func(r rune) bool { return r == '+' || r == ';' || r == '\n' })
	for i, part := range parts {
		parts[i] = displayComponent(strings.TrimSpace(part), currency, i == 0)
	}
	result := strings.Join(parts, " + ")
	base := ""
	if len(parts) > 0 {
		base = strings.ToLower(parts[0])
	}
	// A period typed after a comma counts as one typed after the amount.
	said := strings.Join(periods, " ")
	notMonthly := annualRE.MatchString(said) || nonMonthlyRE.MatchString(said)
	baseSaid := annualRE.MatchString(base) || nonMonthlyRE.MatchString(base)
	if period == "month" && displayedMoney.MatchString(result) && !baseSaid && !notMonthly && !strings.Contains(strings.ToLower(result), "per month") {
		result += " per month"
	}
	// It follows the amounts, unless it is the month just written there:
	// "RM 96,000 per annum", "RM 500 daily", "RM 8,000 per month". After an
	// amount that says its own period, it stays apart as typed.
	if said != "" && (notMonthly || !strings.Contains(strings.ToLower(result), "per month")) {
		if baseSaid {
			result += ","
		}
		result += " " + CleanWording(said)
	}
	// A remark comes after the amounts and their period: "RM 8,000 per month, 2 months notice".
	for _, remark := range remarks {
		if remark = strings.TrimSpace(remark); remark != "" {
			result += ", " + CleanWording(remark)
		}
	}
	return result
}

func displayComponent(raw, currency string, base bool) string {
	text := CleanWording(raw)
	normalized := clean(text)
	// "1 month bonus": that many months of pay as a performance bonus (1.129.0).
	if m := monthsBonus.FindStringSubmatch(text); m != nil && !base && !guaranteedRE.MatchString(normalized) {
		if n, ok := decimal(m[1]); ok && n.Cmp(twelve) < 0 {
			unit := "months"
			if n.Cmp(big.NewRat(1, 1)) == 0 {
				unit = "month"
			}
			return m[1] + " " + unit + " of performance bonus"
		}
	}
	if tenureRE.MatchString(normalized) {
		return text
	}
	if variableRE.MatchString(normalized) && !allowanceRE.MatchString(normalized) {
		// Performance months/percentages are quantities, not money.
		if displayMonths.MatchString(text) || strings.Contains(text, "%") || strings.Contains(strings.ToLower(text), "epf") {
			return text
		}
	}
	if !variableRE.MatchString(normalized) && !conditionalRE.MatchString(normalized) {
		months, isBonus, known := bonusMonths(normalized)
		if match := totalMonths.FindStringSubmatch(normalized); match != nil {
			months, _ = decimal(match[1])
			isBonus, known = months != nil, months != nil
		}
		if isBonus && known && months.Cmp(big.NewRat(13, 1)) >= 0 && months.Cmp(big.NewRat(18, 1)) <= 0 {
			if count := displayMonths.FindStringSubmatch(text); count != nil {
				if extra, ok := decimal(count[1]); ok && extra.Cmp(twelve) < 0 {
					if extra.Cmp(big.NewRat(1, 1)) == 0 {
						return "1 month fixed/contractual bonus"
					}
					return count[1] + " months fixed/contractual bonus"
				}
			}
			return plain(months) + "th month fixed/contractual bonus"
		}
	}
	for _, group := range groupedRE.FindAllString(text, -1) {
		if !westernGroupRE.MatchString(group) && !indianGroupRE.MatchString(group) {
			return text + " (amount needs review)"
		}
	}
	match := displayMoney.FindStringSubmatch(groupedNumbers(text))
	if match == nil {
		return text
	}
	tail := strings.TrimSpace(match[4])
	// A count, percentage, range, or an unexplained small number is not money.
	if strings.HasPrefix(tail, "%") || displayMonths.MatchString(text) || strings.Contains(tail, "(unit not specified)") || strings.HasPrefix(tail, "-") || strings.HasPrefix(tail, "–") {
		return text
	}
	n, ok := decimal(strings.ReplaceAll(match[2], ",", ""))
	if !ok {
		return text
	}
	n = mul(n, magnitude(strings.ToLower(match[3])))
	if n.Cmp(maxMoney) > 0 {
		return text
	}
	if match[1] == "" && match[3] == "" && n.Cmp(hundred) < 0 && ((!base && tail == "") || bonusRE.MatchString(normalized)) {
		return text + " (component needs review)"
	}
	code := Currency(text)
	if code == "" {
		code = currency
	}
	if code == "" {
		return text
	}
	if code == "MYR" {
		code = "RM"
	}
	if allowanceRE.MatchString(normalized) && !variableRE.MatchString(normalized) && !conditionalRE.MatchString(normalized) && !strings.Contains(normalized, "fixed") && !strings.Contains(normalized, "guaranteed") {
		tail = "fixed " + tail
	}
	if base && !annualRE.MatchString(normalized) && !nonMonthlyRE.MatchString(normalized) {
		tail = strings.TrimSpace(displayPeriod.ReplaceAllString(tail, ""))
	}
	if strings.HasPrefix(tail, ",") { // a remark with no space after the comma: "RM 8,000,negotiable"
		return strings.TrimSpace(code + " " + groupDisplayAmount(n) + tail)
	}
	return strings.TrimSpace(code + " " + groupDisplayAmount(n) + " " + tail)
}

func groupDisplayAmount(n *big.Rat) string {
	parts := strings.SplitN(plain(n), ".", 2)
	whole := parts[0]
	for at := len(whole) - 3; at > 0; at -= 3 {
		whole = whole[:at] + "," + whole[at:]
	}
	if len(parts) > 1 {
		fraction := parts[1]
		if len(fraction) == 1 {
			fraction += "0"
		}
		whole += "." + fraction
	}
	return whole
}
