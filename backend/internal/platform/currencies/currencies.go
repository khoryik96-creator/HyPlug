// Package currencies is the currencies HyPlug reads in what people write: by
// code (CHF), by sign (€) and by name ("swiss francs"). One list for the
// salary reader, job descriptions, searches said aloud and the amounts kept
// from the AI, so a currency is added in one place. The web offers the same
// codes (web/src/components/currencies.ts, checked by a test).
package currencies

import (
	"regexp"
	"slices"
	"sort"
	"strings"
)

// Currency is one currency and how people write it.
type Currency struct {
	Code string
	// Signs are written beside an amount, abbreviations included ("S$", "RM").
	Signs []string
	// Names are read with an s too ("francs"), longest first when they
	// overlap ("Pakistani rupee" is not Indian rupees).
	Names []string
	// Beside are words that mean this currency only right beside an amount
	// ("3,000,000 won", not "won an award").
	Beside []string
	// Units are part of the figure and say the currency too ("12 lakhs").
	Units []string
}

// all is every currency read. A name several countries use is the one people
// here mean when they give no country (rupee, peso, dirham, riyal, franc: see
// shared); one that could be any of several (dollar, dinar, krone: unclear)
// needs its country.
var all = []Currency{
	{Code: "MYR", Signs: []string{"RM"}, Names: []string{"ringgit", "Malaysian ringgit"}},
	{Code: "SGD", Signs: []string{"S$"}, Names: []string{"Singapore dollar", "Singaporean dollar", "Sing dollar"}},
	{Code: "USD", Signs: []string{"US$"}, Names: []string{"United States dollar", "US dollar", "American dollar"}},
	{Code: "EUR", Signs: []string{"€"}, Names: []string{"euro"}},
	{Code: "GBP", Signs: []string{"£"}, Names: []string{"pound", "pound sterling", "sterling", "British pound"}},
	{Code: "CHF", Signs: []string{"SFr"}, Names: []string{"franc", "Swiss franc"}},
	{Code: "JPY", Signs: []string{"¥", "JP¥"}, Names: []string{"yen", "Japanese yen"}},
	{Code: "CNY", Signs: []string{"CN¥", "RMB"}, Names: []string{"yuan", "renminbi", "Chinese yuan"}},
	{Code: "HKD", Signs: []string{"HK$"}, Names: []string{"Hong Kong dollar", "HK dollar"}},
	{Code: "TWD", Signs: []string{"NT$", "NTD"}, Names: []string{"Taiwan dollar", "Taiwanese dollar", "New Taiwan dollar", "NT dollar"}},
	{Code: "KRW", Signs: []string{"₩"}, Names: []string{"Korean won", "South Korean won"}, Beside: []string{"won"}},
	{Code: "MOP", Signs: []string{"MOP$"}, Names: []string{"pataca"}},
	{Code: "INR", Signs: []string{"₹", "Rs.", "Rs"}, Names: []string{"rupee", "Indian rupee"}, Units: []string{"lakh", "lac", "LPA", "crore", "L", "Cr"}},
	{Code: "IDR", Signs: []string{"Rp"}, Names: []string{"rupiah"}},
	{Code: "THB", Signs: []string{"฿"}, Names: []string{"baht"}},
	{Code: "PHP", Signs: []string{"₱"}, Names: []string{"peso", "Philippine peso"}},
	{Code: "VND", Signs: []string{"₫"}, Names: []string{"dong", "đồng"}},
	{Code: "BND", Signs: []string{"B$"}, Names: []string{"Brunei dollar"}},
	{Code: "KHR", Signs: []string{"៛"}, Names: []string{"riel"}},
	{Code: "LAK", Signs: []string{"₭"}, Names: []string{"Lao kip"}, Beside: []string{"kip"}},
	{Code: "MMK", Names: []string{"kyat"}},
	{Code: "AUD", Signs: []string{"A$", "AU$"}, Names: []string{"Australian dollar", "Aussie dollar"}},
	{Code: "NZD", Signs: []string{"NZ$"}, Names: []string{"New Zealand dollar", "NZ dollar", "Kiwi dollar"}},
	{Code: "CAD", Signs: []string{"C$", "CA$"}, Names: []string{"Canadian dollar"}},
	{Code: "AED", Signs: []string{"Dhs", "Dh"}, Names: []string{"dirham", "UAE dirham", "Emirati dirham"}},
	{Code: "SAR", Names: []string{"riyal", "Saudi riyal", "Saudi rial"}},
	{Code: "QAR", Names: []string{"Qatari riyal", "Qatar riyal", "Qatari rial"}},
	{Code: "KWD", Names: []string{"Kuwaiti dinar", "Kuwait dinar"}},
	{Code: "BHD", Names: []string{"Bahraini dinar", "Bahrain dinar"}},
	{Code: "OMR", Names: []string{"Omani rial", "Omani riyal", "Oman rial"}},
	{Code: "JOD", Names: []string{"Jordanian dinar", "Jordan dinar"}},
	{Code: "ILS", Signs: []string{"₪"}, Names: []string{"shekel", "Israeli shekel"}},
	{Code: "TRY", Signs: []string{"₺"}, Names: []string{"lira", "Turkish lira"}},
	{Code: "EGP", Names: []string{"Egyptian pound"}},
	{Code: "MAD", Names: []string{"Moroccan dirham"}},
	{Code: "PKR", Names: []string{"Pakistani rupee", "Pakistan rupee"}},
	{Code: "BDT", Signs: []string{"৳"}, Names: []string{"taka"}},
	{Code: "LKR", Names: []string{"Sri Lankan rupee", "Sri Lanka rupee"}},
	{Code: "NPR", Names: []string{"Nepalese rupee", "Nepali rupee", "Nepal rupee"}},
	{Code: "MVR", Names: []string{"rufiyaa"}},
	{Code: "KZT", Signs: []string{"₸"}, Names: []string{"tenge"}},
	{Code: "UZS", Names: []string{"Uzbek som", "Uzbekistani som"}},
	{Code: "MNT", Signs: []string{"₮"}, Names: []string{"tugrik", "togrog"}},
	{Code: "SEK", Names: []string{"Swedish krona", "Swedish kronor", "kronor"}},
	{Code: "NOK", Names: []string{"Norwegian krone", "Norwegian kroner"}},
	{Code: "DKK", Names: []string{"Danish krone", "Danish kroner"}},
	{Code: "ISK", Names: []string{"Icelandic krona", "Icelandic króna"}},
	{Code: "PLN", Signs: []string{"zł"}, Names: []string{"zloty", "złoty", "Polish zloty"}},
	{Code: "CZK", Signs: []string{"Kč"}, Names: []string{"Czech koruna", "Czech crown"}},
	{Code: "HUF", Names: []string{"forint", "Hungarian forint"}},
	{Code: "RON", Names: []string{"Romanian leu", "Romanian lei"}},
	{Code: "UAH", Signs: []string{"₴"}, Names: []string{"hryvnia"}},
	{Code: "RUB", Signs: []string{"₽"}, Names: []string{"ruble", "rouble", "Russian ruble"}},
	{Code: "ZAR", Names: []string{"South African rand"}, Beside: []string{"rand"}},
	{Code: "NGN", Signs: []string{"₦"}, Names: []string{"naira"}},
	{Code: "KES", Signs: []string{"KSh"}, Names: []string{"Kenyan shilling", "Kenya shilling"}},
	{Code: "GHS", Signs: []string{"GH₵"}, Names: []string{"Ghanaian cedi", "Ghana cedi", "cedi"}},
	{Code: "XOF", Names: []string{"CFA franc"}},
	{Code: "MUR", Names: []string{"Mauritian rupee", "Mauritius rupee"}},
	{Code: "BRL", Signs: []string{"R$"}, Names: []string{"Brazilian real", "Brazilian reais"}},
	{Code: "MXN", Signs: []string{"MX$"}, Names: []string{"Mexican peso"}},
	{Code: "ARS", Names: []string{"Argentine peso", "Argentinian peso"}},
	{Code: "CLP", Names: []string{"Chilean peso"}},
	{Code: "COP", Names: []string{"Colombian peso"}},
	{Code: "PEN", Names: []string{"Peruvian sol"}},
	{Code: "FJD", Signs: []string{"FJ$"}, Names: []string{"Fiji dollar", "Fijian dollar"}},
	{Code: "PGK", Names: []string{"Papua New Guinean kina", "PNG kina"}},
}

// Codes that are also ordinary words or names here. unread is taken for money
// only where Spelled can tell: "try 18k", "Contoh Sdn Bhd 2019", "2 mnt
// notice" are not. besideOnly is, right beside an amount in what is said about
// pay ("CAD 6,000"), and never in other text ("CAD 2024", "pen test"). alsoWords
// are read as codes, but said alone they are more often something else: PHP a
// language, CNY Chinese New Year, Sek a Seksyen, PLN an electricity company,
// NOK next of kin.
var (
	unread     = []string{"TRY", "BHD", "MNT"}
	besideOnly = []string{"CAD", "SAR", "OMR", "ILS", "KES", "MAD", "COP", "PEN", "RON", "MOP", "ARS", "ISK", "CLP"}
	alsoWords  = []string{"PHP", "CNY", "SEK", "PLN", "NOK", "LAK"}
)

// shared is the signs and names more than one country uses, with every
// currency each may mean. Which one is meant is said by a code or a country's
// own name on the same figure ("¥30,000 RMB"), or by the currency chosen.
var shared = map[string][]string{
	"¥":     {"JPY", "CNY"},
	"£":     {"GBP", "EGP"},
	"pound": {"GBP", "EGP"},
	"rs":    rupees, "rs.": rupees, "rupee": rupees,
	"peso":   {"PHP", "MXN", "ARS", "CLP", "COP"},
	"dirham": {"AED", "MAD"}, "dh": {"AED", "MAD"}, "dhs": {"AED", "MAD"},
	"riyal": {"SAR", "QAR", "OMR"},
	"franc": {"CHF", "XOF"},
}

// unclear is money of several countries with none that people here mean when
// they do not say which: it is asked. "$" alone is not here: it is US dollars.
var unclear = map[string][]string{
	"dollar": {"USD", "SGD", "AUD", "HKD", "TWD", "BND", "NZD", "CAD", "FJD"},
	"dinar":  {"KWD", "BHD", "JOD"},
	"rial":   {"OMR", "SAR", "QAR"},
	"krone":  krone, "kroner": krone, "krona": krone,
	"shilling": {"KES"},
}

var (
	rupees = []string{"INR", "PKR", "LKR", "NPR", "MUR"}
	krone  = []string{"SEK", "NOK", "DKK", "ISK"}
	lakhs  = []string{"INR", "PKR", "BDT", "LKR", "NPR"}
)

// Codes is every currency's code, the ones used most here first.
func Codes() []string {
	out := make([]string, 0, len(all))
	for _, c := range all {
		out = append(out, c.Code)
	}
	return out
}

// The patterns below are for a case-insensitive regexp, with no group of
// their own.

// Before is what may be written before an amount of pay: a code, a sign ("$"
// included) or a name. The caller asks for the amount after it.
func Before() string {
	words := append([]string{`\$`}, readCodes(true)...)
	for _, c := range all {
		words = append(words, readSigns(c)...)
		for _, n := range c.Names {
			words = append(words, namePattern(n)+"s?")
		}
	}
	return longestFirst(words)
}

// CodesRead is the codes read as money.
func CodesRead() string { return longestFirst(readCodes(true)) }

// PlainBefore is a currency before an amount in any text, where a word that
// may mean something else is not one: a code, a sign or a name.
func PlainBefore() string {
	words, signs := plain()
	return `(?:\b(?:` + words + `)s?|` + signs + `)`
}

// PlainAfter is the same after an amount ("8,000 francs").
func PlainAfter() string {
	words, signs := plain()
	return `(?:(?:` + words + `)s?\b|` + signs + `)`
}

// Said is a currency spoken of, with no amount asked for: a name, whichever
// country's ("dinars"), or a code that is not also a word; one that is, only
// after a figure ("750 BHD").
func Said() string {
	w := slices.DeleteFunc(readCodes(false), func(code string) bool { return slices.Contains(alsoWords, code) })
	for _, c := range all {
		for _, n := range c.Names {
			w = append(w, namePattern(n)+"s?")
		}
	}
	for n := range unclear {
		w = append(w, n+"s?")
	}
	return longestFirst(append(w, "rand", `\d+\s?(?:SAR|OMR|BHD|ILS|SEK|NOK|PLN)`))
}

// Any is any currency as written, for a pattern that lets one stand between
// other words ("120,000 swiss francs a year").
func Any() string {
	words := []string{`\$`}
	for _, c := range all {
		words = append(words, c.Code)
		words = append(words, readSigns(c)...)
		for _, n := range slices.Concat(c.Names, c.Beside) {
			words = append(words, namePattern(n)+"s?")
		}
	}
	for n := range unclear {
		words = append(words, n+"s?")
	}
	return longestFirst(words)
}

func plain() (words, signs string) {
	w, s := readCodes(false), []string{}
	for _, c := range all {
		for _, sign := range readSigns(c) {
			if letterAt(sign, len(sign)-1) {
				w = append(w, sign)
			} else {
				s = append(s, sign)
			}
		}
		for _, n := range c.Names {
			if letterAt(n, 0) {
				w = append(w, namePattern(n))
			} else { // "đồng": no word starts at its đ for a regexp
				s = append(s, namePattern(n))
			}
		}
	}
	return longestFirst(w), longestFirst(s)
}

func readCodes(withBeside bool) []string {
	var out []string
	for _, c := range all {
		if !slices.Contains(unread, c.Code) && (withBeside || !slices.Contains(besideOnly, c.Code)) {
			out = append(out, c.Code)
		}
	}
	return out
}

func readSigns(c Currency) []string {
	var out []string
	for _, s := range c.Signs {
		out = append(out, regexp.QuoteMeta(s))
	}
	return out
}

func namePattern(name string) string {
	return strings.ReplaceAll(regexp.QuoteMeta(name), " ", `\s+`)
}

func longestFirst(words []string) string {
	sort.SliceStable(words, func(i, j int) bool {
		return len(words[i]) > len(words[j]) || len(words[i]) == len(words[j]) && words[i] < words[j]
	})
	return strings.Join(words, "|")
}

// Found is a currency written in a text: which, and where.
type Found struct {
	// Code is "" for a word that needs its country ("kroner").
	Code     string
	From, To int
	// May is every currency a word several countries use may mean, nil when
	// it is one country's alone.
	May []string
	// ByCode says it is written as its three-letter code; Unit, that it is
	// part of the figure ("12 lakhs").
	ByCode, Unit bool
}

// Fits says the word may mean this currency ("riyals" for QAR).
func (f Found) Fits(code string) bool {
	return code != "" && (f.Code == code || slices.Contains(f.May, code))
}

type alias struct {
	code                 string
	may                  []string
	byCode, beside, unit bool
}

// words finds every way a currency is written (its first group); wordOf says
// what each is, in lower case with the s left out.
var words, wordOf = func() (*regexp.Regexp, map[string]alias) {
	of := map[string]alias{}
	var out []string
	add := func(w, pattern string, a alias) {
		if a.may == nil {
			a.may = shared[strings.ToLower(w)]
		}
		of[strings.ToLower(w)] = a
		out = append(out, pattern)
	}
	for _, c := range all {
		if !slices.Contains(unread, c.Code) {
			add(c.Code, c.Code, alias{code: c.Code, byCode: true, beside: slices.Contains(besideOnly, c.Code)})
		}
		for _, s := range c.Signs {
			add(s, regexp.QuoteMeta(s), alias{code: c.Code})
		}
		for _, n := range c.Names {
			add(n, namePattern(n), alias{code: c.Code})
		}
		for _, n := range c.Beside {
			add(n, regexp.QuoteMeta(n), alias{code: c.Code, beside: true})
		}
		for _, n := range c.Units {
			add(n, regexp.QuoteMeta(n), alias{code: c.Code, may: lakhs, unit: true})
		}
	}
	for n, may := range unclear {
		add(n, n, alias{may: may})
	}
	return regexp.MustCompile(`(?i)(` + longestFirst(out) + `)(?:s\b)?`), of
}()

var (
	amountBefore = regexp.MustCompile(`(?i)\d\s*(?:k|m|mil|million|thousand|billion)?\s*$`)
	amountAfter  = regexp.MustCompile(`^\s*\d`)
	spaces       = regexp.MustCompile(`\s+`)
	notsAhead    = regexp.MustCompile(`(?i)^['’]t\b`) // "9k won't go lower" is not in won
)

// In is every currency written in text, in order, a word that needs its
// country included. A longer name is read
// before a shorter one inside it: "Pakistani rupees" is PKR alone. A word is
// not read inside another ("euro" in "European"), but a code may follow a
// figure and its k ("15kCHF").
func In(text string) []Found {
	var out []Found
	for at := 0; at < len(text); {
		m := words.FindStringSubmatchIndex(text[at:])
		if m == nil {
			break
		}
		from, to, end := at+m[2], at+m[3], at+m[1]
		a, known := wordOf[strings.ToLower(spaces.ReplaceAllString(text[from:to], " "))]
		if !known || letterBefore(text, from) || letterAt(text, end) || notsAhead.MatchString(text[end:]) ||
			a.beside && !amountBefore.MatchString(text[:from]) && !amountAfter.MatchString(text[end:]) {
			at = from + 1
			for at < len(text) && text[at]&0xC0 == 0x80 { // the start of the next letter
				at++
			}
			continue
		}
		out = append(out, Found{Code: a.code, May: a.may, From: from, To: end, ByCode: a.byCode, Unit: a.unit})
		at = end
	}
	return out
}

// Spelled is text with what the regular expressions of a figure would misread
// written plainly: "Kč" (its K is not a thousand), and the codes that are also
// words where they are money: TRY and MNT, in capitals beside a large amount
// ("TRY 90,000", not "try 18k"), and BHD beside an amount but not after a
// company's name ("BHD 1,500", not "Contoh Sdn Bhd 8000").
func Spelled(text string) string {
	text = koruna.ReplaceAllString(text, "CZK")
	text = capitalsBefore.ReplaceAllStringFunc(text, func(m string) string { return signFor[m[:3]] + " " + strings.TrimSpace(m[3:]) })
	text = capitalsAfter.ReplaceAllStringFunc(text, func(m string) string {
		return strings.TrimSpace(m[:len(m)-3]) + " " + signFor[m[len(m)-3:]]
	})
	text = dinarBefore.ReplaceAllString(text, "${1}Bahraini dinar ${3}")
	return dinarAfter.ReplaceAllString(text, "$1 Bahraini dinar")
}

const largeAmount = `(?:\d{1,3}(?:,\d{3}){2,}|\d{2,3},\d{3}|\d{5,})`

var (
	signFor        = map[string]string{"TRY": "₺", "MNT": "₮"}
	koruna         = regexp.MustCompile(`(?i)kč`)
	capitalsBefore = regexp.MustCompile(`\b(?:TRY|MNT)\s?` + largeAmount)
	capitalsAfter  = regexp.MustCompile(largeAmount + `\s?(?:TRY|MNT)\b`)
	// BHD starts what is written, follows a mark, or a word said before pay.
	dinarBefore = regexp.MustCompile(`(?i)((?:^|[+;:,(\[/=~\n–—-]|\b(?:at|is|on|of|to|or|and|from|for|get|gets|getting|earns?|earning|drawing|drawn|` +
		`pay|paid|salary|basic|base|gross|nett?|current|currently|expected|expecting|expects?|now|about|around|under|below|over|max|budget|ctc)\b)\s*)(BHD)\s?(\d)`)
	dinarAfter = regexp.MustCompile(`(?i)(\d(?:\s?k)?)\s?BHD\b`)
)

// letterBefore says the word at i goes on from the letter before it; a k, l
// or m after a figure is that figure's.
func letterBefore(text string, i int) bool {
	if i == 0 || !letterAt(text, i-1) {
		return false
	}
	unit := strings.ContainsRune("kKlLmM", rune(text[i-1])) && i > 1 && text[i-2] >= '0' && text[i-2] <= '9'
	return !unit
}

func letterAt(text string, i int) bool {
	return i < len(text) && (text[i] >= 'a' && text[i] <= 'z' || text[i] >= 'A' && text[i] <= 'Z')
}
