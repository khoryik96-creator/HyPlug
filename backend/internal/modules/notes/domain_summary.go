package notes

// A full call's summary (1.202.0): what the AI reads of the call, and what
// is kept of its answer. Plain functions on plain values.

import (
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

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

// moneyTalk is a sentence about pay: every figure in it is hidden, however
// small ("8.5 basic", "2 months bonus").
var moneyTalk = regexp.MustCompile(`(?i)\b(?:salary|salaries|gaji|pay|paid|package|earn\w*|income|basic|allowances?|bonus(?:es)?|increments?|` +
	`ctc|take[- ]home|remuneration|compensation|ringgit|commissions?|wages?|epf|kwsp|rm|myr|sgd|usd)\b`)

// sentenceEnd ends a sentence: a full stop, question or exclamation mark and a space.
var sentenceEnd = regexp.MustCompile(`[.!?]+\s+`)

// SummaryText is a full call as the AI reads it to summarise it: without a
// "Call on … by …" first line, every email, link and phone number taken out
// (redact.Scrub), and sentence by sentence (a call may be one long line)
// salary and money taken out (redact.WithoutMoney: from a salary word on,
// currencies, k, thousands), amounts (redact.WithoutAmounts: four figures
// that are no year, amounts in words), and in a sentence about pay every
// figure. Counts and years stay ("1 month notice", "5 years", "2019"). It
// is never longer than a full call may be (MaxBody).
func SummaryText(body string) string {
	text := heldLine.ReplaceAllString(strings.TrimSpace(body), "")
	text = redact.Scrub(text, redact.Identity{})
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		var out []string
		for _, s := range sentences(line) {
			s = redact.WithoutAmounts(redact.WithoutMoney(s))
			if moneyTalk.MatchString(s) {
				s = redact.WithoutNumbers(s)
			}
			out = append(out, s)
		}
		lines[i] = strings.Join(out, " ")
	}
	text = strings.TrimSpace(strings.Join(lines, "\n"))
	// What was taken out may say more than it took ("9k" is "[amount removed]"):
	// never longer than a full call may be.
	if runes := []rune(text); len(runes) > MaxBody(KindTranscript) {
		text = strings.TrimSpace(string(runes[:MaxBody(KindTranscript)]))
	}
	return text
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
