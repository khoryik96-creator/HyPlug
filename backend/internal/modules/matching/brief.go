package matching

// A job's brief (1.308.0): the calls with the client chosen for the job, in
// which they said what it asks for, read beside its description by the AI,
// by meaning and by words. Which lines of a call's notes are read for what:
// brief_lines.go.

import (
	"slices"
	"strings"
	"unicode/utf8"
)

// BriefHeading is the line a job's brief stands under, for the AI and for the
// meaning model alike (the contracts name it; the AI worker looks for it).
const BriefHeading = "Job brief from calls with the client"

// BriefCall is a call a job uses as its brief.
type BriefCall struct {
	When string // what it was, and its day: "Client meeting, 29 December 2026"
	Said string // its notes without contact details, pay and fees: they tell whether the brief changed
	Text string // the same without anyone's name: what is read
}

// Brief is what is read of a job's brief (ReadBrief; nothing without one).
type Brief struct {
	text  string   // for the AI, under its heading
	needs []string // what the job asks for, one thing a line: looked for by meaning and by words
	key   string   // tells whether it changed
}

const (
	maxBriefText  = 5000 // characters of a job's calls the AI reads, shared among them
	maxBriefNeeds = 20   // lines of them looked for by meaning and by words
	maxBriefNeed  = 300  // characters of such a line
)

// ReadBrief reads the calls (newest first) that are the brief of a job with
// this title. The key goes by the calls' own words, for what is read of
// them: whom HyPlug can name in a call, and so hides, changes with every
// candidate added, and changes nothing about the job.
func ReadBrief(j Job, calls []BriefCall) Brief {
	var when, texts, said []string
	notes := make([][]briefPart, len(calls))
	for i, c := range calls {
		notes[i] = briefParts(c.Text)
		if w := briefWords(notes[i]); w != "" {
			when, texts = append(when, c.When), append(texts, w)
			said = append(said, briefWords(briefParts(c.Said)))
		}
	}
	if len(texts) == 0 {
		return Brief{}
	}
	b := Brief{text: BriefHeading + " (newest first):", needs: briefNeeds(j, notes), key: Hash(strings.Join(said, "\x00"))}
	room := shares(texts, maxBriefText)
	for i, w := range texts {
		b.text += "\n\n[" + when[i] + "]\n" + clip(w, room[i])
	}
	return b
}

// briefWords is what the AI reads of a call's notes: every part but those
// that say nothing about who fits ("" for none).
func briefWords(notes []briefPart) string {
	var b strings.Builder
	for _, p := range notes {
		if p.use() == briefForNobody {
			continue
		}
		if b.Len() > 0 {
			b.WriteByte('\n')
		}
		switch {
		case p.heading == "":
			b.WriteString(strings.Join(p.lines, "\n"))
		case len(p.lines) == 1:
			b.WriteString(p.heading + ": " + p.lines[0])
		default:
			b.WriteString(p.heading + ":\n- " + strings.Join(p.lines, "\n- "))
		}
	}
	return b.String()
}

// shares parts most characters among texts: a short one has all it needs,
// the longer ones the same each.
func shares(texts []string, most int) []int {
	order, long := make([]int, len(texts)), make([]int, len(texts))
	for i, t := range texts {
		order[i], long[i] = i, utf8.RuneCountInString(t)
	}
	slices.SortStableFunc(order, func(a, b int) int { return long[a] - long[b] })
	out := make([]int, len(texts))
	for i, at := range order {
		out[at] = min(long[at], most/(len(texts)-i))
		most -= out[at]
	}
	return out
}

// briefNeeds are the lines of a job's calls that say what it asks for, one
// thing a line, the newest call's first. What the client said of another
// role is not this job's, when they spoke of this one too.
func briefNeeds(j Job, calls [][]briefPart) []string {
	roles := rolesIn(j, calls)
	var out []string
	seen := map[string]bool{}
	listing := false // the last one is a list of tools or qualifications ("SAP, ACCA")
	add := func(said string) {
		words := len(strings.Fields(said))
		if words == 0 || seen[strings.ToLower(said)] {
			return
		}
		seen[strings.ToLower(said)] = true
		few := words < briefFewWords
		if few && listing && len(strings.Fields(out[len(out)-1])) < briefListWords {
			out[len(out)-1] += ", " + said
			return
		}
		out, listing = append(out, clip(said, maxBriefNeed)), few
	}
	for _, p := range slices.Concat(calls...) {
		use := p.use()
		if use < briefMaybeNeed || roles.another(p.heading) {
			continue
		}
		for _, line := range p.lines {
			if roles.another(roleOf(line)) {
				continue
			}
			for _, s := range briefSentences(line) {
				if use == briefNeed || !briefArrangement.MatchString(s) {
					add(withoutMarks(s))
				}
			}
		}
	}
	return out[:min(len(out), maxBriefNeeds)]
}
