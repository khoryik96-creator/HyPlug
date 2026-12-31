package matching

// Which lines of a call with a client say what a job asks for (1.308.0). A
// call's notes hold much else too (who attended, the fees, what comes next),
// so they are sorted by their headings, as plain rules. What says nothing
// about who fits is read by nobody; what a recruiter would bear in mind
// (timing, challenges, how others were received) by the AI alone; and what
// the job asks for is looked for by meaning and by words as well.

import (
	"regexp"
	"slices"
	"strings"
)

const (
	briefHeadWords = 7 // a heading with no colon, its points below it, is no longer
	briefRoleWords = 5 // nor is a line that only names a role ("2 x HR Executive")
	briefFewWords  = 3 // fewer: a tool or a qualification ("SAP"); those in a row are one line,
	briefListWords = 8 // ... of about this many words
	briefEdges     = " \t.,;:!?-–—"
)

// briefPart is a heading of a call's notes ("" for lines under none) and its lines.
type briefPart struct {
	heading string
	lines   []string
}

// briefUse is what a part of a call is read for.
type briefUse int

const (
	briefForNobody briefUse = iota
	briefForTheAI
	briefMaybeNeed // under no heading, or one that does not say: looked for, but for lines about arrangements
	briefNeed
)

var (
	// briefLabel is a heading with its first words on the same line, or alone
	// ("Timing: March", "Timing:"), as the call's notes show it; not a time (10:30).
	briefLabel  = regexp.MustCompile(`^([^:：]{1,60})(?::(?:\s+|$)|：\s*)(.*)$`)
	briefBullet = regexp.MustCompile(`^(?:[-–—*•▪●◦‣·]|\d{1,2}[.)])\s+`)
	briefEmpty  = regexp.MustCompile(`(?i)^(?:n\s*/?\s*a|nil|none|no|nope|not (?:discussed|mentioned|sure|yet)|tb[acd]|same|[-–—.?\s]*)[.!]?$`)

	// briefAsks are headings of what a job asks for, briefOfNoUse of what says
	// nothing about who fits, briefAside of what is worth bearing in mind;
	// briefWhoRuns of the person they would report to.
	briefAsks = regexp.MustCompile(`(?i)\b(?:needs?|needed|roles?|requirements?|required|looking for|must|skills?|experience|qualifications?|` +
		`responsibilit\w*|dut(?:y|ies)|profiles?|criteria|headcount|seniority|jds?|jobs?|scope|positions?|vacanc\w*|openings?|ideal|nice to have|mandates?|brief)\b`)
	briefOfNoUse = regexp.MustCompile(`(?i)\b(?:attend(?:ed|ees?|ance)?|present|participants?|agenda|next steps?|follow[- ]?ups?|actions?|to[- ]?dos?|` +
		`fees?|terms|rates?|guarantee|commercials?|agreements?|invoic\w*|decision[- ]?makers?|who decides|approv\w*|how they hire|agenc(?:y|ies)|vendors?|` +
		`(?:hiring|interview|recruitment|selection) process|interviews?|budget|salar(?:y|ies)|pay|package|compensation|remuneration|benefits?|contact(?:s| details)?)\b`)
	briefAside = regexp.MustCompile(`(?i)\b(?:timing|timelines?|start(?:ing)?(?: dates?)?|when|urgen\w*|deadlines?|news|company|business|background|culture|team|` +
		`challenges?|pain points?|problems?|issues?|feedback|reasons?|why|locations?|place|office)\b`)
	briefWhoRuns = regexp.MustCompile(`(?i)\b(?:(?:hiring|line|reporting) managers?|report(?:s|ing)?(?: to| lines?)?)\b`)

	// briefArrangement is a line about the client's dealings with agencies,
	// not about who fits ("Call her again next week", "Send three CVs").
	briefArrangement = regexp.MustCompile(`(?i)\b(?:` +
		`(?:call|ring|meet|email|whatsapp|speak|talk|catch[- ]?up)\w*\s+(?:[\w'’]+\s+){0,3}?(?:again|back|next|later|tomorrow|soon)|` +
		`next (?:week|month|call|meeting|step|quarter)s?|follow(?:ing)?[- ]?ups?|` +
		`(?:sen[dt]|shar|forward|prepar)\w*\s+(?:[\w'’]+\s+){0,4}?(?:cvs?|resumes?|profiles?|candidates?|proposals?|terms|agreements?|emails?|jds?)|` +
		`(?:other|current|existing|using|uses?|through|with|\d|two|three|few)\s+(?:[\w'’]+\s+){0,2}?agencies|invoices?|fees?|guarantee|` +
		`(?:sign|review)(?:ed|ing|s)?\s+(?:[\w'’]+\s+){0,2}?(?:terms|agreements?|contracts?))\b`)

	// briefMark is what the cleaning leaves where it took a figure or a
	// contact out, briefName where it took a name.
	briefMark     = regexp.MustCompile(`\[(?:number|\w+ removed)\]`)
	briefName     = regexp.MustCompile(`\[name removed\](?:['’]s?)?`)
	briefPercent  = regexp.MustCompile(`(?i)\b\d+(?:[.,]\d+)?\s*(?:%|per\s?cent\b)`)
	briefSentence = regexp.MustCompile(`[\p{L}\p{N})\]]{3}[.!?]\s+|;\s+`)
)

// morePosts are posts roleWords leaves to a title's own words.
var morePosts = setOf(`accountant auditor architect buyer cashier chef controller designer driver editor nurse operator planner
programmer receptionist recruiter scientist secretary teacher technician trader writer`)

// briefParts are a call's notes by heading: "Heading: text", a heading alone,
// or a short line with points right below it; with the lines under it, up to
// a blank line or the next heading. A percentage is as good as always a fee.
func briefParts(notes string) []briefPart {
	var out []briefPart
	open := false // the lines that come belong to the last part
	lines := strings.Split(briefPercent.ReplaceAllString(notes, "[number]"), "\n")
	for i := range lines {
		lines[i] = strings.TrimSpace(lines[i])
	}
	for i, line := range lines {
		if line == "" {
			open = open && len(out[len(out)-1].lines) == 0 // a heading with nothing under it yet
			continue
		}
		rest := strings.TrimSpace(briefBullet.ReplaceAllString(line, ""))
		if rest == line { // no point of a list
			if m := briefLabel.FindStringSubmatch(line); m != nil {
				out, open, rest = append(out, briefPart{heading: strings.TrimSpace(m[1])}), true, strings.TrimSpace(briefBullet.ReplaceAllString(m[2], ""))
			} else if i+1 < len(lines) && briefBullet.MatchString(lines[i+1]) && len(strings.Fields(line)) <= briefHeadWords {
				if !open || out[len(out)-1].use() != briefForNobody || NamesARole(line) || briefAsks.MatchString(line) {
					out, open, rest = append(out, briefPart{heading: line}), true, ""
				}
			}
		}
		if !open {
			out, open = append(out, briefPart{}), true
		}
		if !briefEmpty.MatchString(rest) {
			last := &out[len(out)-1]
			last.lines = append(last.lines, rest)
		}
	}
	return slices.DeleteFunc(out, func(p briefPart) bool { return len(p.lines) == 0 })
}

// use is what a part is read for, by its heading. A role as a heading
// ("Benefits Manager: ...") is what a job asks for, whatever its words.
func (p briefPart) use() briefUse {
	asks, noUse := briefAsks.MatchString(p.heading), briefOfNoUse.MatchString(p.heading)
	switch {
	case p.heading == "":
		return briefMaybeNeed
	case briefWhoRuns.MatchString(p.heading):
		return briefForTheAI
	case NamesARole(p.heading), asks && !noUse:
		return briefNeed
	case noUse && !asks:
		return briefForNobody
	case briefAside.MatchString(p.heading) && !asks:
		return briefForTheAI
	}
	return briefMaybeNeed
}

// NamesARole reports whether words name a post ("HR Executive", "accountants").
func NamesARole(words string) bool {
	return slices.ContainsFunc(tokens(words), func(t token) bool {
		one := strings.TrimSuffix(t.lower, "s")
		return roleWords[t.lower] || roleWords[one] || morePosts[one]
	})
}

// roleOf is the role a line of a call is about ("" when it names none so): its
// label ("HR Executive: two years of payroll"), or the whole of a short one.
func roleOf(line string) string {
	if m := briefLabel.FindStringSubmatch(line); m != nil && NamesARole(m[1]) {
		return m[1]
	}
	if len(strings.Fields(line)) <= briefRoleWords && NamesARole(line) {
		return line
	}
	return ""
}

// briefRoles tells this job's role from the others a client spoke of.
type briefRoles struct {
	own   map[string]bool // the title's own words, by how they begin
	named bool            // the brief speaks of this one by its title
}

func rolesIn(j Job, calls [][]briefPart) briefRoles {
	r := briefRoles{own: fieldWords(j.Title + " " + trimmed(j.AdTitle))}
	for _, p := range slices.Concat(calls...) {
		for _, words := range append([]string{p.heading}, p.lines...) {
			if role := roleOf(words); role != "" && r.shares(role) {
				r.named = true
			}
		}
	}
	return r
}

// another reports whether words name a role that is not this job's, in a
// brief that speaks of this job's too.
func (r briefRoles) another(words string) bool {
	return r.named && NamesARole(words) && len(fieldWords(words)) > 0 && !r.shares(words)
}

func (r briefRoles) shares(words string) bool {
	for w := range fieldWords(words) {
		if r.own[w] {
			return true
		}
	}
	return false
}

// fieldWords are the words of a role that say its field, not its rank, by
// their first five letters: accounts, accounting and accountant are alike.
func fieldWords(role string) map[string]bool {
	out := map[string]bool{}
	for _, t := range tokens(role) {
		if useful(t) && !roleWords[t.lower] && !roleWords[strings.TrimSuffix(t.lower, "s")] {
			r := []rune(t.lower)
			out[string(r[:min(len(r), 5)])] = true
		}
	}
	return out
}

// briefSentences are the sentences of a line: each one thing to look for.
func briefSentences(line string) []string {
	var out []string
	at := 0
	for _, m := range briefSentence.FindAllStringIndex(line, -1) {
		out, at = append(out, line[at:m[1]]), m[1]
	}
	return append(out, line[at:])
}

// withoutMarks is what is left to look for of a sentence once names, and what
// was said around a figure or a contact that was taken out, are gone ("" when
// that leaves a word or two: "budget [amount removed], maybe more").
func withoutMarks(s string) string {
	var left []string
	cut := false
	for _, p := range strings.Split(briefName.ReplaceAllString(s, ""), ",") {
		if briefMark.MatchString(p) {
			cut = true
		} else if p = strings.Trim(strings.Join(strings.Fields(p), " "), briefEdges); p != "" {
			left = append(left, p)
		}
	}
	s = strings.Join(left, ", ")
	if cut && len(strings.Fields(s)) < briefFewWords {
		return ""
	}
	return s
}
