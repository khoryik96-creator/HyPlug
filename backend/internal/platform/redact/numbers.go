package redact

import (
	"regexp"
	"strings"
)

// Number is a number in text: figures, or an amount said in words ("eight
// thousand two hundred", "lapan ribu", "八千五"): a run of number words,
// English or Malay, a range or a decimal included ("eight to nine
// thousand", "eight point two k"), or of Chinese numerals (hanNumber).
// SaysAmount tells a run of words that is an amount from a small one ("two
// months").
var Number = regexp.MustCompile(`\d[\d,.]*\d|\d|` +
	`(?i:\b(?:` + numberWord + `)(?:(?:` + joiner + `)(?:` + numberWord + `))*\b)|` + hanNumber)

// Chinese numerals: those of a count, with 几 ("some": 十几万, 100,000 and
// something), those of a scale, and a run of them that is a number: with a
// scale ("八千五", "二十多万"; "千五", 1,500 as Cantonese has it, and "千多", but
// not 万一, "in case"), before an English or Malay scale ("三点五k"), a
// decimal, or two numerals and more ("二十五"). One by itself is mostly part
// of a word (一起, 一点, 几个). A scale with no count before it is an amount too
// where it can be nothing else: a million (百万), and about a hundred, a
// thousand or ten thousand of money ("百来万", "千来块", "万把块"; not 千万不要,
// "by no means").
const (
	hanDigit  = `零〇一二两兩三四五六七八九十廿卅几幾`
	hanScale  = `百千万萬亿億`
	hanAbout  = `多来來余餘`
	hanBare   = `百[万萬亿億]+|[百千万萬][来來余餘把](?:[` + hanScale + `块塊元蚊]|\s*(?i:k)\b)`
	hanCount  = `(?:[` + hanDigit + `点點半]*[一二两兩三四五六七八九十廿卅几幾][` + hanDigit + `点點半]*|[` + hanDigit + `]*[十廿卅][` + hanAbout + `])`
	hanNumber = hanCount + `[` + hanScale + `](?:[` + hanDigit + hanScale + `点點半]|[` + hanAbout + `][` + hanScale + `])*|` +
		hanCount + `\s*(?i:k|grand|hundred|thousand|million|ratus|ribu|juta)\b|` +
		`[百千万萬][二两兩三四五六七八九几幾多][` + hanDigit + hanScale + `]*|` + hanBare + `|` +
		`[` + hanDigit + `]+[点點][` + hanDigit + `]+|[` + hanDigit + `]{2,}`
)

// joiner joins number words into one amount: "and", a range ("to", "or",
// "hingga", "sampai", "atau", "ke"), a dash, or a space.
const joiner = `\s+(?:and|to|or|dan|hingga|sampai|atau|ke)\s+|\s*-\s*|\s+`

// numberWord is one number word, English or Malay (longest first), with the
// decimal point said ("point", "perpuluhan", "koma").
const numberWord = `seventeen|thirteen|fourteen|eighteen|nineteen|fifteen|sixteen|thousand|hundred|million|billion|` +
	`seventy|twenty|thirty|eleven|twelve|eighty|ninety|forty|fifty|sixty|three|seven|eight|grand|` +
	`quarter|a\s+half|half|point|zero|four|five|nine|one|two|six|ten|k|` +
	`perpuluhan|sembilan|setengah|delapan|sepuluh|sebelas|seratus|seribu|sejuta|kosong|empat|tujuh|lapan|belas|puluh|koma|` +
	`ratus|ribu|juta|satu|tiga|enam|lima|dua`

// scaleWord says a run of number words is an amount (worth hiding).
var scaleWord = regexp.MustCompile(`(?i)\b(?:hundred|thousand|million|billion|grand|k|ratus|seratus|ribu|seribu|juta|sejuta)\b|[` + hanScale + `]`)

// amountWords says a run of number words may be an amount without a scale
// word: a number of ten or more ("twenty six", "lapan belas"), a decimal
// ("eight point five") or numbers said side by side ("eight five", for
// 8,500; "二十五"). The fast speech reader writes some so.
var amountWords = regexp.MustCompile(`(?i)\b(?:ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|` +
	`(?:twen|thir|for|fif|six|seven|eigh|nine)ty|sepuluh|sebelas|belas|puluh)\b|` +
	`\b` + smallWord + `\s+(?:point|perpuluhan|koma)\s+` + smallWord + `\b|` +
	`\b` + smallWord + `(?:\s+|\s*-\s*)` + smallWord + `\b|` +
	`[` + hanDigit + `][点點]?[` + hanDigit + `]`)

// smallWord is a number under ten, said in English or Malay.
const smallWord = `(?:zero|one|two|three|four|five|six|seven|eight|nine|` +
	`kosong|satu|dua|tiga|empat|lima|enam|tujuh|lapan|delapan|sembilan)`

// SaysAmount reports whether a Number found is figures or an amount said in
// words (with a hundred, thousand, million, k or grand in it, ten or more, a
// decimal, or numbers side by side), not a small one said ("two months",
// "two or three").
func SaysAmount(n string) bool {
	return n != "" && (n[0] <= '9' || scaleWord.MatchString(n) || amountWords.MatchString(n))
}

// SaysDigits reports whether a Number found is at least that many number
// words with no hundred, thousand… among them: digits read out one by one
// ("zero one two three…", "零一二三…"), as a phone number's are.
func SaysDigits(n string, least int) bool {
	said := len(strings.Fields(n))
	if hanDigits.MatchString(n) {
		said = len([]rune(n))
	}
	return n != "" && n[0] > '9' && !scaleWord.MatchString(n) && said >= least
}

var hanDigits = regexp.MustCompile(`^[` + hanDigit + `]+$`)

// figuresScaled is figures said with a scale word ("9 thousand", "1.2 juta",
// "12 lakh", "8千", "1万2", "20多万"): the figures are as much the amount as
// the word.
var figuresScaled = regexp.MustCompile(`(?i)\b\d[\d,.]*\s*(?:(?:hundred|thousand|million|billion|grand|ratus|ribu|juta|lakhs?|crores?)\b|` +
	`[几幾` + hanAbout + `]\s*k\b|[几幾` + hanAbout + `]?[` + hanScale + `][` + hanDigit + hanScale + `\d点點半]*)`)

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
	text = figuresScaled.ReplaceAllString(withoutFigures(text), AmountRemoved)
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
// ribu", "eight thousand", "twenty six"); small ones said in words ("two
// months") stay, to read. Catch me up sends notes this way (1.189.0).
func WithoutNumbers(text string) string {
	return Number.ReplaceAllStringFunc(text, func(n string) string {
		if !SaysAmount(n) {
			return n
		}
		return NumberHidden
	})
}
