package assistant

// Bola never exports (1.240.0). It reads any record the asker may see, one
// question at a time, but never takes records out of HyPlug: no file, CSV,
// spreadsheet, table, JSON or download link, and never more than maxListed
// records in one answer. On the question side, a question asking to export is
// told where HyPlug's own Export is (and whether the asker's role may use it)
// and searches for nobody; on the answer side, NoExport guards every chat
// answer before it is saved, whatever the AI returned. Pure functions.

import (
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/authz"
)

var asksToExport = regexp.MustCompile(`(?i)` + strings.Join([]string{
	`\bexport(ing)?\s+(all|every|my|our|the|these|those|them|this|that|a list|list|candidates|contacts|jobs|companies|clients|placements|records|data)\b`,
	`\ban export of\b`,
	`\beksport\s+(semua|calon|data)\b`,
	`\bmuat turun\b`,
	`\bmail ?merge\b`,
	`\b(as|into)\s+(an?\s+)?(csv|tsv|xlsx?|excel|spreadsheet|google sheets?|json)\b`,
	`\b(to|in)\s+(an?\s+)?(csv|tsv|xlsx|spreadsheet|google sheets?|excel (file|sheet|spreadsheet))\b`,
	`\b(csv|tsv|xlsx|spreadsheet|excel (file|sheet))\s+(of|with|for)\b`,
	`\bdownload\s+(all|every|the (whole|full) list|a list|them all|my|our)\b`,
	`\b(dump|back\s?up)\s+(all|every|my|our|the)\b`,
	`\ball\s+(their\s+|the\s+)?(emails|email addresses|phone numbers|phones|contact details)\b`,
}, "|"))

// listAll asks for every record of a kind ("list all my candidates"), and
// narrowed says the words after it make that a search ("show me all
// candidates for the auditor job", "… who know SAP"), not a dump.
var (
	listAll  = regexp.MustCompile(`(?i)\b(list|give me|show me|send me|copy)\s+(me\s+)?(all|every)( of)?( my| our| the)?\s+(candidates|contacts|clients|companies|jobs|placements|emails|phone numbers)\b`)
	narrowed = regexp.MustCompile(`(?i)^\s+(for|who|whose|which|that|in|at|from|on|near|based|currently|available|matching|like|under|over|without|interviewing|placed|applying)\b`)
)

// AsksToExport reports a question asking to take records out of HyPlug
// ("export my candidates to Excel", "a CSV of all contacts", "list all my
// candidates"); not one that only mentions Excel, an Export Manager job or a
// download, nor a search for some of them ("show me all candidates for the
// auditor job").
func AsksToExport(question string) bool {
	if asksToExport.MatchString(question) {
		return true
	}
	for _, m := range listAll.FindAllStringIndex(question, -1) {
		if !narrowed.MatchString(question[m[1]:]) {
			return true
		}
	}
	return false
}

// ExportTitle heads the section on taking records out of HyPlug.
const ExportTitle = "The recruiter asks to take records out of HyPlug"

// ExportSection tells the AI that Bola never exports and where HyPlug's own
// Export is, and whether this recruiter's role may use it.
func ExportSection(p authz.Principal) Section {
	var b strings.Builder
	b.WriteString("Bola never exports HyPlug's records: no file, CSV, spreadsheet, table, JSON or download link, and never more than 10 records listed in one answer. ")
	b.WriteString("Say so plainly. Answer any question in it in a few lines; for a list, give the best few (at most 10) and say where HyPlug lists them all. ")
	b.WriteString("HyPlug's own Export, on each list page:")
	for _, l := range []struct {
		list string
		perm api.Permission
	}{
		{"Candidates", api.PermissionCandidatesExport}, {"Jobs", api.PermissionJobsExport}, {"Companies", api.PermissionCompaniesExport},
		{"Contacts", api.PermissionContactsExport}, {"Placements", api.PermissionPlacementsExport},
	} {
		may := "may not"
		if p.Can(l.perm) {
			may = "may"
		}
		b.WriteString("\n- " + l.list + " list: Export, their role " + may + " use it")
	}
	return Section{Title: ExportTitle, Text: b.String()}
}

// maxListed is the most records one chat answer lists.
const maxListed = 10

// ExportNote ends an answer NoExport cut.
const ExportNote = "(Bola shows at most 10 records in a chat and never exports them or makes files. To take records out of HyPlug, use Export on the Candidates, Jobs, Companies, Contacts or Placements list, if your role may.)"

var (
	fenceRe     = regexp.MustCompile("^\\s*(```|~~~)")
	listLineRe  = regexp.MustCompile(`^\s*([-*•]|\d{1,3}[.)])\s+`)
	topListRe   = regexp.MustCompile(`^ ?([-*•]|\d{1,3}[.)])\s+`)
	mdSepRe     = regexp.MustCompile(`^\s*\|?\s*:?-{3,}`)
	xmlRowRe    = regexp.MustCompile(`^\s*<[A-Za-z][\w-]*[^>]*>.*</[A-Za-z][\w-]*>\s*$`)
	dataLinkRe  = regexp.MustCompile(`(?i)\[([^\]]*)\]\(\s*(?:data|blob|file):[^)]*\)`)
	dataURIRe   = regexp.MustCompile(`(?i)\b(data|blob|file):[^\s)\]]+`)
	sentenceEnd = regexp.MustCompile(`[.?!] `)
)

// NoExport is a chat answer as it may be saved and shown: without fenced
// blocks of records, delimited rows (CSV, TSV, tables), JSON or XML records,
// data:, blob: or file: links, and with at most maxListed candidates' labels
// and list lines; with ExportNote once when anything was cut. Bullets and
// prose are kept. Doing it again changes nothing.
func NoExport(answer string) (string, bool) {
	text := strings.TrimSpace(answer)
	had := strings.HasSuffix(text, ExportNote)
	text = tidy(strings.Split(strings.TrimSuffix(text, ExportNote), "\n"))
	base := text
	for range 8 { // until nothing more is cut: a cut may bring rows together
		next := guard(text)
		if next == text {
			break
		}
		text = next
	}
	cut := text != base
	if !cut && !had {
		return answer, false
	}
	if text == "" {
		return ExportNote, cut
	}
	return text + "\n\n" + ExportNote, cut
}

// guard makes each cut once.
func guard(text string) string {
	lines := strings.Split(text, "\n")
	lines = cutFences(lines)
	lines = cutRows(lines)
	lines = cutStructured(lines)
	for i, l := range lines {
		l = dataLinkRe.ReplaceAllString(l, "$1")
		lines[i] = dataURIRe.ReplaceAllString(l, "")
	}
	lines = capLabels(lines)
	lines = capList(lines)
	return tidy(lines)
}

// cutFences removes fenced blocks that hold records (a label, JSON, or rows)
// and only the fences of the others (a Boolean search string is kept).
func cutFences(lines []string) []string {
	var out []string
	for i := 0; i < len(lines); i++ {
		m := fenceRe.FindStringSubmatch(lines[i])
		if m == nil {
			out = append(out, lines[i])
			continue
		}
		end := len(lines)
		for j := i + 1; j < len(lines); j++ {
			if strings.HasPrefix(strings.TrimSpace(lines[j]), m[1]) {
				end = j
				break
			}
		}
		body := lines[i+1 : end]
		if !holdsRecords(body) {
			out = append(out, body...)
		}
		i = end
	}
	return out
}

// holdsRecords reports a block with a candidate's label, a JSON line or two
// or more delimited rows.
func holdsRecords(body []string) bool {
	rows := 0
	for _, l := range body {
		t := strings.TrimSpace(l)
		if labelRe.MatchString(l) || strings.HasPrefix(t, "{") || strings.HasPrefix(t, "[") {
			return true
		}
		if len(delimiters(l)) > 0 {
			rows++
		}
	}
	return rows >= 2
}

// delimiters are the delimiters a line is a row of, each with how many it
// has (at least 2): tab, |, ; or a comma between short fields that make no
// sentence. A bullet or a numbered line is never a row.
func delimiters(line string) map[string]int {
	out := map[string]int{}
	if listLineRe.MatchString(line) {
		return out
	}
	t := strings.TrimSpace(line)
	if mdSepRe.MatchString(t) && strings.Trim(t, "|:- ") == "" {
		out["|"] = -1 // a table's separator row: goes with any pipe rows
		return out
	}
	for _, d := range []string{"\t", "|", ";"} {
		if n := strings.Count(line, d); n >= 2 {
			out[d] = n
		}
	}
	if n := strings.Count(t, ","); n >= 2 && !sentenceEnd.MatchString(t) && !strings.ContainsAny(t[len(t)-1:], ".?!:") {
		short := true
		for _, f := range strings.Split(t, ",") {
			short = short && utf8.RuneCountInString(strings.TrimSpace(f)) <= 40
		}
		if short {
			out[","] = n
		}
	}
	return out
}

// cutRows removes runs of three or more lines that are rows of the same
// delimiter, as many times in each.
func cutRows(lines []string) []string {
	rows := make([]map[string]int, len(lines))
	for i, l := range lines {
		rows[i] = delimiters(l)
	}
	drop := make([]bool, len(lines))
	for _, d := range []string{"\t", "|", ";", ","} {
		for i := 0; i < len(lines); {
			n, ok := rows[i][d]
			if !ok {
				i++
				continue
			}
			j := i + 1
			for j < len(lines) {
				m, ok := rows[j][d]
				if !ok || (m != n && m != -1 && n != -1) {
					break
				}
				if n == -1 {
					n = m
				}
				j++
			}
			if j-i >= 3 {
				for k := i; k < j; k++ {
					drop[k] = true
				}
			}
			i = j
		}
	}
	return keep(lines, drop)
}

// cutStructured removes JSON blocks and runs of three or more XML rows.
func cutStructured(lines []string) []string {
	drop := make([]bool, len(lines))
	for i := 0; i < len(lines); i++ {
		t := strings.TrimSpace(lines[i])
		if !strings.HasPrefix(t, "{") && !strings.HasPrefix(t, "[") {
			continue
		}
		for j := i; j < len(lines) && j < i+2000; j++ {
			e := strings.TrimSpace(lines[j])
			if (strings.HasSuffix(e, "}") || strings.HasSuffix(e, "]")) && json.Valid([]byte(strings.Join(lines[i:j+1], "\n"))) {
				for k := i; k <= j; k++ {
					drop[k] = true
				}
				i = j
				break
			}
		}
	}
	for i := 0; i < len(lines); {
		j := i
		for j < len(lines) && xmlRowRe.MatchString(lines[j]) {
			j++
		}
		if j-i >= 3 {
			for k := i; k < j; k++ {
				drop[k] = true
			}
		}
		i = max(j, i+1)
	}
	return keep(lines, drop)
}

// capLabels cuts the answer before the line that names an 11th candidate.
func capLabels(lines []string) []string {
	seen := map[int]bool{}
	for i, l := range lines {
		for _, n := range labelsIn(l) {
			seen[n] = true
		}
		if len(seen) > maxListed {
			return lines[:i]
		}
	}
	return lines
}

// labelsIn are the label numbers a line names ("Candidates 1, 2 and 3" too).
func labelsIn(line string) []int {
	var out []int
	for _, m := range labelMatches(line) {
		var nums []string
		if m[4] >= 0 {
			nums = labelNumber.FindAllString(line[m[4]:m[5]], -1)
		} else {
			nums = []string{line[m[8]:m[9]]}
		}
		for _, s := range nums {
			if n, err := strconv.Atoi(s); err == nil && !slices.Contains(out, n) {
				out = append(out, n)
			}
		}
	}
	return out
}

// capList keeps the first maxListed list lines (at the top level: a
// candidate's own sub-points do not count); later ones go, prose stays.
func capList(lines []string) []string {
	drop := make([]bool, len(lines))
	n := 0
	for i, l := range lines {
		if topListRe.MatchString(l) {
			n++
			drop[i] = n > maxListed
		}
	}
	return keep(lines, drop)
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
