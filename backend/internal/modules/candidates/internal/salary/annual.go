package salary

// Pay for a year or a quarter counts for its month's part. A word for one may
// also tell of something else than the pay: "RM 8,000 (reviewed annually)" and
// "RM 8,000 with annual medical" were read as RM 8,000 a year, RM 667 a month
// (1.308.2).

import (
	"math/big"
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

const perHalfYear = `\b(?:per|every|each)\s+half[- ]?(?:a\s+)?year\b`

var (
	// aYearRE is "a year" after a figure with its currency or words for pay
	// between: "120,000 swiss francs a year", "120k total package a yr",
	// "6,000 travel allowance once a year".
	aYearRE = regexp.MustCompile(`(?i)\d\s*(?:k|m|mil|million|lakhs?|lacs?|l|crores?|cr)?(?:\s*(?:gross|nett?|total|basic|base|fixed|salary|package|ctc|once|(?:` + allowanceWords + `)s?|` +
		currencies.Any() + `))*\s+(?:a|in\s+a|every|each)\s+(?:year|yr)\b`)
	quarterRE  = regexp.MustCompile(`(?i)\b(?:a|per|every|each)\s+quarter\b|\bquarterly\b|/\s*(?:qtr|quarter)\b`)
	halfYearRE = regexp.MustCompile(`(?i)\b(?:half|semi|bi)[- ]?(?:annual|yearly)|` + perHalfYear)
	// otherYearRE goes on to say the year is not how it is paid: "8,000
	// ringgit a year ago", "a year contract", "every year increment".
	otherYearRE = regexp.MustCompile(`(?i)^\s+(?:ago|back|contracts?|increments?|increases?|raise|review|extension|renewal|renewable)\b`)

	// perRE is a word for a year or a quarter that is the pay's unless what it
	// stands after says otherwise; oftenRE one that as often tells of something else.
	perRE   = regexp.MustCompile(`(?i)\b(?:a|per|every|each)\s+(?:annum|annual|year|yr|quarter)\b|/\s*(?:yr|year|annum|annual|pa|qtr|quarter)\b|\bp\.?a\b|` + perHalfYear)
	oftenRE = regexp.MustCompile(`(?i)\b(?:(?:half|semi|bi)[- ]?)?annual\w*|\b(?:(?:half|semi|bi)[- ]?)?yearly\b|\bquarterly\b`)

	untilRE   = regexp.MustCompile(`^[^\d()&]*`)
	byMonthRE = regexp.MustCompile(`(?i)\b(?:per|a|each|every)\s+months?\b|\bmonthly\b|/\s*(?:months?|mth|mo)\b|\bp\.?m\b`)
	// happensRE are words for what happens beside the pay, linkRE those that bring in something else.
	happensRE = regexp.MustCompile(`^(?:increments?|increas\w*|rais(?:e|es|ed|ing)|review\w*|apprais\w*|adjust\w*|revis\w*|promot\w*|assess\w*|evaluat\w*|renew\w*|extension|leaves?|kpis?|targets?)$`)
	linkRE    = regexp.MustCompile(`&|\b(?:with|w|and|plus|(?:in|ex)cl(?:ud\w*)?|without|but|has|have|having|gets?|getting)\b`)
	// ofPayRE are words beside a salary's figure that bring in nothing else.
	ofPayRE = regexp.MustCompile(`^(?:gross|nett?|total|basic|base|fixed|guaranteed|salary|sal|pay|paying|paid|payable|wages?|package|pkg|ctc|cash|income|earn\w*|compensation|comp|remuneration|rate|` +
		`drawn|drawing|current\w*|last|now|overall|all|in|inclusive|only|about|around|approx\w*|equivalent|figure|amount|sum|min|max|minimum|maximum|once|given|done|on|an?|the|is|was|of|as|at|for|to|` +
		`basis|terms|expect\w*|ask\w*|offer\w*|before|after|pre|post|tax\w*|per)$`)
)

// askTime is asked of a salary whose words leave open what its figure is for.
const askTime = `Say right after the figure whether it is for a month or a year, such as "per month".`

// aMonth is n, written for a year, half a year or a quarter, as a month's.
func aMonth(n *big.Rat, text string) *big.Rat {
	switch {
	case halfYearly(text):
		return quo(n, big.NewRat(6, 1))
	case yearly(text):
		return quo(n, twelve)
	case quarterly(text):
		return quo(n, big.NewRat(3, 1))
	}
	return n
}

// otherPeriod says pay is written for another time than a month.
func otherPeriod(text string) bool {
	return yearly(text) || nonMonthlyRE.MatchString(text) || quarterly(text) || halfYearly(text)
}

// halfYearly says pay is written for half a year.
func halfYearly(text string) bool {
	text, _ = payTimes(text)
	return halfYearRE.MatchString(text)
}

// quarterly says pay is written for a quarter.
func quarterly(text string) bool {
	text, _ = payTimes(text)
	return quarterRE.MatchString(text)
}

// yearly says pay is written for a year.
func yearly(text string) bool {
	text, _ = payTimes(text)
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

// unclearTime: a year or a quarter stands beside the pay, and may be that of
// something else: "RM 8,000 annual dues".
func unclearTime(text string) bool {
	_, unclear := payTimes(text)
	return unclear
}

// whose is what a word for a year or a quarter tells of.
type whose int

const (
	thePays   whose = iota // "RM 96,000 annual salary"
	anothers               // "RM 8,000 with annual medical"
	eitherOne              // "RM 8,000 annual dues"
)

// payTimes is text without the years and quarters of something else, and
// whether the pay's own is unclear: one that is left may be another's.
func payTimes(text string) (own string, unclear bool) {
	sure, rest := false, []byte(text)
	look := func(re *regexp.Regexp, whoseIs func(before, word, after string) whose) {
		for _, at := range re.FindAllStringIndex(text, -1) {
			switch whoseIs(text[:at[0]], strings.ToLower(text[at[0]:at[1]]), strings.ToLower(text[at[1]:])) {
			case anothers:
				copy(rest[at[0]:at[1]], strings.Repeat(" ", at[1]-at[0]))
			case thePays:
				sure = true
			case eitherOne:
				unclear = true
			}
		}
	}
	look(perRE, func(before, _, _ string) whose {
		if happens(wordsIn(since(before))) {
			return anothers // "increment per annum"
		}
		return thePays
	})
	look(oftenRE, whoseTime)
	return string(rest), unclear && !sure
}

// whoseTime is what a word such as "annual" tells of, by the words before it,
// since the last figure, and after it, up to what else is brought in.
func whoseTime(before, word, after string) whose {
	after = untilRE.FindString(after)
	if link := linkRE.FindStringIndex(after); link != nil {
		after = after[:link[0]]
	}
	said, names := wordsIn(since(before)), wordsIn(after)
	direct := len(said) == 0 && numberRE.MatchString(before)
	if byMonthRE.MatchString(since(before)) {
		return anothers
	}
	if i := slices.IndexFunc(names, notOfPay); i >= 0 && happensRE.MatchString(names[i]) {
		if direct && strings.HasSuffix(names[i], "ed") {
			return eitherOne // "RM 8,000 annually reviewed"
		}
		return anothers // "annual salary review"
	} else if happens(said) {
		return anothers // "reviewed once yearly"
	} else if !numberRE.MatchString(before) {
		return thePays // "annual contract RM 96,000"
	} else if len(names) > 0 && !strings.HasSuffix(word, "annually") {
		switch {
		case i != 0:
			return thePays // "annual salary"
		case linkRE.MatchString(since(before)) && names[0] != "contract":
			return anothers // "with annual medical"
		}
		return eitherOne
	}
	if slices.ContainsFunc(said, notOfPay) {
		return eitherOne
	}
	return thePays // "RM 96,000 gross annually"
}

// since is what stands in text after its last figure.
func since(text string) string {
	if all := numberRE.FindAllStringIndex(text, -1); len(all) > 0 {
		text = text[all[len(all)-1][1]:]
	}
	return strings.ToLower(text)
}

func notOfPay(word string) bool { return !ofPayRE.MatchString(word) }

// happens: the last of words that is not of the pay says something happens.
func happens(words []string) bool {
	for _, w := range slices.Backward(words) {
		if notOfPay(w) {
			return happensRE.MatchString(w)
		}
	}
	return false
}

var (
	payWords = `(?:basic|base|gross|nett?|salary|pay|fixed|(?:` + allowanceWords + `)s?)`
	// amountSays is an amount, or a range, with the words for its pay.
	amountSays = regexp.MustCompile(`(?i)^(?:RM|[A-Z]{3}) [0-9][0-9,.]*k?\b(?:\s*[-–]\s*[0-9][0-9,.]*k?\b)?(?:\s+` + payWords + `\b)*`)
	// inShort is "a month" said in short after an amount ("RM 8,000 pm", "RM
	// 8,000 basic a month"); notHowPaid goes on to say it is something else.
	inShort    = regexp.MustCompile(`(?i)^(\s*(?:` + payWords + `\s+)*)(?:a\s+month\b|p\.?m\b\.?)`)
	notHowPaid = regexp.MustCompile(`(?i)^\s*(?:bonus|ago|or|of|before|after|later|extra)\b`)
)

// inFull is what follows an amount with its month said in full.
func inFull(tail string) string {
	at := inShort.FindStringSubmatchIndex(tail)
	if at == nil || notHowPaid.MatchString(tail[at[1]:]) {
		return tail
	}
	return tail[:at[3]] + "per month" + tail[at[1]:]
}

// perMonth says "per month" of an amount, once: after its part, or before what
// else that says of another time ("RM 8,000 basic per month, reviewed annually").
func perMonth(part string) string {
	said := amountSays.FindString(part)
	rest := part[len(said):]
	switch full := inFull(rest); {
	case said != "" && full != rest:
		return said + full // "RM 8,000-9,000 pm"
	case said != "" && tellsOtherTime(part):
		return said + " per month" + rest
	}
	return part + " per month"
}

// tellsOtherTime: text has a word for a year or a quarter.
func tellsOtherTime(text string) bool { return oftenRE.MatchString(text) || perRE.MatchString(text) }
