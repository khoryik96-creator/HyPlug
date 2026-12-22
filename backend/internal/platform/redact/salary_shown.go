package redact

// Whether a CV says what the person earns or asks for: a warning before it
// goes to a client. An HR or payroll CV is full of the word salary beside
// figures that are nobody's pay ("salary processing for 1,500 employees"),
// so what stands between the word and the figure, and after it, is checked
// word by word.

import (
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
)

var (
	// payCodes are the codes a figure or a heading ("Salary (RM)") has.
	payCodes = "rm rp rmb " + strings.ToLower(strings.Join(currencies.Codes(), " "))
	// payWord is a word for the person's own pay; its first group is set when
	// it says so by itself ("expected salary", not only "salary").
	payWord = regexp.MustCompile(`(?i)\b(?:((?:expected|expecting|current|present|previous|last[- ]drawn|last|latest|basic|base|asking|desired|minimum)\s+(?:monthly\s+|basic\s+|gross\s+|net\s+)?` +
		`(?:salary|pay|package|remuneration|compensation|ctc))|salary|gaji)\b`)
	// shownAmount is the figure: with a currency, a comma for its thousands or
	// a k, or three to six figures and no more.
	shownAmount = regexp.MustCompile(`(?i)^(?:((?:` + currencies.Before() + `|bhd)\s*\d[\d,.]*(?:\s?k\b)?)|(\d[\d.]*\s?k\b|\d{1,3}(?:,\d{3})+)|([1-9]\d{2,5}))(?:\.\d+)?`)
	wordRe      = regexp.MustCompile(`^[\p{L}]+`)
	largeRe     = regexp.MustCompile(`(?i)^\s*(?:million|mil|mio|billion|bil|bn|m)\b`)
)

// Words that may stand between a word for pay and its figure, in English and
// Malay; ownPay only after one that says whose pay it is ("expected salary of
// RM 5,000": but "processed salary of RM 5,000").
var (
	payFiller = strings.Fields(payCodes + " ringgit per a month monthly mth pm year annual annually yearly basic gross net nett current expected expectation " +
		"expectations last drawn desired asking range amount package now sekarang semasa terkini terakhir diharapkan dijangka jangkaan dimohon dipohon diminta pokok bulanan sebulan " +
		"kasar bersih minimum min negotiable neg boleh runding and dan k")
	ownPay = strings.Fields("of is was at around about approximately approx from between above least in")
	// payAfter may follow a figure without a currency; any other word says
	// what it counts ("3,000 staff").
	payAfter = strings.Fields(payCodes + " ringgit per a month monthly mth pm p year annual annually yearly basic gross net nett plus to and or up above negotiable neg " +
		"current expected last drawn notice sebulan bulanan sekarang hingga ke dan atau kasar bersih boleh runding")
)

// ShowsSalary reports whether text (a CV) says what the person earns or
// asks for: a figure beside a word for pay, on its line or the next (a
// table's cell), with only words such as "monthly" or "negotiable" between.
// Duties ("salary administration for 3,000 staff", "reduced salary cost by
// RM 20,000") are not it, nor a phone number on the next line.
func ShowsSalary(text string) bool {
	for _, m := range payWord.FindAllStringSubmatchIndex(text, -1) {
		if payFollows(text[m[1]:], m[2] >= 0) {
			return true
		}
	}
	return false
}

// payFollows reads on from a word for pay to its figure; own: the word said
// whose pay it is.
func payFollows(rest string, own bool) bool {
	nextLine, colon, words := false, false, 0
	for i := 0; i < len(rest); {
		if a := shownAmount.FindStringSubmatch(rest[i:]); a != nil {
			after := rest[i+len(a[0]):]
			switch {
			case largeRe.MatchString(after): // RM 1.2 million is a company's payroll
				return false
			case a[1] != "":
				return true
			}
			return paidAfter(after) && (a[3] == "" || bareFigure(a[3], nextLine, colon, words))
		}
		switch c := rest[i]; {
		case c == '\n':
			if nextLine {
				return false
			}
			nextLine = true
			i++
		case c >= '0' && c <= '9' || c == ';' || c == '%':
			return false
		case strings.IndexByte(" \t\r:|()[]-/.,~=+>*\"'&", c) >= 0:
			if c == '.' && i+1 < len(rest) && rest[i+1] == ' ' && !nextLine && words == 0 { // "Salary benchmarking." ends; "Salary. RM" too
				return false
			}
			colon = colon || c == ':' || c == '|' || c == '='
			i++
		default:
			w := wordRe.FindString(rest[i:])
			if w == "" { // a dash, a bullet, a space of another kind
				i++
				for i < len(rest) && rest[i]&0xC0 == 0x80 { // the rest of its bytes
					i++
				}
				continue
			}
			if lower := strings.ToLower(w); !slices.Contains(payFiller, lower) && (!own || !slices.Contains(ownPay, lower)) {
				return false
			}
			words++
			i += len(w)
		}
	}
	return false
}

// paidAfter says whether what follows a figure without a currency leaves it
// one of pay: nothing, or a word such as "monthly"; not more of its digits.
func paidAfter(after string) bool {
	if after != "" && after[0] >= '0' && after[0] <= '9' {
		return false
	}
	after = strings.TrimLeft(after, " \t(/-+.,")
	const beside = "1 " // an amount, for the words that are money only beside one
	if found := currencies.In(beside + after); len(found) > 0 && found[0].From == len(beside) {
		return true // "9,000 swiss francs"
	}
	w := wordRe.FindString(after)
	return w == "" || slices.Contains(payAfter, strings.ToLower(w))
}

// bareFigure says whether plain figures are pay: not on the next line after
// other words ("Negotiable", then a postcode), and those of a year only right
// after "Expected salary:" ("2000", but "salary, 2019 - 2021").
func bareFigure(figure string, nextLine, colon bool, words int) bool {
	if nextLine && words > 0 {
		return false
	}
	return !year.MatchString(figure) || (colon && !nextLine && words == 0)
}
