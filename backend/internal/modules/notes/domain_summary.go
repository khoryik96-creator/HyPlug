package notes

// A full call's summary (1.203.0): what the AI reads of the call, and what
// is kept of its answer. Plain functions on plain values.

import (
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currencies"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// SummaryHeadings are a summary's headings, in the order shown.
var SummaryHeadings = []string{"situation", "wants", "availability", "concerns", "next_steps"}

// The most a summary keeps: points under a heading, and characters a point.
const (
	MaxSummaryPoints = 6
	MaxSummaryPoint  = 300
)

// SummarySection is a heading of a summary and its points, as kept.
type SummarySection struct {
	Heading string   `json:"heading"`
	Points  []string `json:"points"`
}

// Summary statuses (CallSummaryStatus): none and ai_off have no row.
const (
	SummaryNone    = "none"
	SummaryWriting = "writing"
	SummaryDone    = "done"
	SummaryFailed  = "failed"
	SummaryAIOff   = "ai_off"
)

// Summary is a full call's summary as a reader sees it.
type Summary struct {
	Status   string
	Sections []SummarySection
	Error    string
}

// SummaryOf is a full call's summary from its row (written nil when there is
// none): with no AI provider set up, one that is not written or being
// written says so, as it cannot be asked for.
func SummaryOf(status string, sections []SummarySection, why string, aiOn bool) Summary {
	switch status {
	case SummaryWriting:
		return Summary{Status: SummaryWriting}
	case SummaryDone:
		return Summary{Status: SummaryDone, Sections: sections}
	}
	if !aiOn {
		return Summary{Status: SummaryAIOff}
	}
	if status == SummaryFailed {
		return Summary{Status: SummaryFailed, Error: why}
	}
	return Summary{Status: SummaryNone}
}

// moneyTalk is a sentence about pay: every number in it is hidden, however
// small or said in words ("8.5 basic", "2 months bonus", "gaji lapan"; the
// Chinese words are said in English calls too: 薪水, 加班费, 花红).
var moneyTalk = regexp.MustCompile(`(?i)\b(?:salary|salaries|gaji|pay|paid|package|earn\w*|income|basic|allowances?|bonus(?:es)?|increments?|` +
	`ctc|take[- ]home|remuneration|compensation|commissions?|wages?|epf|kwsp|rm|money|cash|duit|wang|elaun|` +
	`bayaran|fees?|payslips?|overtime|lakhs?|crores?|drawn|drawing|sebulan|setahun|per\s+(?:month|annum|year|week|day|hour)|` +
	`(?:hourly|daily|day)\s+rate|` + currencies.Said() + `)\b|薪|工资|工資|人工|花红|花紅|奖金|獎金|津贴|津貼|佣金|加班费|加班費`)

// sentenceEnd ends a sentence: a full stop, question or exclamation mark and a space.
var sentenceEnd = regexp.MustCompile(`[.!?]+\s+`)

// How far pay talk reaches: an answer is often its own sentence ("Your
// salary? 8.5."), and a call written with no full stops is one long line.
const (
	payReach     = 12 // words before and after a part about pay whose numbers are hidden too
	longSentence = 20 // words: a longer sentence is read in parts of partWords
	partWords    = 10
)

// timeUnit follows a count that stays near pay talk ("1 month notice", "5 years").
var timeUnit = regexp.MustCompile(`(?i)^[\s-]*(?:days?|weeks?|months?|years?|yrs?|hours?|hrs?|minutes?|mins?|hari|minggu|bulan|tahun|jam)\b|^\s*(?:个|個)?(?:天|日|星期|礼拜|禮拜|周|週|月|年|小时|小時)`)

// aYear is a year in figures (stays near pay talk).
var aYear = regexp.MustCompile(`^(?:19|20)\d\d$`)

// SummaryText is a full call as the AI reads it to summarise it: without a
// "Call on … by …" first line, every email, link and phone number taken out
// (redact.Scrub), salary and money taken out (redact.WithoutMoney: from a
// salary word on, currencies, k, thousands) and amounts (redact.WithoutAmounts:
// four figures that are no year, amounts in words, "9 thousand"), sentence
// by sentence (a long one in parts). In a sentence about pay every number
// is hidden, and in the words just before and after it (where its answer
// is said: "Your package? Eight point five.") every number but years and
// counts of time ("1 month notice", "5 years", "2019"). It is never longer
// than a full call may be (MaxBody).
func SummaryText(body string) string {
	text := heldLine.ReplaceAllString(strings.TrimSpace(body), "")
	text = withoutSpokenContacts(redact.Scrub(text, redact.Identity{}))
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = withoutPay(line)
	}
	text = strings.TrimSpace(strings.Join(lines, "\n"))
	// What was taken out may say more than it took ("9k" is "[amount removed]"):
	// never longer than a full call may be.
	if runes := []rune(text); len(runes) > MaxBody(KindTranscript) {
		text = strings.TrimSpace(string(runes[:MaxBody(KindTranscript)]))
	}
	return text
}

// spokenEmail is an email address as a speech model writes it down
// ("nurul dot test at gmail dot com").
var spokenEmail = regexp.MustCompile(`(?i)\b[\w.+-]+(?:\s+dot\s+[\w-]+)*\s+(?:at|@)\s+[\w-]+(?:(?:\s+dot\s+|\.)[\w-]+)*` +
	`(?:\s+dot\s+|\.)(?:com|my|net|org|edu|gov|co|io|sg)\b`)

// spokenDigits are seven digits or more said one by one ("zero one two three
// four five six seven"): a phone number, or an identity card's.
const spokenDigits = 7

// withoutSpokenContacts takes out the email addresses and phone numbers that
// a call says in words (redact.Scrub takes those written as such).
func withoutSpokenContacts(text string) string {
	text = spokenEmail.ReplaceAllString(text, "[email removed]")
	return redact.Number.ReplaceAllStringFunc(text, func(n string) string {
		if redact.SaysDigits(n, spokenDigits) {
			return "[phone removed]"
		}
		return n
	})
}

// payPart is a sentence (or part of a long one) of a line, its money and
// amounts taken out: where it starts in the line, whether it is about pay,
// and its words.
type payPart struct {
	start, words int
	pay          bool
}

// withoutPay is one line of a call without its money, amounts and pay talk's numbers.
func withoutPay(line string) string {
	var parts []payPart
	var b strings.Builder
	for _, s := range sentences(line) {
		for _, p := range inParts(s) {
			p = redact.WithoutAmounts(redact.WithoutMoney(p))
			if b.Len() > 0 {
				b.WriteByte(' ')
			}
			parts = append(parts, payPart{start: b.Len(), words: len(strings.Fields(p)), pay: aboutPay(p)})
			b.WriteString(p)
		}
	}
	text := b.String()
	near := make([]bool, len(parts))
	for i := range parts {
		if !parts[i].pay {
			continue
		}
		for j, between := i-1, 0; j >= 0 && between < payReach; j-- {
			near[j], between = true, between+parts[j].words
		}
		for j, between := i+1, 0; j < len(parts) && between < payReach; j++ {
			near[j], between = true, between+parts[j].words
		}
	}
	var out strings.Builder
	last := 0
	for _, m := range redact.Number.FindAllStringIndex(text, -1) {
		i := sort.Search(len(parts), func(k int) bool { return parts[k].start > m[0] }) - 1
		n := text[m[0]:m[1]]
		hide := false
		switch {
		case strings.EqualFold(n, "point"): // "the point is", not a number by itself
		case parts[i].pay:
			hide = true
		case near[i]:
			hide = !aYear.MatchString(n) && !timeUnit.MatchString(text[m[1]:])
		}
		if hide {
			out.WriteString(text[last:m[0]])
			out.WriteString(redact.NumberHidden)
			last = m[1]
		}
	}
	out.WriteString(text[last:])
	return out.String()
}

// aboutPay reports whether a part of a call (money taken out) is about pay.
func aboutPay(p string) bool {
	return moneyTalk.MatchString(p) || strings.Contains(p, redact.AmountRemoved) || strings.Contains(p, "[salary removed]")
}

// inParts is a sentence, or a long one (a call written with no full stops)
// in parts of partWords words.
func inParts(s string) []string {
	words := strings.Fields(s)
	if len(words) <= longSentence {
		return []string{s}
	}
	var out []string
	for i := 0; i < len(words); i += partWords {
		out = append(out, strings.Join(words[i:min(i+partWords, len(words))], " "))
	}
	return out
}

// sentences splits a line into its sentences (each with its end mark).
func sentences(line string) []string {
	var out []string
	start := 0
	for _, loc := range sentenceEnd.FindAllStringIndex(line, -1) {
		end := loc[0] + len(strings.TrimRight(line[loc[0]:loc[1]], " \t\r"))
		out = append(out, line[start:end])
		start = loc[1]
	}
	if rest := line[start:]; rest != "" || len(out) == 0 {
		out = append(out, rest)
	}
	return out
}

// bullet is what an AI may start a point with.
var bullet = regexp.MustCompile(`^(?:[-•*·–]|\d+[.)])\s*`)

// CleanSummary keeps what is sound of the AI's summary: the known headings in
// their order (one heading given twice is one), each point on one line,
// without bullets or bold marks, salary and money taken out should any be
// there, at most MaxSummaryPoint characters and MaxSummaryPoints a heading,
// each once; a heading left with nothing is left out.
func CleanSummary(in []SummarySection) []SummarySection {
	points := map[string][]string{}
	for _, sec := range in {
		if !slices.Contains(SummaryHeadings, sec.Heading) {
			continue
		}
		for _, p := range sec.Points {
			p = strings.Join(strings.Fields(strings.ReplaceAll(p, "**", "")), " ")
			p = strings.TrimSpace(bullet.ReplaceAllString(p, ""))
			p = clipPoint(redact.WithoutMoney(p))
			if p != "" && !slices.Contains(points[sec.Heading], p) && len(points[sec.Heading]) < MaxSummaryPoints {
				points[sec.Heading] = append(points[sec.Heading], p)
			}
		}
	}
	out := []SummarySection{}
	for _, h := range SummaryHeadings {
		if len(points[h]) > 0 {
			out = append(out, SummarySection{Heading: h, Points: points[h]})
		}
	}
	return out
}

// clipPoint cuts a point longer than MaxSummaryPoint at a word, with "…".
func clipPoint(p string) string {
	if utf8.RuneCountInString(p) <= MaxSummaryPoint {
		return p
	}
	runes := []rune(p)[:MaxSummaryPoint-1]
	cut := string(runes)
	if i := strings.LastIndex(cut, " "); i > MaxSummaryPoint/2 {
		cut = cut[:i]
	}
	return strings.TrimRight(cut, " ,;:") + "…"
}
