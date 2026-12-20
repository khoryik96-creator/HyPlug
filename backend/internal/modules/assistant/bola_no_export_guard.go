package assistant

// The answer side of Bola never exports (1.241.0): NoExport guards every chat
// answer before it is saved, whatever the AI returned. It looks for bulk, not
// shape: a run of more than maxListed records, in any form (CSV, a table,
// plain lines, bullets or numbers at any indent), keeps its first maxListed;
// a fenced block holding such a run, a JSON array of more than maxListed and
// a data:, blob: or file: link go; and the answer stops before the line that
// names an 11th candidate. A short comparison, a "Skills: SAP, Excel, IFRS"
// summary, an address, a fenced Boolean search or a draft message is kept
// as it is. Pure functions.

import (
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

// maxListed is the most records one chat answer lists.
const maxListed = 10

// maxFields is the most "Label: value" lines one record is taken to have:
// a run longer than this is records, whatever its labels.
const maxFields = 20

// ExportNote ends an answer NoExport cut records from.
const ExportNote = "(Bola shows at most 10 records in a chat and never exports them or makes files. To take records out of HyPlug, use Export on the Candidates, Jobs, Companies, Contacts or Placements list, if your role may.)"

var (
	fenceRe     = regexp.MustCompile("^\\s*(```|~~~)")
	listLineRe  = regexp.MustCompile(`^\s*([-*•+]|\d{1,3}[.)])\s+`)
	headingRe   = regexp.MustCompile(`^\s*#{1,6}\s`)
	fieldRe     = regexp.MustCompile(`^\s*(?:(?:[-*•+]|\d{1,3}[.)])\s+)?\**([^:*\d][^:*\d]{0,30}?)\**\s*:\**\s+\S`)
	dataLinkRe  = regexp.MustCompile(`(?i)\[([^\]]*)\]\(\s*(?:data|blob|file):[^)]*\)`)
	dataURIRe   = regexp.MustCompile(`(?i)\b(data|blob|file):[^\s)\]]+`)
	sentenceEnd = regexp.MustCompile(`[.?!]( |$)`)
)

// NoExport is a chat answer as it may be saved and shown, with ExportNote
// once when records were cut (and reported true). Doing it again changes
// nothing.
func NoExport(answer string) (string, bool) {
	text := strings.TrimSpace(answer)
	had := strings.HasSuffix(text, ExportNote)
	lines := strings.Split(strings.TrimSpace(strings.TrimSuffix(text, ExportNote)), "\n")

	lines, cut := cutFences(lines)
	var c bool
	lines, c = cutJSON(lines)
	cut = cut || c
	lines, c = capRuns(lines)
	cut = cut || c
	for i, l := range lines {
		next := dataURIRe.ReplaceAllString(dataLinkRe.ReplaceAllString(l, "$1"), "")
		cut = cut || next != l
		lines[i] = next
	}
	lines, c = capLabels(lines)
	cut = cut || c

	if !cut && !had {
		return answer, false
	}
	out := tidy(lines)
	if out == "" {
		return ExportNote, cut
	}
	return out + "\n\n" + ExportNote, cut
}

// cutFences removes a fenced block that holds more than maxListed records
// (in a run or a JSON array), and keeps the others as they are (a Boolean search, a draft message).
func cutFences(lines []string) ([]string, bool) {
	var out []string
	cut := false
	for i := 0; i < len(lines); i++ {
		m := fenceRe.FindStringSubmatch(lines[i])
		if m == nil {
			out = append(out, lines[i])
			continue
		}
		end := len(lines) - 1
		for j := i + 1; j < len(lines); j++ {
			if strings.HasPrefix(strings.TrimSpace(lines[j]), m[1]) {
				end = j
				break
			}
		}
		body := lines[i+1 : min(end+1, len(lines))]
		_, many := capRuns(slices.Clone(body))
		_, big := cutJSON(slices.Clone(body))
		if many || big {
			cut = true
		} else {
			out = append(out, lines[i:end+1]...)
		}
		i = end
	}
	return out, cut
}

// cutJSON removes JSON that holds an array of more than maxListed items.
func cutJSON(lines []string) ([]string, bool) {
	drop := make([]bool, len(lines))
	cut := false
	for i := 0; i < len(lines); i++ {
		t := strings.TrimSpace(lines[i])
		if !strings.HasPrefix(t, "{") && !strings.HasPrefix(t, "[") {
			continue
		}
		for j := i; j < len(lines) && j < i+2000; j++ {
			e := strings.TrimSpace(lines[j])
			if !strings.HasSuffix(e, "}") && !strings.HasSuffix(e, "]") {
				continue
			}
			var v any
			if json.Unmarshal([]byte(strings.Join(lines[i:j+1], "\n")), &v) != nil {
				continue
			}
			if jsonItems(v) > maxListed {
				for k := i; k <= j; k++ {
					drop[k] = true
				}
				cut = true
			}
			i = j
			break
		}
	}
	return keep(lines, drop), cut
}

// jsonItems is the length of a JSON array, or of the longest array an
// object holds.
func jsonItems(v any) int {
	switch x := v.(type) {
	case []any:
		return len(x)
	case map[string]any:
		n := 0
		for _, e := range x {
			n = max(n, jsonItems(e))
		}
		return n
	}
	return 0
}

// A run is the lines that are items of one list: siblings at one depth
// (bullets or numbers that follow a plain line are its sub-points), each with
// the deeper lines under it. A blank line ends every run, unless a list line
// follows it; a heading or a fence ends them too.
type runLine struct {
	run    int // the run it is an item of
	parent int // the line it is under, or -1
}

// capRuns keeps the first maxListed records of each run (and the lines under
// them); it reports whether it cut any.
func capRuns(lines []string) ([]string, bool) {
	info := runsOf(lines)
	items := map[int][]int{}
	for i, l := range info {
		if l.run >= 0 {
			items[l.run] = append(items[l.run], i)
		}
	}
	drop := make([]bool, len(lines))
	for _, idx := range items {
		long := len(idx) > maxFields
		labels := map[string]bool{}
		n := 0
		for k, i := range idx {
			if isRecord(lines[i], long, labels) {
				n++
			}
			if n > maxListed {
				for _, j := range idx[k:] {
					drop[j] = true
				}
				break
			}
		}
	}
	cut := false
	for i, l := range info { // a line under a dropped one goes with it
		if l.parent >= 0 && drop[l.parent] {
			drop[i] = true
		}
		cut = cut || drop[i]
	}
	return keep(lines, drop), cut
}

// runsOf works out each line's run and parent; blank, heading and fence
// lines are in no run (-1).
func runsOf(lines []string) []runLine {
	out := make([]runLine, len(lines))
	type open struct{ depth, run, line int }
	var stack []open
	depth := make([]int, len(lines))
	from := 0 // lines since the runs last ended
	runs := 0
	for i, l := range lines {
		out[i] = runLine{run: -1, parent: -1}
		if strings.TrimSpace(l) == "" {
			if !nextIsList(lines[i+1:]) {
				stack, from = nil, i+1
			}
			continue
		}
		if headingRe.MatchString(l) || fenceRe.MatchString(l) {
			stack, from = nil, i+1
			continue
		}
		depth[i] = depthOf(lines, depth, from, i)
		for len(stack) > 0 && stack[len(stack)-1].depth > depth[i] {
			stack = stack[:len(stack)-1]
		}
		if len(stack) > 0 && stack[len(stack)-1].depth == depth[i] {
			stack[len(stack)-1].line = i
		} else {
			parent := -1
			if len(stack) > 0 {
				parent = stack[len(stack)-1].line
			}
			stack = append(stack, open{depth[i], runs, i})
			out[i].parent = parent
			runs++
			out[i] = runLine{run: stack[len(stack)-1].run, parent: parent}
			continue
		}
		top := stack[len(stack)-1]
		parent := -1
		if len(stack) > 1 {
			parent = stack[len(stack)-2].line
		}
		out[i] = runLine{run: top.run, parent: parent}
	}
	return out
}

// depthOf is twice a line's indent; a list line that follows a plain line at
// its indent is one deeper (its sub-points), and later list lines at that
// indent stay with it.
func depthOf(lines []string, depth []int, from, i int) int {
	ind := indentOf(lines[i])
	if !listLineRe.MatchString(lines[i]) {
		return 2 * ind
	}
	for j := i - 1; j >= from; j-- {
		if strings.TrimSpace(lines[j]) == "" {
			continue
		}
		if p := indentOf(lines[j]); p < ind {
			break
		} else if p == ind {
			if listLineRe.MatchString(lines[j]) {
				return depth[j]
			}
			return 2*ind + 1
		}
	}
	return 2 * ind
}

func indentOf(line string) int {
	n := 0
	for _, r := range line {
		switch r {
		case ' ':
			n++
		case '\t':
			n += 4
		default:
			return n
		}
	}
	return n
}

func nextIsList(rest []string) bool {
	for _, l := range rest {
		if strings.TrimSpace(l) != "" {
			return listLineRe.MatchString(l)
		}
	}
	return false
}

// isRecord reports a line that counts as a record of its run: not a
// "Label: value" field of one record (a label without a number, said once,
// in a run of at most maxFields lines), and not a long sentence of prose.
func isRecord(line string, long bool, labels map[string]bool) bool {
	if m := fieldRe.FindStringSubmatch(line); m != nil && !long {
		label := strings.ToLower(strings.TrimSpace(m[1]))
		if !labels[label] {
			labels[label] = true
			return false
		}
	}
	if listLineRe.MatchString(line) {
		return true
	}
	t := strings.TrimSpace(line)
	return utf8.RuneCountInString(t) <= 120 || !sentenceEnd.MatchString(t)
}

// capLabels cuts the answer before the line that names an 11th candidate.
func capLabels(lines []string) ([]string, bool) {
	seen := map[int]bool{}
	for i, l := range lines {
		for _, n := range labelsIn(l) {
			seen[n] = true
		}
		if len(seen) > maxListed {
			return lines[:i], true
		}
	}
	return lines, false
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
