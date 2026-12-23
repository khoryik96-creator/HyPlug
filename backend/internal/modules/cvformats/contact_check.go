package cvformats

// Which ways to reach a candidate a formatted CV's file shows, said to the
// recruiter the moment they put it on a link or an email to a client
// (1.254.11): the candidate's own, an email address, a LinkedIn or a messaging
// link. The AI worker's rules (contact_details.py) keep them out of new CVs
// and find them in those already made (contact_clean.go), with everything CV
// Studio may write; here only what is quick and sure. Dates, amounts and
// product names are not one. Never the detail itself, only its kind, leaves
// this file.

import (
	"regexp"
	"slices"
	"strings"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

const phoneLabel = `(?:tel(?:ephone)?|mobile|hand\s?phone|h\s?/\s?p|hp|phone|cell(?:ular)?|whats\s?app|contact\s*(?:no|num(?:ber)?)|no\.?\s*tel(?:efon)?)`

var (
	anyEmailRe = regexp.MustCompile(`(?i)[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}`)
	// A person's LinkedIn page, not a company's.
	linkedInRe  = regexp.MustCompile(`(?i)(?:^|[^\w.\-])(?:https?://)?(?:[a-z]{2,3}\.)?(?:linkedin\.com/(?:in|pub)/|lnkd\.in/)[^\s|,;)]`)
	messagingRe = regexp.MustCompile(`(?i)(?:^|[^\w.\-])(?:https?://)?(?:www\.)?(?:wa\.me|api\.whatsapp\.com|t\.me|telegram\.me|m\.me|line\.me)/[^\s|,;)]`)

	// CV Studio writes the dash of a range as "to": "+60 12 to 345 6789".
	dashAsToRe = regexp.MustCompile(`(?i)(\d)\s+to\s+(\d)`)
	// "Sales +35 2019-2021": a figure and years.
	figureYearsRe = regexp.MustCompile(`^\+\s?\d{1,2}\s+(?:19|20)\d{2}\s*[\-–]\s*(?:19|20)\d{2}$`)
	labelRe       = regexp.MustCompile(`(?i)\b` + phoneLabel + `\b\.?\s*(?:no\b\.?)?\s*[:：]?`)
	mangledRe     = regexp.MustCompile(`(?i)\(?\+?\(?\d[\d\s().\-–]*\s+to\s+\d[\d\s().\-–]*\d`)

	onlyNumbersRe = regexp.MustCompile(`^[+\d\s().,/~\-–—]+$`)
	plusDigitRe   = regexp.MustCompile(`\+\s?\(?\d`)
	landlineRe    = regexp.MustCompile(`^\s*\(?0\d{1,2}\)?[\s\-–—]*\d{4}\s*\d{4}\s*$`)
	// The dates written in numbers: 2019, 03/2019, 2019-03, 201903, 15-03-2019, 03/19.
	numberDateRe = regexp.MustCompile(`(^|\D)(?:(?:19|20)\d{2}[./\-](?:0?[1-9]|1[0-2])(?:[./\-]\d{1,2})?|(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:[0-3]\d)?|(?:\d{1,2}[./\-]){0,2}(?:19|20)\d{2}|(?:0?[1-9]|1[0-2])[/.']\d{2})(\D|$)`)
)

// contactsIn returns the kinds of contact detail a formatted CV's text shows,
// each once, in the contract's order. An email address of the agency's own
// (agency tells one) and its phone may stand on its template.
func contactsIn(text string, who theirs, agency func(email string) bool) []api.CvContactKind {
	found := map[api.CvContactKind]bool{}
	for _, line := range strings.Split(text, "\n") { // two lines read as one could look like a number
		dashed := dashAsToRe.ReplaceAllString(line, "$1-$2") // twice: "1 to 2 to 3"
		dashed = dashAsToRe.ReplaceAllString(dashed, "$1-$2")
		theirsIn := redact.Found(dashed, who.id)
		if slices.Contains(theirsIn, "phone") || phoneForDates(line) {
			found[api.CvContactKindPhone] = true
		}
		if slices.Contains(theirsIn, "email") || slices.ContainsFunc(anyEmailRe.FindAllString(line, -1), func(e string) bool { return !agency(e) }) {
			found[api.CvContactKindEmail] = true
		}
		if linkedInRe.MatchString(line) || slices.ContainsFunc(who.handles, func(h string) bool { return handleOn(line, h) }) {
			found[api.CvContactKindLinkedin] = true
		}
		if messagingRe.MatchString(line) {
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

// phoneForDates tells a number CV Studio took for a job's dates, its dash
// written as "to": "+60 12 to 345 6789".
func phoneForDates(line string) bool {
	m := mangledRe.FindString(line)
	return len(digitsOf(m)) >= 9 && numberNotDate(m) && !figureYearsRe.MatchString(dashAsToRe.ReplaceAllString(m, "$1-$2")) &&
		(strings.Contains(m, "+") || strings.TrimSpace(line) == m)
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
