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
// However it is written (1.228.2): "3 months avg bonus", "average 3 months
// bonus", "3 months variable bonus", "3 months performance", "up to 3 months
// bonus", "3 months bonus (average)"; group 1 or 3 an average, 2 "up to".
var monthsBonus = regexp.MustCompile(`(?i)^\s*(?:(avg\.?|average)(?:\s+of)?\s+|(up\s+to)\s+)?(\d+(?:\.\d+)?)\s*(?:months?|mths?)\s+(?:of\s+)?` +
	`(?:(avg\.?|average)\s+)?(?:(?:performance|variable)\s+)?(?:bonus|performance)(?:\s*\(?\s*(?:on\s+)?(avg\.?|average)\s*\)?)?\s*$`)

// bonusMonthsFirst: the same with the bonus first: "bonus 3 months", "performance bonus avg 3 months".
var bonusMonthsFirst = regexp.MustCompile(`(?i)^\s*(?:(?:performance|variable)\s+)?bonus\s+(?:of\s+)?(?:(avg\.?|average)(?:\s+of)?\s+|(up\s+to)\s+)?(\d+(?:\.\d+)?)\s*(?:months?|mths?)(?:\s*\(?\s*(?:on\s+)?(avg\.?|average)\s*\)?)?\s*$`)

// componentWord: a part that is a salary component even without a figure
// ("performance bonus", "AWS"); included: one that is part of another, not added.
var (
	componentWord = regexp.MustCompile(`(?i)\b(?:bonus|allowances?|aws|epf|commission|incentive|thr)\b`)
	includedWord  = regexp.MustCompile(`(?i)\b(?:incl(?:\.|uding|usive)?|of\s+which|i\.e\.)\b`)
)

// bareAmount: a part that is only a figure ("400", "1.5k").
var bareAmount = regexp.MustCompile(`(?i)^\s*[0-9][0-9,]*(?:\.[0-9]+)?\s*k?\s*$`)

// withPluses is raw with its parts joined by +: commas between salary
// components ("RM 9,000, RM 400 allowance, performance bonus") become " + "
// (1.129.0); a line with a part that is not one, or that says it is included
// in another ("inclusive of 2,000 allowance"), stays as written.
func withPluses(raw string) string {
	var out []string
	for _, line := range strings.Split(raw, "\n") {
		parts := commaParts.Split(line, -1)
		components := len(parts) > 1
		for i, p := range parts {
			components = components && !includedWord.MatchString(p) && (i == 0 && strings.ContainsAny(p, "0123456789") || payPart(p))
		}
		if components {
			line = strings.Join(parts, " + ")
		}
		out = append(out, line)
	}
	return strings.Join(out, "\n")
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
	if result, ok := withRemark(raw, currency, period); ok {
		return result
	}
	return breakdown(raw, currency, period)
}

// breakdown is FormatBreakdown for every line read part by part.
func breakdown(raw, currency, period string) string {
	parts := strings.FieldsFunc(componentPlus(withPluses(raw)), separator)
	for i, part := range parts {
		parts[i] = displayComponent(strings.TrimSpace(part), currency, i == 0)
	}
	result := strings.Join(parts, " + ")
	base := ""
	if len(parts) > 0 {
		base = strings.ToLower(parts[0])
	}
	if period == "month" && displayedMoney.MatchString(result) && !annualRE.MatchString(base) && !nonMonthlyRE.MatchString(base) && !strings.Contains(strings.ToLower(result), "per month") {
		// After the last monthly amount, never after a bonus (1.228.2): "RM 37,500 per month
		// + 2 months of performance bonus", not "... performance bonus per month".
		at := monthlyAnchor(parts)
		parts[at] += " per month"
		result = strings.Join(parts, " + ")
	}
	return result
}

// monthlyAmount: a part written as an amount ("RM 400 fixed allowance").
var monthlyAmount = regexp.MustCompile(`^(?:RM|[A-Z]{3}) [0-9]`)

// monthlyAnchor is the part "per month" goes after: the last amount that is
// not a bonus or other variable pay, else the base.
func monthlyAnchor(parts []string) int {
	at := 0
	for i, p := range parts {
		n := clean(p)
		if monthlyAmount.MatchString(p) && !bonusRE.MatchString(n) && !variableRE.MatchString(n) {
			at = i
		}
	}
	return at
}

func separator(r rune) bool { return r == '+' || r == ';' || r == '\n' }

// withRemark (review of 1.136.1): the line holding the base pay, the first
// that is not blank, when withPluses keeps it whole because a part after its
// first comma is not pay ("RM 8,000, 2 months notice"). Read as one
// component, its base was lost ("RM 8,000, 14 months bonus, 2 months notice"
// read as a 14th month) or labelled "fixed", an item was misread with the
// remark after it ("AWS, 2 months notice" as a 14th month), and "per month"
// came after the remark. So the base's part of that line is written as typed,
// only its amount written as on any line, and an item that the remark makes
// read otherwise is written as typed. On its own, the line then gets
// "per month" after the base's amount and the words typed with it, before
// its remark or next item: "RM 8,000 per month, 2 months notice", "INR 12
// lakhs per month, 2 months notice", "RM 8,000 per month + AWS, 2 months
// notice". Everything else reads as before: ok is false for any other input,
// or when the base is not plainly an amount.
func withRemark(raw, currency, period string) (string, bool) {
	lines := strings.Split(raw, "\n")
	for len(lines) > 0 && strings.TrimSpace(lines[0]) == "" {
		lines = lines[1:]
	}
	if len(lines) == 0 || !hasRemark(lines[0]) {
		return "", false
	}
	fields := strings.FieldsFunc(componentPlus(lines[0]), separator)
	amount, rest, ok := leadingAmount(CleanWording(strings.TrimSpace(fields[0])), currency)
	if !ok {
		return "", false
	}
	first := []string{amount + rest}
	for _, part := range fields[1:] {
		if part = strings.TrimSpace(part); part != "" {
			first = append(first, lineItem(part, currency))
		}
	}
	var later []string
	for _, part := range strings.FieldsFunc(componentPlus(withPluses(strings.Join(lines[1:], "\n"))), separator) {
		if part = strings.TrimSpace(part); part != "" {
			later = append(later, displayComponent(part, currency, false))
		}
	}
	// "per month" as before: none when the base's part says a period or
	// "per month" is written. When the line says no period at all, it goes
	// after the base's own words if the line is alone, at the end if not; when
	// only another part of the line says one ("RM 8,000 + RM 400 allowance,
	// per annum"), it stays where it was, if it was added at all.
	shown := strings.Join(first, " + ")
	result := strings.Join(append([]string{shown}, later...), " + ")
	if period != "month" || !displayedMoney.MatchString(amount) || saysPeriod(first[0]) || saysPeriod(clean(first[0])) ||
		saysMonth(rest) || strings.Contains(strings.ToLower(result), "per month") {
		return result, true
	}
	if saysPeriod(shown) || saysPeriod(clean(shown)) {
		if addsPerMonth(raw, currency, period) {
			result += " per month"
		}
		return result, true
	}
	if own, _ := ownWords(strings.TrimSpace(rest)); periodWord.MatchString(own) || len(later) > 0 && (periodWord.MatchString(strings.Join(later, " ")) || saysPeriod(strings.Join(later, " "))) {
		// A period the calculator does not read ("RM96k a year, 5 years
		// experience", "\nper annum"): "per month" only if it was there before.
		if !addsPerMonth(raw, currency, period) {
			return result, true
		}
	}
	if len(later) > 0 {
		// After the last monthly amount below, never after a bonus (1.228.2).
		for i := len(later) - 1; i >= 0; i-- {
			if n := clean(later[i]); monthlyAmount.MatchString(later[i]) && !bonusRE.MatchString(n) && !variableRE.MatchString(n) {
				later[i] += " per month"
				return strings.Join(append([]string{shown}, later...), " + "), true
			}
		}
		return result, true
	}
	after := strings.TrimSpace(rest)
	if after != "" && !afterAmount.MatchString(after) || rangeWord.MatchString(after) || currencyWord.MatchString(after) {
		return "", false
	}
	own, remark := ownWords(after)
	first[0] = amount + beforeBracket(own, " per month") + remark
	return strings.Join(first, " + "), true
}

// addsPerMonth: breakdown, reading the whole of raw, adds "per month" (wherever it puts it).
func addsPerMonth(raw, currency, period string) bool {
	return strings.Contains(breakdown(raw, currency, period), " per month")
}

// beforeBracket adds words after the base's own words, or before the first
// bracket they leave open ("RM 9,000 (basic + fixed allowance)" split at its
// "+"), so they never land inside it: "RM 9,000 per month (basic + ...".
func beforeBracket(own, words string) string {
	open := []int{}
	for i, r := range own {
		switch {
		case r == '(':
			open = append(open, i)
		case r == ')' && len(open) > 0:
			open = open[:len(open)-1]
		}
	}
	if len(open) == 0 {
		return own + words
	}
	return strings.TrimRight(own[:open[0]], " \t") + words + " " + own[open[0]:]
}

// ownWords splits what follows the base amount into the words typed with it
// ("lakhs", "a year", "(basic, nett)"), with a space before them, and the
// remark from the first comma after them on: "per month" goes between the two,
// never between the amount and its words ("INR 12 lakhs per month, 2 months
// notice", not "INR 12 per month lakhs").
func ownWords(after string) (own, remark string) {
	if strings.HasPrefix(after, ",") {
		return "", after
	}
	own = after
	for _, at := range commaParts.FindAllStringIndex(after, -1) {
		if before := after[:at[0]]; strings.Count(before, "(") <= strings.Count(before, ")") {
			// The remark starts at the first of doubled commas ("basic,, 2 months notice").
			own = strings.TrimRight(before, ", \t")
			remark = strings.TrimSpace(after[len(own):])
			break
		}
	}
	if own != "" {
		own = " " + own
	}
	return own, remark
}

// lineItem is an item after the base on its line, as on any line, unless the
// remark typed after it changes how it reads ("AWS, 2 months notice" read as
// a 14th month, "AWS" alone as the 13th): it is then written as typed.
func lineItem(part, currency string) string {
	shown := displayComponent(part, currency, false)
	parts := commaParts.Split(part, -1)
	for i, p := range parts {
		if i > 0 && strings.TrimSpace(p) != "" && !payPart(p) {
			if strings.HasSuffix(shown, "fixed/contractual bonus") && shown != displayComponent(strings.Join(parts[:i], ", "), currency, false) {
				return CleanWording(part)
			}
			break
		}
	}
	return shown
}

// afterAmount: what may follow the base amount when "per month" is written
// after its words: a remark, a pay item, an aside or a word; not "-9,000" or
// "/-". Not the second figure of a range ("RM 8,000 to 9,000") or a currency
// written after the amount ("8,000 RM"): "per month" then stays at the end.
var (
	afterAmount  = regexp.MustCompile(`^(?:,|\+|;|\(|[A-Za-z])`)
	rangeWord    = regexp.MustCompile(`(?i)^(?:to|or|till|until)\b`)
	currencyWord = regexp.MustCompile(`(?i)^(?:RM|MYR|SGD|USD|HKD|AUD|GBP|EUR|INR|IDR|BND|THB|PHP|VND|CNY|Rs)\b`)
	periodWord   = regexp.MustCompile(`(?i)\b(?:a\s+)?(?:yr|year|annum|hr|hour|wk|week|diem)\b|\bp\.?\s?a\b|p/a|\bph\b|\bpd\b|every\s+\w+\s+weeks?|per\s+(?:shift|project|session)`)
	monthShort   = regexp.MustCompile(`(?i)^(?:p\.?m\b|a\s+month\b|per\s+(?:calendar\s+)?(?:mo|mth|mnth|month)\b|m(?:o?n)?thly\b|/\s*m\b)`)
)

// saysMonth: the base's words, after its amount, say "a month" in a short
// form, right after the amount ("RM 8,000 p.m., ...") or as a whole part
// ("RM 8,000, a month"), so no "per month" is added to it.
func saysMonth(rest string) bool {
	if monthShort.MatchString(strings.TrimSpace(rest)) {
		return true
	}
	for _, part := range commaParts.Split(rest, -1)[1:] {
		part = strings.TrimSuffix(strings.TrimSpace(part), ".")
		if match := monthShort.FindString(part); match != "" && len(strings.TrimSuffix(match, ".")) == len(part) {
			return true
		}
	}
	return false
}

// hasRemark: a line with a part after its first comma that is not pay.
func hasRemark(line string) bool {
	parts := commaParts.Split(line, -1)
	for _, p := range parts[1:] {
		if strings.TrimSpace(p) != "" && !payPart(p) {
			return true
		}
	}
	return false
}

// saysPeriod: text that says how often it is paid.
func saysPeriod(text string) bool {
	return annualRE.MatchString(text) || nonMonthlyRE.MatchString(text) || displayPeriod.MatchString(text)
}

// leadingAmount is text's first amount written as displayComponent writes a
// base ("RM 8,000"), and the rest of text as typed. ok is false where
// displayComponent would not write that amount as money (a count, range,
// tenure, unreadable or small figure), or when the typed amount is not the one
// it reads (other digit grouping).
func leadingAmount(text, currency string) (amount, rest string, ok bool) {
	head := commaParts.Split(text, 2)[0]
	normalized := clean(head)
	if tenureRE.MatchString(normalized) || variableRE.MatchString(normalized) && !allowanceRE.MatchString(normalized) &&
		(displayMonths.MatchString(head) || strings.Contains(head, "%") || strings.Contains(strings.ToLower(head), "epf")) {
		return "", "", false
	}
	for _, group := range groupedRE.FindAllString(text, -1) {
		if !westernGroupRE.MatchString(group) && !indianGroupRE.MatchString(group) {
			return "", "", false
		}
	}
	match := displayMoney.FindStringSubmatch(groupedNumbers(text))
	typed := displayMoney.FindStringSubmatch(text)
	if match == nil || typed == nil || typed[1] != match[1] || typed[3] != match[3] ||
		strings.ReplaceAll(typed[2], ",", "") != match[2] || strings.TrimSpace(groupedNumbers(typed[4])) != strings.TrimSpace(match[4]) {
		return "", "", false
	}
	tail := strings.TrimSpace(match[4])
	if strings.HasPrefix(tail, "%") || displayMonths.MatchString(text) || strings.Contains(tail, "(unit not specified)") || strings.HasPrefix(tail, "-") || strings.HasPrefix(tail, "–") {
		return "", "", false
	}
	n, ok := decimal(match[2])
	if !ok {
		return "", "", false
	}
	n = mul(n, magnitude(strings.ToLower(match[3])))
	if n.Cmp(maxMoney) > 0 || match[1] == "" && match[3] == "" && n.Cmp(hundred) < 0 {
		return "", "", false
	}
	code := Currency(text)
	if code == "" {
		code = currency
	}
	if code == "" {
		return "", "", false
	}
	if code == "MYR" {
		code = "RM"
	}
	// The rest as typed, with the space before it that displayMoney reads
	// with the amount ("RM 8,000 per month", "RM 8,000/month").
	rest = typed[4]
	if strings.HasPrefix(strings.TrimSpace(rest), ",") {
		rest = strings.TrimSpace(rest)
	} else if at := len(text) - len(rest); at > 0 && strings.TrimSpace(text[at-1:at]) == "" {
		rest = " " + rest
	}
	return code + " " + groupDisplayAmount(n), rest, true
}

func displayComponent(raw, currency string, base bool) string {
	text := CleanWording(raw)
	normalized := clean(text)
	// "1 month bonus": that many months of pay as a performance bonus (1.129.0),
	// "average 3 months of performance bonus" when an average (1.228.2).
	if !base && !guaranteedRE.MatchString(normalized) {
		if shown, ok := performanceBonus(text); ok {
			return shown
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
	if strings.HasPrefix(tail, ",") { // a remark after the amount: "RM 8,000, 2 months notice"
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
