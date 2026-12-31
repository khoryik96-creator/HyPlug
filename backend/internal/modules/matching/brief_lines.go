package matching

// Which lines of a call with a client say what a job asks for (1.308.0). A
// call's notes hold much else too (who attended, the fees, what comes next),
// so they are sorted by their headings, as plain rules. What says nothing
// about who fits is read by nobody; what a recruiter would bear in mind
// (timing, challenges, how others were received) by the AI alone; and what
// the job asks for is looked for by meaning and by words as well.

import (
	"maps"
	"regexp"
	"slices"
	"strings"
)

const (
	briefHeadWords = 7 // a heading with no colon, its points below it, is no longer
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

	// briefCount is how many of a role they look for ("2 x HR Executive", "Clerk x3"),
	// briefMore where its name ends and more is said ("HR Executive - night shift"),
	// briefSlash what makes one word of two ("Manager/Accountant", not "A/P").
	briefCount = regexp.MustCompile(`(?i)^(?:an?|the|one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*(?:x|nos?\.?|pax)?\s+|` +
		`\s+(?:x\s*\d+|\d+\s*(?:x|nos?\.?|pax)?)$`)
	briefMore  = regexp.MustCompile(`\s*[,(]\s*|\s+[-–—]\s+|\s+(?:for|in|at|based)\s+`)
	briefSlash = regexp.MustCompile(`(\p{L}{3,})\s*/\s*`)
)

var (
	// besidePost says how senior a post is, or that it is one.
	besidePost = setOf(`senior junior sr jr ii iii iv role roles position positions vacancy vacancies opening openings post posts job jobs`)
	// noTitle are words that say something of a post, or of whoever has it:
	// "chartered accountant", "reports to the HR manager".
	noTitle = setOf(`a an the to with from by as or not no too very who someone is are was be been has have had can could will would
must should able used former ex our their your other current existing previous every each qualified chartered certified licensed
registered experienced experience exp year years yr yrs month months strong good great solid proven natural mature hands-on ideally
preferably preferred professional big big4 people partners acca cpa mia micpa cima mba phd leads heads manage manages managed runs
works working supports assists supervise supervises oversee oversees train trains coach coaches mentor mentors guide guides helps
handle handles replace replaces replacing`)
	// noField are a title's words that say nothing of its field.
	noField = together(littleWords, rankWords, anyJob, traineeWords, ofWhat, besidePost, setOf("clerk"))
	// alsoNames are posts people are called by too ("Adam Cook"), departments
	// what a contact is saved as whose name nobody knows ("HR Dept").
	alsoNames = setOf(`cook driver chef nurse master partner writer buyer planner owner doctor broker teacher tutor trainer editor cashier
clerk counsel surveyor head chief president founder leader associate`)
	departments = setOf(`hr human resource resources people culture finance account accounts accounting payroll audit tax legal sales
marketing administration recruitment recruiting hiring talent acquisition procurement purchasing operation operations it ict information
technology engineering production logistics warehouse customer service general office reception enquiry enquiries info contact person
department dept team unit division unknown na n/a tba tbc and & the`)
	headOf = regexp.MustCompile(`(?i)^(?:head|director|vp|chief) of\b`)
)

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
				if !open || out[len(out)-1].use() != briefForNobody || namesRole(line) || briefAsks.MatchString(line) {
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
	case namesRole(p.heading), asks && !noUse:
		return briefNeed
	case noUse && !asks:
		return briefForNobody
	case briefAside.MatchString(p.heading) && !asks:
		return briefForTheAI
	}
	return briefMaybeNeed
}

// NotAPerson reports whether what stands for a person's name is a post or a
// department ("HR Manager", "Finance Dept"), or holds a post ("Finance Manager
// SAP", of a CV read badly).
func NotAPerson(name string) bool {
	department := true
	for _, w := range strings.Fields(strings.ToLower(name)) {
		w = singleJob(strings.Trim(w, briefEdges))
		if endsJob(w) && !alsoNames[w] {
			return true
		}
		department = department && departments[w]
	}
	return department || headOf.MatchString(name)
}

// titled reports whether words are the name of a role: "2 x HR Executives",
// "Head of Marketing". Words that say more of a post, or of a person, are
// none: "Leads six people", "Chartered accountant", "Works with HR managers".
func titled(name string) bool {
	words := strings.Fields(briefSlash.ReplaceAllString(briefCount.ReplaceAllString(strings.Trim(name, briefEdges), ""), "$1 "))
	for len(words) > 0 && besidePost[strings.ToLower(words[len(words)-1])] { // "Engineer II", "HR Executive role"
		words = words[:len(words)-1]
	}
	if slices.ContainsFunc(words, func(w string) bool { return noTitle[strings.ToLower(w)] }) {
		return false
	}
	typed := strings.ToLower(strings.Join(words, " "))
	words = bare(typed)
	if of := slices.Index(words, "of"); of > 0 { // "Regional Head of Marketing", never "team of engineers"
		return leaders[words[of-1]]
	}
	last := len(words) - 1
	if last < 1 || namesJob(words[last]) {
		return isTitle(words) && (words[0] != "lead" || strings.HasSuffix(typed, words[last])) // "lead accountants" is what they do
	}
	return words[last] == "lead" || words[0] == "vp" || words[0] == "director" // "Team Lead", "VP Sales", never "head count"
}

// roleOf is the role a line of a call is about ("" when it names none so): its
// label ("HR Executive: two years of payroll"), or what it begins with ("HR
// Executive - two years of payroll"). It stands alone when the line says no
// more of it, so that those below do.
func roleOf(line string) (role string, alone bool) {
	alone = true
	if m := briefLabel.FindStringSubmatch(line); m != nil {
		line, alone = m[1], m[2] == ""
	}
	more := ""
	if at := briefMore.FindStringIndex(line); at != nil {
		line, more = line[:at[0]], strings.Trim(line[at[1]:], briefEdges+")")
	}
	if w := inOneWord(strings.ToLower(briefCount.ReplaceAllString(line, ""))); more != "" && anyJob[w] { // "Manager, Internal Audit"
		line, more = more+" "+w, ""
	}
	if !titled(line) {
		return "", false
	}
	return line, alone && len(strings.Fields(more)) < briefFewWords
}

func namesRole(line string) bool {
	role, _ := roleOf(line)
	return role != ""
}

// briefRoles tells this job's role from the others a client spoke of.
type briefRoles struct {
	own   map[string]bool // the title's own words, by how they begin
	named bool            // the brief speaks of this one by its title
}

func rolesIn(j Job, calls [][]briefPart) briefRoles {
	r := briefRoles{own: map[string]bool{}}
	for _, title := range []string{j.Title, trimmed(j.AdTitle)} {
		if role, _ := roleOf(title); role != "" { // without what stands beside it: "Finance Manager - Shah Alam"
			title = role
		}
		maps.Copy(r.own, fieldsOf(title))
	}
	for _, p := range slices.Concat(calls...) {
		for _, words := range append([]string{p.heading}, p.lines...) {
			if role, _ := roleOf(words); r.shares(role) {
				r.named = true
			}
		}
	}
	return r
}

// another reports whether a role is not this job's, in a brief that speaks of
// this job's too.
func (r briefRoles) another(role string) bool {
	return r.named && len(fieldsOf(role)) > 0 && !r.shares(role)
}

// ours are the lines of a part that may be about this job: not one about
// another role, nor those below one that stands alone, up to the next role.
// What comes after a list of roles is about them all.
func (r briefRoles) ours(p briefPart) []string {
	if role, _ := roleOf(p.heading); r.another(role) {
		return nil
	}
	var out []string
	theirs, listed := false, false
	for _, line := range p.lines {
		role, alone := roleOf(line)
		if role != "" {
			theirs = alone && !listed && r.another(role)
		}
		listed = role != ""
		if !theirs && !r.another(role) {
			out = append(out, line)
		}
	}
	return out
}

func (r briefRoles) shares(words string) bool {
	for w := range fieldsOf(words) {
		if r.own[w] {
			return true
		}
	}
	return false
}

// fieldsOf are the words of a role that say its field, not its rank, by their
// first five letters: accounts, accounting and accountant are alike.
func fieldsOf(role string) map[string]bool {
	out := map[string]bool{}
	for _, w := range titleWords(briefCount.ReplaceAllString(role, "")) {
		if r := []rune(w); !noField[w] {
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
