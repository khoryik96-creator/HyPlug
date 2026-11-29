package dictations

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// Numbers never reach the AI: each in the notes (a salary, a notice period, a
// year) is sent as a placeholder, ⟨1⟩, ⟨2⟩..., and put back in the answer.
// A currency or "k" next to it stays, so the AI still sees which is a salary.
// An amount said in words ("eight thousand two hundred", "lapan ribu",
// "八千五") is hidden too: a run of number words with a hundred, thousand,
// million (or k, grand) in it, a range or a decimal included ("eight to nine
// thousand", "eight point two k"). Small ones ("two months") stay, to read.
var number = regexp.MustCompile(`\d[\d,.]*\d|\d|` +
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

// placeholder finds ⟨n⟩ in an answer (or <n>, should the AI write it so).
var placeholder = regexp.MustCompile(`[⟨<](\d{1,3})[⟩>]`)

// Mask replaces every number in text with a placeholder, returning the numbers in order.
func Mask(text string) (string, []string) {
	var amounts []string
	masked := number.ReplaceAllStringFunc(text, func(n string) string {
		if n[0] > '9' && !scaleWord.MatchString(n) { // words, but no amount: "two months"
			return n
		}
		amounts = append(amounts, n)
		return fmt.Sprintf("⟨%d⟩", len(amounts))
	})
	return masked, amounts
}

// Unmask puts the numbers back into an answer's text, noting each placeholder used.
func Unmask(text string, amounts []string, used map[int]bool) (string, bool) {
	ok := true
	out := placeholder.ReplaceAllStringFunc(text, func(p string) string {
		n, _ := strconv.Atoi(placeholder.FindStringSubmatch(p)[1])
		if n < 1 || n > len(amounts) {
			ok = false // a placeholder the notes did not have
			return ""
		}
		used[n] = true
		return amounts[n-1]
	})
	return strings.TrimSpace(out), ok
}

// Section is one of the sections notes are sorted into.
type Section struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

// Sorted is what the notes say about each section, and what answers none.
type Sorted struct {
	Sections []SortedText `json:"sections"`
	Other    string       `json:"other"`
}

// SortedText is a section's part of the notes.
type SortedText struct {
	Key  string `json:"key"`
	Text string `json:"text"`
}

// lost is what a person is told when the AI's answer left out a number (or
// made one up): nothing is filled in, the notes stay as spoken.
const lost = "The AI did not keep every number in the notes: nothing was sorted, the notes stay as spoken."

// Restore puts the numbers back into the AI's sorting, keeping only the
// sections asked for, in their order. None may be made up and, for a
// person's own notes (every), every number must come back at least once;
// otherwise an error says the notes stay as they are. A recorded call's
// short notes leave out the small talk's numbers: the call is kept whole.
func Restore(asked []Section, got []SortedText, other string, amounts []string, every bool) (Sorted, string) {
	used := map[int]bool{}
	byKey := map[string]string{}
	for _, g := range got {
		byKey[g.Key] = strings.TrimSpace(byKey[g.Key] + " " + g.Text)
	}
	out := Sorted{Sections: []SortedText{}}
	for _, s := range asked {
		text, ok := Unmask(byKey[s.Key], amounts, used)
		if !ok {
			return Sorted{}, lost
		}
		if text != "" {
			out.Sections = append(out.Sections, SortedText{Key: s.Key, Text: text})
		}
	}
	rest, ok := Unmask(other, amounts, used)
	if !ok || (every && len(used) != len(amounts)) {
		return Sorted{}, lost
	}
	out.Other = rest
	return out, ""
}
