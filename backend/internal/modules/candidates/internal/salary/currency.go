package salary

import (
	"math"
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

// Currency considers only the salary wording, never nationality or location,
// and the currency chosen for it when the wording's fits several countries.
func Currency(raw string, chosen ...string) string {
	code, _ := currencyHint(raw, false, chosen...)
	return code
}

// currencyHint is the currency written nearest the first figure. A word
// several countries use ("¥", "riyals") is the country's that is written with
// the same figure ("¥30,000 RMB"), else the chosen one it fits (the first
// chosen first), else the one people here mean. ask is a word that could be
// any ("kroner") when none of these says which.
func currencyHint(raw string, allowWithoutAmount bool, chosen ...string) (code, ask string) {
	t := strings.ReplaceAll(raw, ",", "")
	first := digitRE.FindStringIndex(t)
	if first == nil {
		if !allowWithoutAmount {
			return "", ""
		}
		first = []int{0}
	}
	found := written(t)
	nearest := nearestTo(t, first[0], found, func(f currencies.Found) bool { return f.Code != "" && !f.Unit })
	if lakhs := nearestTo(t, first[0], found, func(f currencies.Found) bool { return f.Unit }); lakhs != nil && (nearest == nil || !withFigure(t, first[0], *nearest)) {
		nearest = lakhs // "12 lakhs" says rupees only when no currency is written with it ("2 lakh PKR")
	}
	if nearest == nil {
		if strings.Contains(raw, "$") {
			return "USD", ""
		}
		if nearest = nearestTo(t, first[0], found, func(currencies.Found) bool { return true }); nearest == nil {
			return "", ""
		}
		ask = strings.ToLower(t[nearest.From:nearest.To])
	}
	if nearest.May == nil {
		return nearest.Code, ""
	}
	if own := nearestTo(t, first[0], found, func(f currencies.Found) bool {
		return f.May == nil && nearest.Fits(f.Code) && withFigure(t, first[0], f)
	}); own != nil {
		return own.Code, ""
	}
	for _, c := range chosen {
		if nearest.Fits(c) {
			return c, ""
		}
	}
	return nearest.Code, ask
}

// written is every currency in t, but a code glued to what is no amount
// (PHP7.4 is software).
func written(t string) []currencies.Found {
	return slices.DeleteFunc(currencies.In(t), func(f currencies.Found) bool {
		tail := t[f.To:]
		return f.ByCode && tail != "" && tail[0] >= '0' && tail[0] <= '9' && !gluedAmountRE.MatchString(tail)
	})
}

// nearestTo is the currency wanted that is written nearest the figure at first.
func nearestTo(t string, first int, found []currencies.Found, wanted func(currencies.Found) bool) *currencies.Found {
	best, at := math.MaxInt, -1
	for i, f := range found {
		if !wanted(f) {
			continue
		}
		distance := f.From - first
		if distance < 0 {
			distance = max(first-f.To, 0)
		}
		if distance < best || distance == best && f.Code < found[at].Code {
			best, at = distance, i
		}
	}
	if at < 0 {
		return nil
	}
	return &found[at]
}

// withFigure says f is written with the figure at first: before it, or after
// it in the same component, and not before another figure of its own.
func withFigure(t string, first int, f currencies.Found) bool {
	return f.From < first || !strings.ContainsAny(t[first:f.From], "+;\n") && !ownFigureRE.MatchString(t[f.To:])
}

// partsCurrency is the currency of the parts after the basic salary that name
// none of their own: the basic salary's, as they are added up.
func partsCurrency(base, chosen string) string {
	if code := Currency(base, chosen); code != "" {
		return code
	}
	return chosen
}

// unclearCurrency asks which currency is meant by a word several countries use
// ("kroner", "dollars"), rather than leave the figure in ringgit unsaid.
func unclearCurrency(out *Result, word string) {
	if word != "" {
		review(out, `"`+word+`" can be more than one currency: choose it beside the figure.`)
	}
}

var (
	digitRE       = regexp.MustCompile(`\d`)
	ownFigureRE   = regexp.MustCompile(`^\s*\d`)
	gluedAmountRE = regexp.MustCompile(`(?i)^(\d{3,}(?:\.\d+)?|\d+(?:\.\d+)?[KML])\b|^\d+(?:\.\d+)?%`)
)

// glued: a currency right before its figure ("Rp25.000.000"), parted so that the figure's groups are read.
var glued = regexp.MustCompile(`(?i)^(\s*(?:` + currencies.Before() + `))(\d)`)

// moreFigure: what follows an amount is the rest of a figure grouped in a way not read.
var moreFigure = regexp.MustCompile(`^[.'’]\d`)

// plainFigures is text with its currencies and figures written so that both are
// read: "CHF 9'500", as the Swiss group thousands, and "Rp 500.000", where a dot
// does (rupiah and dong have no cents).
func plainFigures(text string) string {
	text = apostropheRE.ReplaceAllStringFunc(currencies.Spelled(text), func(s string) string { return strings.NewReplacer("'", "", "’", "").Replace(s) })
	text = dottedRE.ReplaceAllString(text, "$1 $2")
	return dotGroupRE.ReplaceAllStringFunc(text, func(s string) string {
		at := digitRE.FindStringIndex(s)[0]
		return s[:at] + strings.ReplaceAll(strings.ReplaceAll(s[at:], ".", ""), ",", ".") // "25.000.000,00"
	})
}

var (
	apostropheRE = regexp.MustCompile(`\d{1,3}(?:['’]\d{3})+\b`)
	dottedRE     = regexp.MustCompile(`(?i)\b(Rs|Rp)\.\s?(\d)`) // "Rs.50,000" is no ".50"
	dotGroupRE   = regexp.MustCompile(`(?i)(?:\b(?:Rp|IDR|VND)|₫)\s?\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?\b`)
)

// figureOf is text as its first figure is read from it.
func figureOf(text string) string {
	return glued.ReplaceAllString(plainFigures(text), "$1 $2")
}

// withoutCurrency is what follows an amount without the currency's own name,
// which is written before the amount: "8,000 francs per month" shows as
// "CHF 8,000 per month", "¥30,000 RMB" as "CNY 30,000", "2 lakh PKR" as
// "PKR 2 lakh".
//
// before is the currency written before the amount: the same one said again
// stays as typed ("PHP 50,000 pesos").
func withoutCurrency(before, rest, code string) string {
	if before != "" && Currency(before+"1") == code {
		return rest
	}
	const beside = "1 " // an amount, for the words read only right beside one
	at := len(rest) - len(strings.TrimLeft(rest, " "))
	text := beside + rest[at:]
	from, unit, dropped := len(beside), "", false
	for _, f := range currencies.In(text) {
		gap := strings.TrimSpace(text[from:f.From])
		inBrackets := gap == "(" && strings.HasPrefix(text[f.To:], ")")
		if gap != "" && !inBrackets || !f.Unit && !f.Fits(code) {
			break
		}
		if f.Unit {
			unit, from = text[from:f.To]+" ", f.To
			continue
		}
		dropped, from = true, f.To
		if inBrackets {
			from++
		}
	}
	if !dropped {
		return rest
	}
	return strings.TrimRight(rest[:at]+unit+strings.TrimLeft(text[from:], " "), " ")
}
