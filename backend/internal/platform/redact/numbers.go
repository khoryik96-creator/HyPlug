package redact

import (
	"regexp"
	"strings"
)

// Number is a number in text: figures, or an amount said in words ("eight
// thousand two hundred", "lapan ribu", "八千五"): a run of number words,
// English or Malay, a range or a decimal included ("eight to nine
// thousand", "eight point two k"). SaysAmount tells a run of words that is
// an amount from a small one ("two months").
var Number = regexp.MustCompile(`\d[\d,.]*\d|\d|` +
	`(?i:\b(?:` + numberWord + `)(?:(?:` + joiner + `)(?:` + numberWord + `))*\b)|` +
	`[零〇一二两三四五六七八九十点半]*[一二两三四五六七八九十][零〇一二两三四五六七八九十点半]*[百千万萬亿億][零〇一二两三四五六七八九十百千万萬亿億点半]*`)

// joiner joins number words into one amount: "and", a range ("to", "or",
// "hingga", "sampai", "atau", "ke"), a dash, or a space.
const joiner = `\s+(?:and|to|or|dan|hingga|sampai|atau|ke)\s+|\s*-\s*|\s+`

// numberWord is one number word, English or Malay (longest first), with the
// decimal point said ("point", "perpuluhan", "koma").
const numberWord = `seventeen|thirteen|fourteen|eighteen|nineteen|fifteen|sixteen|thousand|hundred|million|billion|` +
	`seventy|twenty|thirty|eleven|twelve|eighty|ninety|forty|fifty|sixty|three|seven|eight|grand|` +
	`quarter|a\s+half|half|point|zero|four|five|nine|one|two|six|ten|k|` +
	`perpuluhan|sembilan|setengah|sepuluh|sebelas|seratus|seribu|sejuta|kosong|empat|tujuh|lapan|belas|puluh|koma|` +
	`ratus|ribu|juta|satu|tiga|enam|lima|dua`

// scaleWord says a run of number words is an amount (worth hiding).
var scaleWord = regexp.MustCompile(`(?i)\b(?:hundred|thousand|million|billion|grand|k|ratus|seratus|ribu|seribu|juta|sejuta)\b|[百千万萬亿億]`)

// SaysAmount reports whether a Number found is figures or an amount said in
// words (with a hundred, thousand, million, k or grand in it), not a small
// one said ("two months").
func SaysAmount(n string) bool {
	return n != "" && (n[0] <= '9' || scaleWord.MatchString(n))
}

// figuresScaled is figures said with a scale word ("9 thousand", "1.2 juta",
// "12 lakh"): the figures are as much the amount as the word.
var figuresScaled = regexp.MustCompile(`(?i)\b\d[\d,.]*\s*(?:hundred|thousand|million|billion|grand|ratus|ribu|juta|lakhs?|crores?)\b`)

// AmountRemoved stands where an amount was taken out.
const AmountRemoved = "[amount removed]"

// WithoutAmounts takes every amount that may be money out of a short text
// someone said or typed (who they want, a question), keeping what the AI
// needs to read it: counts and years stay ("5 years", "1 month notice",
// "2019"). Gone: figures with a currency or k ("RM 8,765", "9k", "$5k"),
// with thousands commas ("12,500"), of four figures or more that are not a
// year ("9500"), amounts said in words ("nine thousand five hundred",
// "lapan ribu", "八千五") and figures with a scale word ("9 thousand").
// Unlike WithoutMoney, the rest of a line after a salary word stays: a
// request is one line.
func WithoutAmounts(text string) string {
	text = figuresScaled.ReplaceAllString(money.ReplaceAllString(text, AmountRemoved), AmountRemoved)
	return Number.ReplaceAllStringFunc(text, func(n string) string {
		if n[0] > '9' { // words: hidden when an amount
			if scaleWord.MatchString(n) {
				return AmountRemoved
			}
			return n
		}
		if d := strings.NewReplacer(",", "", ".", "").Replace(n); len(d) >= 4 && !year.MatchString(d) {
			return AmountRemoved
		}
		return n
	})
}

// NumberHidden stands where a number was taken out.
const NumberHidden = "[number]"

// WithoutNumbers takes every number out of what someone wrote, as call
// sorting hides them from the AI (dictations): figures (a salary, a phone
// number's rest, an identity card's), and amounts said in words ("lapan
// ribu", "eight thousand"); small ones said in words ("two months") stay, to
// read. Catch me up sends notes this way (1.189.0).
func WithoutNumbers(text string) string {
	return Number.ReplaceAllStringFunc(text, func(n string) string {
		if !SaysAmount(n) {
			return n
		}
		return NumberHidden
	})
}
