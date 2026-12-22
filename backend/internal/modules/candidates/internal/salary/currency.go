package salary

import (
	"math"
	"regexp"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

// Currency considers only the salary wording, never nationality or location.
func Currency(raw string) string { return currencyHint(raw, false) }

// currencyHint is the currency written nearest the first figure.
func currencyHint(raw string, allowWithoutAmount bool) string {
	t := strings.ReplaceAll(raw, ",", "")
	first := digitRE.FindStringIndex(t)
	if first == nil {
		if !allowWithoutAmount {
			return ""
		}
		first = []int{0}
	}
	best, code := math.MaxInt, ""
	for _, found := range currencies.In(t) {
		// Glued ISO codes need an amount-shaped number (PHP7.4 is software).
		if tail := t[found.To:]; found.ByCode && tail != "" && tail[0] >= '0' && tail[0] <= '9' && !gluedAmountRE.MatchString(tail) {
			continue
		}
		distance := found.From - first[0]
		if distance < 0 {
			distance = max(first[0]-found.To, 0)
		}
		if distance < best || distance == best && found.Code < code {
			best, code = distance, found.Code
		}
	}
	if code == "" && strings.Contains(raw, "$") {
		return "USD"
	}
	return code
}

// unclearCurrency asks which currency is meant by a word several countries use
// ("kroner", "dollars"), rather than leave the figure in ringgit unsaid.
func unclearCurrency(out *Result, raw string) {
	if word := currencies.Unclear(raw); word != "" {
		review(out, `"`+strings.ToLower(word)+`" can be more than one currency: choose it beside the figure.`)
	}
}

// lira writes Turkey's code before an amount as its sign: "TRY" is not read
// as a currency elsewhere, being a word ("15k, will try 18k").
func lira(raw string) string { return liraRE.ReplaceAllString(raw, "₺ $1") }

var (
	liraRE        = regexp.MustCompile(`\bTRY\s?(\d{2,3},\d{3}|\d{5,})`)
	digitRE       = regexp.MustCompile(`\d`)
	gluedAmountRE = regexp.MustCompile(`(?i)^(\d{3,}(?:\.\d+)?|\d+(?:\.\d+)?[KML])\b|^\d+(?:\.\d+)?%`)
)
