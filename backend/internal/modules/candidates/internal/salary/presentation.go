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

// periodPart: a comma part that only says how often the pay is, read by
// periodWords: "per annum", "monthly", "daily", "gross per annum", "per annum
// (gross)", "total annual package" (reviews of the 1.136.1 fixes). Group 1 is
// set when it is a month; bareMonth is one with nothing else ("per month").
const (
	monthPeriods = `per\s+(?:month|mth|mo)|monthly|a\s+month|/\s*(?:month|mth|mo)`
	otherPeriods = `per\s+(?:annum|annual|year|day|week|hour)|annual(?:ly)?|yearly|daily|weekly|hourly|fortnightly|bi[- ]weekly|pa|p\.a\.?|lpa|p\.[hdw]\.?|an\s+hour|a\s+(?:day|week)|/\s*(?:yr|year|annum|annual|pa|h|hr|hour|d|day|w|wk|week)`
	payNouns     = `(?:package|salary|pay|rate|income|gross|nett?|basic|base|ctc|total|wages?)`
)

var (
	periodPart = regexp.MustCompile(`(?i)^(?:paid\s+)?(?:` + payNouns + `\s+)*(?:(` + monthPeriods + `)|` + otherPeriods + `)(?:\s+` + payNouns + `)*$`)
	bareMonth  = regexp.MustCompile(`(?i)^(?:paid\s+)?(?:` + monthPeriods + `)$`)
	monthWords = regexp.MustCompile(`(?i)(?:^|\s)(?:paid\s+)?(?:` + monthPeriods + `)(?:\s|$)`)
	// remarkPeriod: a clear period of a year or less in the base line's remark;
	// the pay is then not "per month", as before 1.136.1. A bare "annual"
	// ("annual leave 14 days", "annual increment 5%") is not one.
	remarkPeriod = regexp.MustCompile(`(?i)\bper\s+(?:annum|year|day|hour|week)\b|\bp\.a\.|\b(?:yearly|annually|daily|hourly|weekly)\b|\bannual\s+(?:package|salary|ctc)\b`)
	abbrevDot    = regexp.MustCompile(`(?i)(?:^|[\s.(])[a-z]\.$`)
	asideRE      = regexp.MustCompile(`\([^()]*\)`)
)

// periodWords is a comma part as periodPart reads it: brackets are spaces
// and closing punctuation goes ("(p.a.)" reads "p.a", "per annum." "per annum").
func periodWords(part string) string {
	words := strings.Join(strings.Fields(strings.NewReplacer("(", " ", ")", " ").Replace(part)), " ")
	return strings.TrimSpace(strings.TrimRight(words, ".;,"))
}

// periodText is a period part as written after the amounts: without its
// closing punctuation or its own brackets; an abbreviation keeps its dot
// ("(per annum)." is "per annum", "p.a." stays).
func periodText(part string) string {
	text := strings.TrimSpace(strings.TrimRight(strings.TrimSpace(part), ";,"))
	if strings.HasSuffix(text, ".") && !abbrevDot.MatchString(text) {
		text = strings.TrimSpace(strings.TrimSuffix(text, "."))
	}
	if strings.HasSuffix(text, ")") && (strings.HasPrefix(text, "(") && strings.Count(text, "(") == 1 || !strings.Contains(text, "(")) {
		text = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(text, "("), ")"))
	}
	return CleanWording(text)
}

// otherPeriod: a part that only says a period other than the month, maybe
// with an aside in brackets ("annual (excluding bonus)").
func otherPeriod(part string) bool {
	for _, words := range []string{periodWords(part), periodWords(asideRE.ReplaceAllString(part, " "))} {
		if match := periodPart.FindStringSubmatch(words); match != nil && match[1] == "" {
			return true
		}
	}
	return false
}

// saysPeriod: text that says how often it is paid.
func saysPeriod(text string) bool {
	return annualRE.MatchString(text) || nonMonthlyRE.MatchString(text) || displayPeriod.MatchString(text)
}

// breakdownLines is raw read for the breakdown, without blank lines. Only
// the line holding the base (the first) is read part by part (review of
// 1.136.1): its pay parts are joined by +, and from the first other part that
// is not pay ("2 months notice"), or that says it is included in another
// ("inclusive of 2,000 allowance"), the rest is a remark. A part right after
// its first one that only says the period ("RM 96,000, per annum") is the
// base's period. Every later line is read as before 1.136.1, so no period or
// remark moves from one line to another (review of the 1.136.1 fixes).
type breakdownLines struct {
	first  string // the base line's first part
	period string // the base's period, typed right after first
	pay    string // the base line's other pay parts
	remark string // the rest of the base line, as typed
	// others is the remark without its parts that only say "per month"
	// (monthly), which the breakdown's own " per month" replaces.
	others  string
	monthly bool
	yearly  bool   // the remark clearly says a period of a year or less
	later   string // every later line
}

func readLines(raw string) breakdownLines {
	var lines []string
	for _, line := range strings.Split(raw, "\n") {
		if strings.TrimSpace(line) != "" {
			lines = append(lines, line)
		}
	}
	var b breakdownLines
	if len(lines) == 0 {
		return b
	}
	parts := commaParts.Split(lines[0], -1)
	b.first = withPluses(lines[0])
	if len(parts) > 1 && strings.ContainsAny(parts[0], "0123456789") && !includedWord.MatchString(parts[0]) {
		next := 1
		if periodPart.MatchString(periodWords(parts[1])) && !saysPeriod(parts[0]) {
			b.period, next = parts[1], 2
		}
		var pay, others []string
		for next < len(parts) && payPart(parts[next]) && !includedWord.MatchString(parts[next]) {
			pay = append(pay, parts[next])
			next++
		}
		if next < len(parts) {
			b.remark = commaParts.Split(lines[0], next+1)[next]
			for _, part := range parts[next:] {
				if bareMonth.MatchString(periodWords(part)) {
					b.monthly = true
				} else {
					others = append(others, part)
					b.yearly = b.yearly || otherPeriod(part)
				}
			}
			b.yearly = b.yearly || remarkPeriod.MatchString(b.remark)
		}
		b.first, b.pay, b.others = parts[0], strings.Join(pay, " + "), strings.Join(others, ", ")
	}
	var later []string
	for _, line := range lines[1:] {
		later = append(later, withPluses(line))
	}
	b.later = strings.Join(later, "\n")
	return b
}

// withPluses is a line with its parts joined by +: commas between salary
// components ("RM 9,000, RM 400 allowance, performance bonus") become " + "
// (1.129.0); a line with a part that is not one, or that says it is included
// in another ("inclusive of 2,000 allowance"), stays as written.
func withPluses(line string) string {
	parts := commaParts.Split(line, -1)
	components := len(parts) > 1
	for i, p := range parts {
		components = components && !includedWord.MatchString(p) && (i == 0 && strings.ContainsAny(p, "0123456789") || payPart(p))
	}
	if components {
		return strings.Join(parts, " + ")
	}
	return line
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
	b := readLines(raw)
	fields := func(text string) []string {
		return strings.FieldsFunc(componentPlus(text), func(r rune) bool { return r == '+' || r == ';' || r == '\n' })
	}
	parts := fields(b.first)
	head := len(parts)
	parts = append(parts, fields(b.pay)...)
	own := len(parts)
	parts = append(parts, fields(b.later)...)
	typedMonth := len(parts) > 0 && displayPeriod.MatchString(parts[0])
	for i, part := range parts {
		parts[i] = displayComponent(strings.TrimSpace(part), currency, i == 0)
	}
	amounts := strings.Join(parts, " + ")
	base := ""
	if len(parts) > 0 {
		base = strings.ToLower(parts[0])
	}
	// " per month" as before 1.136.1, unless the base's period says otherwise,
	// or the base line's remark clearly does ("RM 96,000, 2 months notice, per
	// annum") or already says "per month".
	match := periodPart.FindStringSubmatch(periodWords(b.period))
	monthPeriod := match != nil && match[1] != ""
	monthWritten := strings.Contains(strings.ToLower(amounts+" "+b.others), "per month")
	perMonth := period == "month" && displayedMoney.MatchString(amounts) && !annualRE.MatchString(base) && !nonMonthlyRE.MatchString(base) && !monthWritten
	if b.period != "" && !monthPeriod || !typedMonth && !monthPeriod && !b.monthly && b.yearly {
		perMonth = false
	}
	// The base's period follows its amounts, unless it is the month the
	// breakdown adds: "RM 96,000 per annum", "RM 500 daily", "RM 8,000 per month".
	result := strings.Join(parts[:head], " + ")
	said := periodText(b.period)
	if monthPeriod && (perMonth || monthWritten) { // "RM 8,000, gross per month": "RM 8,000 gross per month"
		said = strings.Join(strings.Fields(monthWords.ReplaceAllString(said, " ")), " ")
	}
	if said != "" {
		result += " " + said
	}
	result = plus(result, parts[head:own])
	remark := strings.TrimSpace(b.remark)
	if b.monthly && (perMonth || monthWritten || monthPeriod) {
		remark = strings.TrimSpace(b.others) // never "per month" twice
	}
	if remark != "" && own < len(parts) { // a remark stays on its line
		result, remark = result+", "+CleanWording(remark), ""
	}
	result = plus(result, parts[own:])
	if perMonth {
		result += " per month"
	}
	// A remark comes after the amounts and their period: "RM 8,000 per month, 2 months notice".
	if remark != "" {
		result += ", " + CleanWording(remark)
	}
	return result
}

// plus is text with more components after it, joined by +.
func plus(text string, more []string) string {
	if text != "" && len(more) > 0 {
		text += " + "
	}
	return text + strings.Join(more, " + ")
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
