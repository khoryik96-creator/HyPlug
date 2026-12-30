package assistant

// The answer side of Bola never exports (1.241.0): NoExport guards every chat
// answer before it is saved, whatever the AI returned. It counts the records
// Bola actually read, not the shape of lines: candidates by their labels,
// jobs and companies by the names the desk sent with the question. An answer
// stops where it would name an 11th record of a kind; a fenced block or JSON
// naming more than 10 goes; data:, blob: and file: links go; and, for data
// that never came from the desk, a delimited run of more than 25 rows keeps
// its first 10. Plans, interview questions, drafts and a profile of one
// candidate name no records, so they are never cut. Pure functions.

import (
	"encoding/json"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// maxListed is the most records of one kind a chat answer names.
const maxListed = 10

// Limits on what is guarded without the desk's records.
const (
	maxRows    = 25  // delimited rows in a run kept whole
	keptRows   = 10  // rows a longer run keeps
	maxRecords = 500 // record names sent with one question
	minName    = 3   // runes in a name worth counting
)

// ExportNote ends an answer NoExport cut records from.
const ExportNote = "(Bola shows at most 10 records in a chat and never exports them or makes files. To take records out of HyPlug, use Export on the Candidates, Jobs, Companies, Contacts or Placements list, if your role may.)"

// RecordName is a job or company the desk named to the AI.
type RecordName struct {
	Kind string // "job" or "company"
	Name string
}

// DeskRecords are the jobs and companies a chat question's sections show,
// each cleaned as its section shows it (so never with an amount): the
// companies first (of the open jobs, the clients overview, the job found
// for, read or open, the jobs matched and whom to pitch), then the titles (the open jobs,
// those, and the jobs of the clients written out job by job).
func DeskRecords(d Desk, clients ClientHistory, question, onScreen string) []RecordName {
	var out []RecordName
	seen := map[string]bool{}
	add := func(kind, name string) {
		name = strings.TrimSpace(name)
		key := kind + "\x00" + strings.ToLower(name)
		if utf8.RuneCountInString(name) < minName || seen[key] || len(out) >= maxRecords {
			return
		}
		seen[key] = true
		out = append(out, RecordName{Kind: kind, Name: name})
	}
	desk := func(s string) string { // as the desk and the screen write a row
		return clip(redact.WithoutAmounts(redact.WithoutMoney(redact.Scrub(strings.TrimSpace(s), redact.Identity{}))), 120)
	}
	read := func(s string) string { return redact.WithoutMoney(strings.TrimSpace(s)) } // as a job read is written
	jobs := d.Jobs[:min(len(d.Jobs), deskJobs)]
	for _, j := range jobs {
		add("company", desk(j.Company))
	}
	listed := byJobs(clients.Clients)
	for _, c := range listed[:min(len(listed), clientsListed)] {
		add("company", clip(strings.TrimSpace(c.Name), 120))
	}
	if f := d.Found; f != nil {
		add("company", clip(strings.TrimSpace(f.Company), 120))
	}
	if d.Read != nil && d.Read.Job != nil {
		add("company", read(d.Read.Job.CompanyName))
	}
	if sc := d.Screen; sc != nil {
		if sc.Job != nil {
			add("company", desk(sc.Job.CompanyName))
		}
		add("company", clip(strings.TrimSpace(sc.Company), 120))
	}
	if jf := d.JobsFor; jf != nil {
		for _, j := range jf.On {
			add("company", jobWords(j.Company))
		}
		for _, j := range jf.Jobs {
			add("company", jobWords(j.Job.CompanyName))
		}
	}
	if pt := d.PitchTo; pt != nil {
		for _, h := range pt.Hiring {
			add("company", jobWords(h.Company))
		}
		for _, t := range pt.Pitched {
			add("company", jobWords(t.Company))
		}
	}
	for _, j := range jobs {
		add("job", desk(j.Title))
	}
	if f := d.Found; f != nil {
		add("job", title(f.JobTitle))
	}
	if d.Read != nil && d.Read.Job != nil {
		add("job", read(d.Read.Job.Title))
	}
	if sc := d.Screen; sc != nil && sc.Job != nil {
		add("job", desk(sc.Job.Title))
	}
	if jf := d.JobsFor; jf != nil {
		for _, j := range jf.On {
			add("job", jobWords(j.Title))
		}
		for _, j := range jf.Jobs {
			add("job", jobWords(j.Job.Title))
		}
	}
	if pt := d.PitchTo; pt != nil {
		for _, h := range pt.Hiring {
			add("job", jobWords(h.Title))
		}
		for _, t := range pt.Pitched {
			add("job", jobWords(t.Title))
		}
	}
	named := NamedClients(question, clients.Clients)
	if onScreen != "" && !slices.Contains(named, onScreen) {
		named = append([]string{onScreen}, named...)
	}
	for _, id := range named {
		i := slices.IndexFunc(clients.Clients, func(c ClientRecord) bool { return c.ID == id })
		if i < 0 {
			continue
		}
		c := clients.Clients[i]
		for _, j := range c.Jobs[:min(len(c.Jobs), clientJobsShown)] {
			add("job", title(j.Title))
		}
	}
	return out
}

var (
	fenceRe    = regexp.MustCompile("^\\s*(```|~~~)")
	dataLinkRe = regexp.MustCompile(`(?i)\[([^\]]*)\]\(\s*(?:data|blob|file):[^)]*\)`)
	dataURIRe  = regexp.MustCompile(`(?i)\b(data|blob|file):[^\s)\]]+`)
	// itemStart is where one record of a line starts after another: "2) ",
	// "; ", "| ", "• " or ", ".
	itemStart = regexp.MustCompile(`\s\d{1,3}[.)]\s|[;|•]\s*|,\s`)
)

// NoExport is a chat answer as it may be saved and shown, with ExportNote
// once when records were cut (and reported true). Doing it again changes
// nothing.
func NoExport(answer string, known []RecordName) (string, bool) {
	text := strings.TrimSpace(answer)
	had := strings.HasSuffix(text, ExportNote)
	text = strings.TrimSpace(strings.TrimSuffix(text, ExportNote))
	names := nameMatchers(known)

	text, cut := cutBlocks(text, names)
	if next := dataURIRe.ReplaceAllString(dataLinkRe.ReplaceAllString(text, "$1"), ""); next != text {
		text, cut = next, true
	}
	var c bool
	text, c = capRows(text)
	cut = cut || c
	text, c = capRecords(text, names)
	cut = cut || c

	if !cut && !had {
		return answer, false
	}
	out := tidy(strings.Split(text, "\n"))
	if out == "" {
		return ExportNote, cut
	}
	return out + "\n\n" + ExportNote, cut
}

// A mention is where an answer first names one record.
type mention struct {
	at        int
	kind, key string
}

type nameMatcher struct {
	kind, key string
	re        *regexp.Regexp
	runes     int
}

// legalSuffix is the end of a company's name an answer may leave out:
// "Northwind Trading Sdn Bhd" is also "Northwind Trading".
var legalSuffix = regexp.MustCompile(`(?i)[\s,.]+(\((m|s|pte|private)\)|sdn\.?\s*bhd\.?|bhd\.?|berhad|pte\.?\s*ltd\.?|pty\.?\s*ltd\.?|pvt\.?\s*ltd\.?|private limited|limited|ltd\.?|plc|llc|llp|inc\.?|incorporated|corp\.?|corporation|co\.?|company|gmbh|ag|s\.?a\.?|b\.?v\.?|tbk|pt|jsc)$`)

// minShortName is the fewest runes a company's name without its legal
// suffix needs to be counted by.
const minShortName = 5

// shortName is a company's name without its legal suffixes ("": the same).
func shortName(name string) string {
	short := name
	for {
		next := strings.TrimSpace(legalSuffix.ReplaceAllString(short, ""))
		if next == short {
			break
		}
		short = next
	}
	if short == name || utf8.RuneCountInString(short) < minShortName {
		return ""
	}
	return short
}

// nameMatchers find each name as whole words, any case, and a company also
// without its legal suffix; the longest first, so "Senior Auditor" is not
// also "Auditor".
func nameMatchers(known []RecordName) []nameMatcher {
	var out []nameMatcher
	match := func(kind, key, n string) {
		out = append(out, nameMatcher{kind: kind, key: key, runes: utf8.RuneCountInString(n),
			re: regexp.MustCompile(`(?i)(?:^|[^\p{L}\p{N}])(` + regexp.QuoteMeta(n) + `)(?:$|[^\p{L}\p{N}])`)})
	}
	for _, r := range known {
		n := strings.TrimSpace(r.Name)
		if utf8.RuneCountInString(n) < minName || (r.Kind != "job" && r.Kind != "company") {
			continue
		}
		key := r.Kind + ":" + strings.ToLower(n)
		match(r.Kind, key, n)
		if short := shortName(n); r.Kind == "company" && short != "" {
			match(r.Kind, key, short)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].runes > out[j].runes })
	return out
}

// mentions are the records a text names, each where it first does, in
// reading order: candidates and contacts by label, jobs and companies by name.
func mentions(text string, names []nameMatcher) []mention {
	first := map[string]mention{}
	note := func(at int, kind, key string) {
		if m, ok := first[key]; !ok || at < m.at {
			first[key] = mention{at: at, kind: kind, key: key}
		}
	}
	for _, m := range labelMatches(text) {
		kind := "candidate"
		if ofContact(text, m) {
			kind = "contact"
		}
		if m[4] >= 0 { // "Candidates 1, 2 and 3"
			for _, n := range labelNumber.FindAllStringIndex(text[m[4]:m[5]], -1) {
				at := m[4] + n[0]
				if n[0] == 0 {
					at = m[0]
				}
				note(at, kind, kind+":"+text[m[4]+n[0]:m[4]+n[1]])
			}
		} else {
			note(m[0], kind, kind+":"+text[m[8]:m[9]])
		}
	}
	var taken [][2]int // spans a longer name holds
	for _, nm := range names {
		for _, m := range nm.re.FindAllStringSubmatchIndex(text, -1) {
			span := [2]int{m[2], m[3]}
			if slices.ContainsFunc(taken, func(t [2]int) bool { return span[0] >= t[0] && span[1] <= t[1] }) {
				continue
			}
			taken = append(taken, span)
			note(span[0], nm.kind, nm.key)
		}
	}
	out := make([]mention, 0, len(first))
	for _, m := range first {
		out = append(out, m)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].at < out[j].at })
	return out
}

// tooMany is the mention that names an 11th record of its kind, and the
// earlier ones (nil: none).
func tooMany(ms []mention) (*mention, []mention) {
	count := map[string]int{}
	for i, m := range ms {
		count[m.kind]++
		if count[m.kind] > maxListed {
			return &ms[i], ms[:i]
		}
	}
	return nil, nil
}

// cutBlocks removes each fenced block, and each JSON value, that names more
// than maxListed records of a kind.
func cutBlocks(text string, names []nameMatcher) (string, bool) {
	lines := strings.Split(text, "\n")
	drop := make([]bool, len(lines))
	cut := false
	many := func(from, to int) bool {
		m, _ := tooMany(mentions(strings.Join(lines[from:to], "\n"), names))
		return m != nil
	}
	for i := 0; i < len(lines); i++ {
		if f := fenceRe.FindStringSubmatch(lines[i]); f != nil {
			end := len(lines) - 1
			for j := i + 1; j < len(lines); j++ {
				if strings.HasPrefix(strings.TrimSpace(lines[j]), f[1]) {
					end = j
					break
				}
			}
			if many(i, end+1) {
				for k := i; k <= end; k++ {
					drop[k] = true
				}
				cut = true
			}
			i = end
			continue
		}
		t := strings.TrimSpace(lines[i])
		if !strings.HasPrefix(t, "{") && !strings.HasPrefix(t, "[") {
			continue
		}
		for j := i; j < len(lines) && j < i+2000; j++ {
			e := strings.TrimSpace(lines[j])
			if (strings.HasSuffix(e, "}") || strings.HasSuffix(e, "]")) && json.Valid([]byte(strings.Join(lines[i:j+1], "\n"))) {
				if many(i, j+1) {
					for k := i; k <= j; k++ {
						drop[k] = true
					}
					cut = true
				}
				i = j
				break
			}
		}
	}
	return strings.Join(keep(lines, drop), "\n"), cut
}

// capRows keeps the first keptRows of a run of more than maxRows lines
// delimited alike (as many commas, pipes, semicolons or tabs in each): data
// that never came from the desk.
func capRows(text string) (string, bool) {
	lines := strings.Split(text, "\n")
	drop := make([]bool, len(lines))
	cut := false
	for _, d := range []string{"\t", "|", ";", ","} {
		for i := 0; i < len(lines); {
			n := strings.Count(lines[i], d)
			j := i + 1
			for n > 0 && j < len(lines) && strings.Count(lines[j], d) == n {
				j++
			}
			if n > 0 && j-i > maxRows {
				for k := i + keptRows; k < j; k++ {
					drop[k] = true
				}
				cut = true
			}
			i = j
		}
	}
	return strings.Join(keep(lines, drop), "\n"), cut
}

// capRecords stops the answer where it would name an 11th record of a kind:
// at the start of its line or fenced block, or, with earlier records on the
// same line ("1) … 11) …"), where its item starts.
func capRecords(text string, names []nameMatcher) (string, bool) {
	m, earlier := tooMany(mentions(text, names))
	if m == nil {
		return text, false
	}
	at := strings.LastIndex(text[:m.at], "\n") + 1
	if f := openFence(text[:m.at]); f >= 0 {
		return text[:f], true
	}
	from := -1
	for _, e := range earlier {
		if e.at >= at {
			from = e.at
		}
	}
	if from >= 0 {
		seg := text[from:m.at]
		if loc := itemStart.FindAllStringIndex(seg, -1); len(loc) > 0 {
			at = from + loc[len(loc)-1][0]
		} else {
			at = m.at
		}
	}
	return strings.TrimRight(text[:at], " \t,;|•"), true
}

// openFence is where a fenced block still open at the end of text starts
// (-1: none).
func openFence(text string) int {
	start, pos := -1, 0
	for _, l := range strings.SplitAfter(text, "\n") {
		if fenceRe.MatchString(l) {
			if start < 0 {
				start = pos
			} else {
				start = -1
			}
		}
		pos += len(l)
	}
	return start
}

func keep(lines []string, drop []bool) []string {
	out := make([]string, 0, len(lines))
	for i, l := range lines {
		if !drop[i] {
			out = append(out, l)
		}
	}
	return out
}

// tidy joins the lines back, without runs of blank lines.
func tidy(lines []string) string {
	var out []string
	for _, l := range lines {
		l = strings.TrimRight(l, " \t")
		if l == "" && (len(out) == 0 || out[len(out)-1] == "") {
			continue
		}
		out = append(out, l)
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}

// recordsToAPI and recordsFromAPI carry the record names to the AI worker
// and back with its answer.
func recordsToAPI(in []RecordName) *[]api.AssistantRecordName {
	if len(in) == 0 {
		return nil
	}
	out := make([]api.AssistantRecordName, len(in))
	for i, r := range in {
		out[i] = api.AssistantRecordName{Kind: api.AssistantRecordNameKind(r.Kind), Name: r.Name}
	}
	return &out
}

func recordsFromAPI(in *[]api.AssistantRecordName) []RecordName {
	if in == nil {
		return nil
	}
	out := make([]RecordName, len(*in))
	for i, r := range *in {
		out[i] = RecordName{Kind: string(r.Kind), Name: r.Name}
	}
	return out
}
