// Package salary ports Kano's deterministic salary rules to Go.
// It never calls a model or writes candidate data. Uncertain inputs need review.
package salary

import (
	"math/big"
	"regexp"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

// Rules are the company's fixed-cash calculation choices.
type Rules struct {
	Allowances        bool `json:"allowances"`
	Bonus             bool `json:"bonus"`
	BonusOnAllowances bool `json:"bonusOnAllowances"`
	Cents             bool `json:"cents"`
}

// DefaultRules matches Kano: guaranteed bonus on basic pay, then allowances.
func DefaultRules() Rules { return Rules{Allowances: true, Bonus: true} }

// Result contains reviewed figures and their interpretation, never raw AI output.
type Result struct {
	Base, Allowances, Bonus, Monthly             Money
	ExpectedMin, ExpectedMax                     *Money
	AnnualMonths                                 float64 // for display; months is exact
	months                                       *big.Rat
	Excluded, Warnings                           []string
	HasCurrent, ReviewRequired, relativeExpected bool
	bonusCurrency                                string
	CurrentCurrency, ExpectedCurrency            string
	// CurrentPeriod and ExpectedPeriod: what the figures are per, "month"
	// unless the pay was said as a daily or hourly rate (kept as that rate,
	// with no monthly equivalent: 1.129.0).
	CurrentPeriod, ExpectedPeriod string
}

// dailyRE and hourlyRE: a rate HyPlug keeps as it is (PayPeriod day, hour).
var (
	dailyRE  = regexp.MustCompile(`(?i)daily|per\s+day|p\.d\.|/\s*(?:d|day)\b|\ba\s+day\b`)
	hourlyRE = regexp.MustCompile(`(?i)hourly|per\s+hour|p\.h\.|/\s*(?:h|hr|hour)\b|\ban\s+hour\b`)
)

// ratePeriod is "day" or "hour" for a daily or hourly rate, else "".
func ratePeriod(part string) string {
	switch {
	case dailyRE.MatchString(part):
		return "day"
	case hourlyRE.MatchString(part):
		return "hour"
	}
	return ""
}

var (
	numberRE       = regexp.MustCompile(`(?i)(\d+(?:\.\d+)?)\s*(crores?|cr|lakhs?|lacs?|lpa|million|mil|k|l|m)?\b`)
	groupedRE      = regexp.MustCompile(`\d+(?:,\d+)+`)
	westernGroupRE = regexp.MustCompile(`^\d{1,3}(?:,\d{3})+$`)
	indianGroupRE  = regexp.MustCompile(`^\d{1,3}(?:,\d{2})*,\d{3}$`)
	decimalGroupRE = regexp.MustCompile(`\b\d{1,3}(?:\.\d{3})+,\d+\b`)
	multipleDotRE  = regexp.MustCompile(`\b\d{1,3}(?:\.\d{3}){2,}\b`)
	variableRE     = regexp.MustCompile(`(?i)rsu|esop|stock|option|incentive|commission|variable|performance|epf|socso|eis|claim|reimburse|discretionary|one[- ]?(?:off|time)\b|\bsign[- ]?on\b|up\s+to|not\s+(?:guaranteed|fixed)|non[- ](?:guaranteed|fixed)|\b(?:no|not|without)\s+(?:\d+(?:\.\d+)?(?:th|st|nd|rd)?\s*(?:months?\s*)?)?(?:aws|thr|(?:fixed\s+|guaranteed\s+|contractual\s+)?bonus)\b`)
	conditionalRE  = regexp.MustCompile(`(?i)shift|overtime|attendance|conditional`)
	allowanceRE    = regexp.MustCompile(`(?i)` + allowanceWords)
	tenureRE       = regexp.MustCompile(`(?i)\b(experience|tenure|service)\b`)
	// noticeRE is a notice period typed with the salary: no pay ("2 months notice").
	noticeRE = regexp.MustCompile(`\(?[ \t]*(?:\b(?:with|on)\s+)?(?:\b\d+(?:\.\d+)?\s*(?:months?|weeks?|days?)['’]?s?\s+notice(?:\s+period)?|\bnotice(?:\s+period)?\s*(?:of|is|:)?\s*\d+(?:\.\d+)?\s*(?:months?|weeks?|days?))\b\s*\)?`)
	// Months called fixed are a bonus: "guaranteed 14 months", "2 months fixed", "2 months bonus (guaranteed)".
	guaranteedRE  = regexp.MustCompile(`(?i)\b(aws|(?:fixed|guaranteed|contractual)\s+(?:(?:annual|yearly)\s+)?bonus|thr|festive|hari\s*raya|(?:fixed|guaranteed|contractual)\s+\d+(?:\.\d+)?\s*months?|(?:\d+(?:\.\d+)?\s*months?|bonus(?:es)?)(?:\s+(?:is|are))?[\s(]+(?:fixed|guaranteed|contractual))\b`)
	ordinalRE     = regexp.MustCompile(`(?i)\b(1[3-6](?:\.5)?)\s*(th|st|nd|rd)\s*(months?\s*)?(bonus|pay|salary|months?)\b`)
	monthBonusRE  = regexp.MustCompile(`(?i)\b(1[3-6](?:\.5)?)\s*months?\s*(bonus|guaranteed|salary|pay|package)\b`)
	bonusRE       = regexp.MustCompile(`(?i)bonus|^\s*\d+(?:\.\d+)?\s*months?\s*$`)
	bonusNumberRE = regexp.MustCompile(`\d+(?:\.\d+)?`)
	sameRE        = regexp.MustCompile(`(?i)\b(same|similar|maintain|match|follow|lateral|horizontal)\b|no\s+(increment|increase|change)|as\s+current|current\s+(salary|package)`)
	percentRE     = regexp.MustCompile(`(?i)(-?\d+(?:\.\d+)?)\s*(?:%|percent)?\s*(?:-|–|~|to)\s*(-?\d+(?:\.\d+)?)\s*(?:%|percent)|(-?\d+(?:\.\d+)?)\s*(?:%|percent)`)
	// A bonus as a range of months ("1-2 months", "1 - 2 months"; a k or other amount word is no month count), and
	// any word that calls a bonus guaranteed, in whatever order it is said ("bonus guaranteed").
	monthsRangeRE    = regexp.MustCompile(`(?i)(?:^|[^\d.])\d{1,2}(?:\.\d+)?\s*(?:-|–|~|to)\s*\d{1,2}(?:\.\d+)?\s*months?\b`)
	guaranteedWordRE = regexp.MustCompile(`(?i)\b(?:guaranteed|fixed|contractual|aws|thr)\b`)
	rangeRE          = regexp.MustCompile(`(?i)(\d+(?:\.\d+)?)\s*(k|million|mil|lakhs?|lacs?|lpa|l|crores?|cr|m)?\s*(?:-|–|~|to)\s*(\d+(?:\.\d+)?)\s*(k|million|mil|lakhs?|lacs?|lpa|l|crores?|cr|m)?\b`)
	annualRE         = regexp.MustCompile(`(?i)\bannual|per\s+(annum|annual|year|yr)\b|\d\s*(?:k|m|mil|million|lakhs?|lacs?|l|crores?|cr)?\s+(?:(?:gross|nett?|total|basic|base|fixed|salary|package|ctc)\s+)?(?:a|in\s+a|every|each)\s+year\b|yearly|\bpa\b|\bp\.a\b|\blpa\b|/\s*(?:yr|year|annum|annual|pa)\b`)
	nonMonthlyRE     = regexp.MustCompile(`(?i)hourly|per\s+hour|\ban\s+hour\b|p\.h\.|daily|per\s+day|\ba\s+day\b|p\.d\.|weekly|per\s+week|\ba\s+week\b|p\.w\.|fortnight|bi[- ]weekly|/\s*(?:h|hr|hour|d|day|w|wk|week)\b`)
)

func clean(raw string) string {
	raw = strings.NewReplacer("−", "-", "—", "–", "％", "%").Replace(raw)
	raw = bareDecimalRE.ReplaceAllString(raw, "${1}0.${2}")
	raw = monthsApart(percentWords(apart(raw)))
	raw = componentPlus(raw)
	raw = letterDigitRE.ReplaceAllString(raw, "$1 $2")
	raw = indianWordFirstRE.ReplaceAllString(raw, "$2 $1")
	raw = gluedCodeRE.ReplaceAllString(raw, "$1 $2")
	raw = bonuRE.ReplaceAllString(raw, "bonus")
	raw = mntRE.ReplaceAllString(raw, "${1}month")
	t := groupedNumbers(raw)
	//nolint:misspell // Deliberate recruiter input misspellings.
	return strings.NewReplacer("fixedbonus", "fixed bonus", "contractualbonus", "contractual bonus", "bouns", "bonus", "bnous", "bonus", "bonous", "bonus", "bonsu", "bonus", "contracutal", "contractual", "contracual", "contractual", "contractul", "contractual", "guarenteed", "guaranteed", "guarnateed", "guaranteed", "garanteed", "guaranteed", "fixd", "fixed", "mths", "months", "mth", "month", "mnths", "months", "mnth", "month", "monhts", "months", "annual wage supplement", "aws").Replace(strings.ToLower(t))
}

func magnitude(s string) *big.Rat {
	switch s {
	case "k":
		return big.NewRat(1000, 1)
	case "m", "mil", "million":
		return big.NewRat(1000000, 1)
	case "l", "lpa", "lakh", "lakhs", "lac", "lacs":
		return big.NewRat(100000, 1)
	case "cr", "crore", "crores":
		return big.NewRat(10000000, 1)
	default:
		return big.NewRat(1, 1)
	}
}

// amount is the first number in s, times its k/m/lakh word, read exactly.
func amount(s string) (*big.Rat, bool) {
	m := numberRE.FindStringSubmatch(s)
	if m == nil || halfRead(s) {
		return nil, false
	}
	n, ok := decimal(m[1])
	if !ok {
		return nil, false
	}
	n = mul(n, magnitude(m[2]))
	return n, n.Sign() >= 0 && n.Cmp(big.NewRat(999999999999, 1)) <= 0
}

// Calculate computes fixed monthly cash from a complete description. Unlike Kano's
// regex fallback it does not truncate the current line to 80 characters.
// currency is what the current salary is in when its wording does not say, then
// what the expected one is: each also settles a word several countries use.
func Calculate(current, expected string, rules Rules, currency ...string) (out Result) {
	out = Result{AnnualMonths: 12, months: big.NewRat(12, 1), Excluded: []string{}, Warnings: []string{}, CurrentPeriod: "month", ExpectedPeriod: "month"}
	notice := false
	defer func() {
		if notice {
			out.Excluded = append(out.Excluded, "notice period")
		}
		finish(&out)
	}()
	fallback := ""
	chosenExpected := make([]string, 0, len(currency))
	for i, c := range currency {
		c = strings.ToUpper(strings.TrimSpace(c))
		if i == 0 {
			fallback = c
		}
		chosenExpected = append([]string{c}, chosenExpected...) // the expected salary's own first
	}
	current, expected = plainFigures(current), plainFigures(expected)
	rawCurrency := Currency(current, fallback)
	baseFound := false
	text := clean(current)
	if notice = noticeRE.MatchString(text); notice {
		text = joined(noticeRE.ReplaceAllString(text, " ")) // what stood on both sides of it
	}
	plus, basePart, others := plusChains(text), "", []*big.Rat{}
	parts, totals := totalsApart(strings.FieldsFunc(text, partEnd))
	parts = preferBase(preferGross(parts))
	for _, typed := range parts {
		part := strings.TrimSpace(typed)
		if part == "" {
			continue
		}
		if negativeMoney(part) {
			review(&out, "A negative salary component needs review.")
			continue
		}
		if variableRE.MatchString(part) || tenureRE.MatchString(part) || strings.Contains(part, "%") {
			if strings.Contains(part, "%") && guaranteedRE.MatchString(part) && !variableRE.MatchString(part) {
				review(&out, "Enter the guaranteed bonus as extra months or total annual months; its percentage basis needs review.")
			}
			out.Excluded = append(out.Excluded, part)
			continue
		}
		if conditionalRE.MatchString(part) && (!strings.Contains(part, "fixed") && !strings.Contains(part, "guaranteed") || notFixedRE.MatchString(part)) {
			out.Excluded = append(out.Excluded, part)
			inform(&out, "Conditional allowances excluded unless confirmed fixed.")
			continue
		}
		if rangeRE.MatchString(part) && !halfRead(part) {
			// The basic salary said as a range: its higher figure (the owner's rule).
			// A bonus or allowance range still needs one figure.
			// A bonus said as a range ("1-2 months bonuses") is performance-based: left out, as a variable one is (1.200.1).
			// Only the range of months on its own, with nothing calling it guaranteed or fixed in any order ("1-2 months
			// bonus guaranteed" asks for one figure); a salary said with it ("25k-30k incl. bonus", "29.5k with 1-2
			// months bonus") is asked too, never left out with it.
			if bonusRE.MatchString(part) && monthsRangeRE.MatchString(part) && len(numberRE.FindAllString(part, -1)) == 2 &&
				!guaranteedRE.MatchString(part) && !guaranteedWordRE.MatchString(part) && !allowanceRE.MatchString(part) {
				out.Excluded = append(out.Excluded, part)
				inform(&out, "A bonus given as a range of months is performance-based, so it is excluded.")
				continue
			}
			higher, said, ok := higherOfRange(part)
			if !ok || baseFound || allowanceRE.MatchString(part) || bonusRE.MatchString(part) || guaranteedRE.MatchString(part) {
				review(&out, "Choose one fixed salary or guaranteed bonus figure, not a range.")
				continue
			}
			part = higher
			inform(&out, "Current salary given as a range ("+said+"): the higher figure is used.")
		}
		months, isBonus, known := bonusMonths(part)
		if isBonus {
			if !rules.Bonus {
				out.Excluded = append(out.Excluded, part)
				continue
			}
			if len(bonusNumberRE.FindAllString(part, -1)) > 1 {
				review(&out, "Enter one guaranteed bonus figure without additional alternatives.")
				continue
			}
			if known {
				if c := Currency(part, fallback); c != "" {
					if out.bonusCurrency != "" && out.bonusCurrency != c {
						review(&out, "Guaranteed bonuses use different currencies.")
					}
					out.bonusCurrency = c
				}
				if out.months.Cmp(twelve) != 0 && out.months.Cmp(months) != 0 {
					review(&out, "Conflicting guaranteed bonus totals.")
				}
				out.setMonths(months)
			} else {
				review(&out, "Enter the guaranteed bonus as extra months or total annual months.")
			}
			continue
		}
		if bonusRE.MatchString(part) {
			if rules.Bonus && strings.Contains(part, "bonus") {
				inform(&out, "Bonuses without guaranteed terms are excluded.")
			}
			out.Excluded = append(out.Excluded, part)
			continue
		}
		if len(numberRE.FindAllString(part, -1)) > 1 {
			review(&out, "Enter one fixed amount or separate package components with +.")
			continue
		}
		n, ok := amount(part)
		if !ok {
			review(&out, "A salary component could not be read.")
			continue
		}
		if !baseFound {
			if allowanceRE.MatchString(part) {
				review(&out, "Enter the basic salary separately from fixed allowances.")
				continue
			}
			if nonMonthlyRE.MatchString(part) {
				period := ratePeriod(part)
				if period == "" { // weekly, fortnightly: no such pay period to keep it in
					review(&out, "Working hours or days are needed to convert this rate to monthly pay.")
					return out
				}
				// A daily or hourly rate is kept as that rate: nothing added to it (1.129.0).
				out.CurrentPeriod = period
				inform(&out, map[string]string{"day": "A daily", "hour": "An hourly"}[period]+" rate: kept per "+period+", with no monthly equivalent.")
			}
			if unclearTime(part) {
				review(&out, askTime)
			}
			n = aMonth(n, part)
			out.Base, baseFound, out.HasCurrent = moneyOf(n), true, true
			basePart = strings.TrimSpace(typed)
			var ask string
			out.CurrentCurrency, ask = currencyHint(part, false, fallback)
			unclearCurrency(&out, ask)
			if rawCurrency == "" || out.CurrentCurrency == "" {
				out.CurrentCurrency = fallback
			}
		} else if rules.Allowances {
			c, ask := currencyHint(part, false, out.CurrentCurrency)
			unclearCurrency(&out, ask)
			if c != "" && (out.CurrentCurrency == "" || c != out.CurrentCurrency) {
				review(&out, "Allowance currency differs from the basic salary; enter a converted fixed amount.")
				continue
			}
			if nonMonthlyRE.MatchString(part) {
				review(&out, "Allowance rate needs working-time information before monthly conversion.")
				continue
			}
			n = aMonth(n, part)
			if anotherSalary(part, n, out.Base.rat(), plus.join(basePart, part)) {
				others = append(others, n)
				continue
			}
			// An unfamiliar misspelled bonus, or a raise, must not silently become an allowance.
			remaining := numberRE.ReplaceAllString(part, "")
			knownAllowance := knownAllowanceRE.MatchString(part)
			if letterRE.MatchString(remaining) && (!knownAllowance || isCount(n, part)) && Currency(part) == "" ||
				raiseRE.MatchString(part) && !allowanceRE.MatchString(part) {
				review(&out, "A salary component could not be read. Mark fixed allowances or variable bonuses explicitly.")
				continue
			}
			out.Allowances = moneyOf(add(out.Allowances.rat(), n))
		}
	}
	if !baseFound {
		if strings.TrimSpace(current) != "" {
			review(&out, "Enter a basic salary.")
		}
		calculateExpected(&out, expected, rules, chosenExpected...)
		return out
	}
	if out.CurrentPeriod != "month" {
		// Allowances or a bonus beside a rate cannot be added to it: asked instead.
		if out.Allowances.rat().Sign() != 0 || out.months.Cmp(twelve) != 0 {
			review(&out, "Enter a daily or hourly rate on its own; give allowances and bonuses in the salary notes.")
		}
		out.Monthly = moneyOf(rounded(out.Base.rat(), true)) // a rate keeps its cents: rules.Cents rounds a monthly total
		calculateExpected(&out, expected, rules, chosenExpected...)
		return out
	}
	// IDR gross already includes THR in Kano's input convention.
	if strings.Contains(clean(current), "gross") && out.CurrentCurrency == "IDR" {
		out.setMonths(twelve)
	}
	bonus := new(big.Rat)
	if rules.Bonus {
		basis := out.Base.rat()
		if rules.BonusOnAllowances {
			basis = add(basis, out.Allowances.rat())
		}
		bonus = quo(mul(basis, new(big.Rat).Sub(out.months, twelve)), twelve)
	}
	out.Monthly = moneyOf(rounded(add(add(out.Base.rat(), out.Allowances.rat()), bonus), rules.Cents))
	out.Bonus = moneyOf(rounded(bonus, rules.Cents))
	checkBeside(&out, totals, others, rules)
	calculateExpected(&out, expected, rules, chosenExpected...)
	return out
}

// higherOfRange is part with its one range ("9500-10000", "9.5-10k", "9.5k to
// 10k") replaced by the higher figure, and the range as said (9,500–10,000).
// A k (or million, lakh) said once counts for both ends.
func higherOfRange(part string) (string, string, bool) {
	all := rangeRE.FindAllStringSubmatchIndex(part, -1)
	if len(all) != 1 {
		return "", "", false
	}
	loc := all[0]
	at := func(i int) string {
		if loc[2*i] < 0 {
			return ""
		}
		return part[loc[2*i]:loc[2*i+1]]
	}
	lo, okLo := decimal(at(1))
	hi, okHi := decimal(at(3))
	if !okLo || !okHi {
		return "", "", false
	}
	loMag, hiMag := at(2), at(4)
	if loMag == "" {
		loMag = hiMag
	}
	if hiMag == "" {
		hiMag = loMag
	}
	if yearRE.MatchString(at(1)) && yearRE.MatchString(at(3)) && loMag == "" {
		return "", "", false // a span of years, not pay
	}
	lo, hi = mul(lo, magnitude(loMag)), mul(hi, magnitude(hiMag))
	if lo.Cmp(hi) > 0 {
		lo, hi = hi, lo
	}
	if hi.Cmp(mul(lo, big.NewRat(2, 1))) > 0 {
		return "", "", false // ends far apart ("9-10000"): which was meant is asked
	}
	said := grouped(lo) + "–" + grouped(hi)
	return part[:loc[0]] + plain(hi) + " " + part[loc[1]:], said, true // the range may end in the space after it
}

// grouped is a number with thousands commas ("10,000").
func grouped(n *big.Rat) string {
	whole, frac, _ := strings.Cut(plain(n), ".")
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "," + whole[i:]
	}
	if frac != "" {
		return whole + "." + frac
	}
	return whole
}

// bonusMonths: the months paid in a year (13.5 for "13.5th month bonus"),
// whether s is a guaranteed bonus, and whether its months are known.
func bonusMonths(s string) (*big.Rat, bool, bool) {
	for _, re := range []*regexp.Regexp{ordinalRE, monthBonusRE} {
		if m := re.FindStringSubmatch(s); m != nil {
			n, _ := decimal(m[1])
			return n, true, true
		}
	}
	if !guaranteedRE.MatchString(s) {
		return nil, false, false
	}
	if n, ok := amount(s); ok {
		if n.Cmp(twelve) >= 0 && n.Cmp(big.NewRat(18, 1)) <= 0 {
			return n, true, true
		}
		if n.Sign() >= 0 && n.Cmp(big.NewRat(6, 1)) <= 0 {
			return add(twelve, n), true, true
		}
		return nil, true, false
	}
	if strings.Contains(s, "aws") || strings.Contains(s, "thr") || strings.Contains(s, "festive") || strings.Contains(s, "hari raya") {
		return big.NewRat(13, 1), true, true
	}
	return nil, true, false
}

func (out *Result) setMonths(n *big.Rat) {
	out.months = new(big.Rat).Set(n)
	out.AnnualMonths, _ = n.Float64()
}

func groupedNumbers(raw string) string {
	raw = strings.NewReplacer("\u00a0", " ", "\u202f", " ").Replace(raw)
	raw = spaceGroupRE.ReplaceAllStringFunc(raw, func(s string) string { return strings.ReplaceAll(s, " ", "") })
	t := decimalGroupRE.ReplaceAllStringFunc(raw, func(s string) string { return strings.ReplaceAll(strings.ReplaceAll(s, ".", ""), ",", ".") })
	t = multipleDotRE.ReplaceAllStringFunc(t, func(s string) string { return strings.ReplaceAll(s, ".", "") })
	t = groupedRE.ReplaceAllStringFunc(t, func(token string) string {
		if westernGroupRE.MatchString(token) || indianGroupRE.MatchString(token) {
			return strings.ReplaceAll(token, ",", "")
		}
		return " [unreadable number] "
	})
	return t
}

// componentPlus is raw with a + between its parts, however they were joined.
func componentPlus(raw string) string {
	return joined(plusRE.ReplaceAllString(raw, "+"))
}

// Preserve glued currency-code boundaries while accepting common percentage wording.
func percentWords(raw string) string {
	//nolint:misspell // Common truncated percent word in recruiter input.
	return percentWordRE.ReplaceAllString(correctSpelling(raw), "$1%")
}

var (
	yearRE            = regexp.MustCompile(`^(?:19|20)\d\d$`)
	bareDecimalRE     = regexp.MustCompile(`(^|[^0-9])\.(\d)`)
	letterDigitRE     = regexp.MustCompile(`([A-Za-z])(\d)`)
	indianWordFirstRE = regexp.MustCompile(`(?i)\b(lpa|lakhs?|lacs?|crores?|cr)\s+(\d+(?:\.\d+)?)`)
	gluedCodeRE       = regexp.MustCompile(`(?i)(\d[kml]?)(RM|` + currencies.CodesRead() + `)\b`)
	mntRE             = regexp.MustCompile(`(?i)(^|[^a-z])mnts?\b`) // a month, not Mongolia's MNT (currencies.Spelled)
	bonuRE            = regexp.MustCompile(`(?i)\bbonu\b`)
	notFixedRE        = regexp.MustCompile(`not\s+fixed|non[- ]fixed|not\s+guaranteed`)
	knownAllowanceRE  = regexp.MustCompile(`(?i)fixed|guaranteed|` + allowanceWords)
	letterRE          = regexp.MustCompile(`[a-z]`)
	spaceGroupRE      = regexp.MustCompile(`\b\d{1,3}(?: \d{3})+(?:\.\d+)?\b`)
	plusRE            = regexp.MustCompile(`(?i)\bplus\b`)
	percentWordRE     = regexp.MustCompile(`(?i)(\d)\s*(?:percent(?:age)?|per\s+cent|pct|percen)\b`)
)
