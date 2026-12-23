package cvformats

// Which ways to reach a candidate a formatted CV shows, as pure functions on
// what it says (1.254.6): their phone, an email address, a LinkedIn or a
// messaging link. A client who has one can go round the agency. Dates,
// amounts and product names are not one. Never the detail itself, only its
// kind, leaves this file.

import (
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// cvLine is one line of a CV. dates: it stands where a job's or a school's
// dates do, where CV Studio's rules once put a phone number.
type cvLine struct {
	text  string
	dates bool
}

// ownWords says whose words a CV's lines are.
type ownWords struct {
	// studio: CV Studio wrote every line, so any email or number to call on
	// it is the candidate's. Else the template may have the agency's own.
	studio bool
	// agency tells an address of the agency's own team (nil: none known).
	agency func(email string) bool
}

const phoneLabel = `(?:tel(?:ephone)?|mobile|hand\s?phone|h\s?/\s?p|hp|phone|cell(?:ular)?|whats\s?app|contact\s*(?:no|num(?:ber)?)|no\.?\s*tel(?:efon)?)`

var (
	anyEmailRe = regexp.MustCompile(`(?i)[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}`)
	// A person's LinkedIn page, not a company's.
	linkedInRe  = regexp.MustCompile(`(?i)(?:^|[^\w.\-])(?:https?://)?(?:[a-z]{2,3}\.)?(?:linkedin\.com/(?:in|pub)/|lnkd\.in/)[^\s|,;)]`)
	messagingRe = regexp.MustCompile(`(?i)(?:^|[^\w.\-])(?:https?://)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|t\.me|telegram\.me|m\.me|line\.me)/[^\s|,;)]`)

	// CV Studio writes the dash of a range as "to": "+60 12 to 345 6789".
	dashAsToRe = regexp.MustCompile(`(?i)(\d)\s+to\s+(\d)`)
	// A number with its country's code, however its parts are set apart.
	plusPhoneRe = regexp.MustCompile(`(?:^|[^\w+])(\(?\+\s?\(?\d{1,3}\)?(?:[\s().\-–]*\d){7,12})(?:\D|$)`)
	// "Sales +35 2019-2021": a figure and years.
	figureYearsRe   = regexp.MustCompile(`^\+\s?\d{1,2}\s+(?:19|20)\d{2}\s*[\-–]\s*(?:19|20)\d{2}$`)
	labelledPhoneRe = regexp.MustCompile(`(?i)\b` + phoneLabel + `\b\.?\s*(?:no\b\.?|num(?:ber)?\b)?\s*[:：.\-]?\s*(\+?\(?\d[\d\s().\-–]{6,}\d)`)
	labelRe         = regexp.MustCompile(`(?i)\b` + phoneLabel + `\b\.?\s*(?:no\b\.?)?\s*[:：]?`)
	mangledRe       = regexp.MustCompile(`(?i)\(?\+?\(?\d[\d\s().\-–]*\s+to\s+\d[\d\s().\-–]*\d`)

	onlyNumbersRe = regexp.MustCompile(`^[+\d\s().,/~\-–—]+$`)
	plusDigitRe   = regexp.MustCompile(`\+\s?\(?\d`)
	landlineRe    = regexp.MustCompile(`^\s*\(?0\d{1,2}\)?[\s\-–—]*\d{4}\s*\d{4}\s*$`)
	// The dates written in numbers: 2019, 03/2019, 2019-03, 201903, 15-03-2019, 03/19.
	numberDateRe = regexp.MustCompile(`(^|\D)(?:(?:19|20)\d{2}[./\-](?:0?[1-9]|1[0-2])(?:[./\-]\d{1,2})?|(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:[0-3]\d)?|(?:\d{1,2}[./\-]){0,2}(?:19|20)\d{2}|(?:0?[1-9]|1[0-2])[/.']\d{2})(\D|$)`)
)

// contactsIn returns the kinds of contact detail lines show, each once, in
// the contract's order.
func contactsIn(lines []cvLine, who theirs, words ownWords) []api.CvContactKind {
	found := map[api.CvContactKind]bool{}
	for _, l := range lines {
		text := dashAsToRe.ReplaceAllString(l.text, "$1-$2") // twice below: "1 to 2 to 3"
		text = dashAsToRe.ReplaceAllString(text, "$1-$2")
		theirsIn := redact.Found(text, who.id)
		if slices.Contains(theirsIn, "phone") || phoneOn(l, text, words.studio) {
			found[api.CvContactKindPhone] = true
		}
		if slices.Contains(theirsIn, "email") || slices.ContainsFunc(anyEmailRe.FindAllString(text, -1), func(e string) bool {
			return words.studio || words.agency == nil || !words.agency(e)
		}) {
			found[api.CvContactKindEmail] = true
		}
		if linkedInRe.MatchString(text) || slices.ContainsFunc(who.handles, func(h string) bool { return handleOn(text, h) }) {
			found[api.CvContactKindLinkedin] = true
		}
		if messagingRe.MatchString(text) {
			found[api.CvContactKindMessaging] = true
		}
	}
	var out []api.CvContactKind
	for _, k := range []api.CvContactKind{api.CvContactKindPhone, api.CvContactKindEmail, api.CvContactKindLinkedin, api.CvContactKindMessaging} {
		if found[k] {
			out = append(out, k)
		}
	}
	return out
}

// phoneOn tells a number to call that is not known to be the candidate's: in
// the place of a job's dates, with its dash turned into "to", or, where CV
// Studio wrote every word, with a country's code or a label ("Mobile:").
func phoneOn(l cvLine, text string, studio bool) bool {
	if l.dates && numberNotDate(l.text) {
		return true
	}
	if m := mangledRe.FindString(l.text); len(digitsOf(m)) >= 9 && numberNotDate(m) && !figureYearsRe.MatchString(dashAsToRe.ReplaceAllString(m, "$1-$2")) &&
		(strings.Contains(m, "+") || strings.TrimSpace(l.text) == m) {
		return true
	}
	if !studio {
		return false
	}
	for _, m := range plusPhoneRe.FindAllStringSubmatch(text, -1) {
		if !figureYearsRe.MatchString(m[1]) {
			return true
		}
	}
	return slices.ContainsFunc(labelledPhoneRe.FindAllStringSubmatch(text, -1), func(m []string) bool { return numberNotDate(m[1]) })
}

// numberNotDate tells whether what stands for dates is really a phone or an
// identity number: nothing but digits and their marks, more of them than the
// dates among them use up.
func numberNotDate(text string) bool {
	bare := anyEmailRe.ReplaceAllString(labelRe.ReplaceAllString(text, " "), " ")
	bare = strings.TrimSpace(dashAsToRe.ReplaceAllString(bare, "$1-$2"))
	if plusDigitRe.MatchString(bare) {
		return true
	}
	if !onlyNumbersRe.MatchString(bare) || len(digitsOf(bare)) < 7 {
		return false
	}
	if landlineRe.MatchString(bare) {
		return true
	}
	for left := ""; left != bare; { // dates side by side share the mark between them
		left, bare = bare, numberDateRe.ReplaceAllString(bare, "$1 $2")
	}
	return len(digitsOf(bare)) >= 3
}

func digitsOf(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
}

// normalAddress is an email address as the candidate's own are kept.
func normalAddress(a string) string { return strings.ToLower(strings.TrimSpace(a)) }

// handleOn tells whether text names a LinkedIn profile by its own part alone
// ("LinkedIn: dana-lim-4821"): one that is a plain word is not looked for.
func handleOn(text, handle string) bool {
	if len(handle) < 6 || !strings.ContainsAny(handle, "-0123456789") {
		return false
	}
	lower := strings.ToLower(text)
	i := strings.Index(lower, handle)
	if i < 0 {
		return false
	}
	apart := func(s string) bool {
		return s == "" || !strings.ContainsAny(s, "abcdefghijklmnopqrstuvwxyz0123456789-_@")
	}
	before, after := "", ""
	if i > 0 {
		before = lower[i-1 : i]
	}
	if end := i + len(handle); end < len(lower) {
		after = lower[end : end+1]
	}
	return apart(before) && apart(after)
}

// notPrinted are the candidate's own details, kept with what a CV says for
// HyPlug's use: the template prints none of them.
var notPrinted = []string{"name", "email", "phone", "linkedin", "address"}

// linesOf are the words a CV Studio CV prints, one line for each (nil when
// they are not kept).
func linesOf(content []byte) []cvLine {
	var cv map[string]any
	if json.Unmarshal(content, &cv) != nil {
		return nil
	}
	if c, ok := cv["candidate"].(map[string]any); ok {
		for _, k := range notPrinted {
			delete(c, k)
		}
	}
	var out []cvLine
	var walk func(v any, dates bool)
	walk = func(v any, dates bool) {
		switch v := v.(type) {
		case string:
			for _, line := range strings.Split(v, "\n") {
				out = append(out, cvLine{line, dates})
			}
		case []any:
			for _, item := range v {
				walk(item, dates)
			}
		case map[string]any:
			for k, item := range v {
				if !strings.HasPrefix(k, "_") {
					walk(item, k == "date_range")
				}
			}
		}
	}
	walk(cv, false)
	return out
}

// textLines are a file's words, line by line: two lines read as one could
// look like a number.
func textLines(text string) []cvLine {
	var out []cvLine
	for _, line := range strings.Split(text, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			out = append(out, cvLine{text: line})
		}
	}
	return out
}
