package assistant

// Bola reads a candidate (1.220.0): "is Dana Lim a fit for the DevOps
// role?", "what are Candidate 3's gaps?", or "is this candidate any good?"
// with their page open in HyPlug. The candidates a question names by their
// whole name or by their label, and the one open on the recruiter's screen,
// are read as the recruiter may see them: profile, work history, education
// and the newest CV's text (with documents:read), each as "Candidate n",
// without names, contact details or pay; with the open job the question
// names, to weigh them against.

import (
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// ReadAsk is who a chat question may be about, for Reader to look up.
type ReadAsk struct {
	Question string
	Names    []string // runs of its words that may be someone's whole name (NameRuns)
	Labelled []string // the candidates it names by label ("Candidate 3"), in order
	OnPage   string   // the candidate whose page is open in HyPlug ("": none)
}

// Read is what Bola read of the candidates a question is about.
type Read struct {
	People []ReadPerson
	OnPage string            // the candidate open on the recruiter's screen, when read
	Job    *Job              // the open job the question names (nil: none)
	NoCV   bool              // the recruiter may not read CVs: profiles only
	Names  map[string]string // candidate id → name: only to take the names out
}

// ReadPerson is one candidate read.
type ReadPerson struct {
	Candidate Candidate
	CVText    string // their newest CV's text ("": none, or not read)
}

// Limits on what Bola reads of candidates.
const (
	ReadPeople = 3     // candidates read for one question
	readCVAll  = 24000 // characters of CV text in all, shared between them
	nameRunMax = 6     // words in a whole name ("Siti Nur Aisyah binti Ahmad Zaki")
	nameWords  = 120   // the question's words looked at for names
)

// ReadTitle heads what the AI sees of the candidates read.
const ReadTitle = "Candidates the recruiter asks about, from HyPlug"

var labelRe = regexp.MustCompile(`(?i)\bcandidate\s+(\d{1,3})\b`)

// LabelledIn is who the question names by the chat's labels, in order.
func LabelledIn(question string, labels Labels) []string {
	var out []string
	for _, m := range labelRe.FindAllStringSubmatch(question, -1) {
		n, err := strconv.Atoi(m[1])
		if err != nil || n < 1 || n > len(labels) || slices.Contains(out, labels[n-1]) {
			continue
		}
		out = append(out, labels[n-1])
	}
	return out
}

// NameRuns are the runs of two to six of the question's words that may be
// someone's whole name, as written ("is ho kheng yee good?" holds "ho kheng
// yee"); the database matches them ignoring case and accents.
func NameRuns(question string) []string {
	var ws []string
	for _, f := range strings.Fields(question) {
		w := strings.TrimFunc(f, func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsMark(r) })
		w = strings.TrimSuffix(strings.TrimSuffix(w, "'s"), "’s")
		if w == "" {
			continue
		}
		ws = append(ws, w)
	}
	ws = ws[:min(len(ws), nameWords)]
	var out []string
	for n := 2; n <= nameRunMax; n++ {
		for i := 0; i+n <= len(ws); i++ {
			if run := strings.Join(ws[i:i+n], " "); !slices.Contains(out, run) {
				out = append(out, run)
			}
		}
	}
	return out
}

// readIDs are the candidates read, for their labels.
func readIDs(r *Read) []string {
	if r == nil {
		return nil
	}
	out := make([]string, len(r.People))
	for i, p := range r.People {
		out[i] = p.Candidate.ID
	}
	return out
}

// readSections is what the AI sees of the candidates read (none: nothing).
func readSections(r *Read, labels Labels) []Section {
	if r == nil || len(r.People) == 0 {
		return nil
	}
	var b strings.Builder
	parts := make([]string, len(r.People))
	for i, p := range r.People {
		parts[i] = labels.of(p.Candidate.ID)
	}
	fmt.Fprintf(&b, "Read for this question: %s (their profile, work history, education", strings.Join(parts, ", "))
	if r.NoCV {
		b.WriteString("; not their CVs: the recruiter may not read CVs")
	} else {
		b.WriteString(" and their newest CV's text")
	}
	b.WriteString("). Answer about them by these labels.")
	if r.OnPage != "" {
		fmt.Fprintf(&b, "\n%s is the candidate open on the recruiter's screen: \"this candidate\", \"him\" or \"her\" means them.", labels.of(r.OnPage))
	}
	if r.Job != nil {
		b.WriteString("\nThe open job the question names follows: weigh them against it.")
	}
	out := []Section{{Title: ReadTitle, Text: b.String()}}
	cvMax := readCVAll / len(r.People)
	for _, p := range r.People {
		label := labels.of(p.Candidate.ID)
		for _, s := range candidateSectionsAs(p.Candidate, p.CVText, label, cvMax) {
			// No money at all in the chat, as on a page Owl reads: an amount in a CV may be what they earn or ask.
			out = append(out, Section{Title: label + ": " + s.Title, Text: redact.WithoutMoney(s.Text)})
		}
	}
	if r.Job != nil {
		for _, s := range JobSections(*r.Job) {
			out = append(out, Section{Title: "The job asked about: " + s.Title, Text: s.Text})
		}
	}
	return out
}
