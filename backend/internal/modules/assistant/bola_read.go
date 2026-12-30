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
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// ReadAsk is who a chat question may be about, for Reader to look up.
type ReadAsk struct {
	Question string
	Names    []string // runs of its words that may be someone's whole name (NameRuns)
	Labelled []string // the candidates it names by label ("Candidate 3"), in order
	OnPage   string   // the candidate whose page is open in HyPlug ("": none)
	Referred []string // the remembered candidates the question points at, the one meant first (1.241.0)
	// ReferredUnlessNamed: Referred only when nobody is named by label or name ("notice period?").
	ReferredUnlessNamed bool
	Document            string // a CV dropped on Bola, read for DocumentOf instead of their newest ("": none)
	DocumentOf          string // whose CV Document is
	Editing             string // the formatted CV of OnPage open in the CV editor ("": none, 1.268.0)
	// Called is the name the question calls its one candidate by (CalledIn,
	// 1.283.0), maybe a first name alone; Near who it may well be then: the
	// one whose page is open, and those the chat is about.
	Called, Near []string
}

// Read is what Bola read of the candidates a question is about.
type Read struct {
	People []ReadPerson
	OnPage string            // the candidate open on the recruiter's screen, when read
	Named  bool              // someone was read as the question names them (by name or label)
	Job    *Job              // the open job the question names (nil: none)
	NoCV   bool              // the recruiter may not read CVs: profiles only
	Names  map[string]string // candidate id → name: only to take the names out
	// Who the question means (1.241.0), of those read: "her" (Meant, and Also
	// when it may mean another one read), "them" (Plural) and "the one I
	// dropped" (Dropped, when not Meant); each Why is whyScreen, whyChat or
	// whyDropped. MeantWeak: Meant only as the question asks about someone
	// ("notice period?"), with no word pointing at them.
	Meant, MeantWhy, Also, AlsoWhy string
	Plural                         []string
	Dropped                        string
	MeantWeak                      bool
	Called                         string    // the one candidate ReadAsk.Called is ("": none, or several)
	Editing                        *EditedCV // the CV open in the editor beside the chat (nil: none)
}

// about are the candidates the question asks about, of those read: the one
// meant ("her salary?"), else those meant ("their"), else all.
func (r *Read) about() []string {
	switch {
	case r == nil:
		return nil
	case len(r.Plural) > 0:
		return r.Plural
	case r.Meant != "" && !r.Named:
		return []string{r.Meant}
	}
	ids := make([]string, 0, len(r.People))
	for _, p := range r.People {
		ids = append(ids, p.Candidate.ID)
	}
	return ids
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

var labelRe = regexp.MustCompile(`(?i)\b(candidate|contact)\s+(\d{1,3})\b`)

// LabelledIn are the candidates the question names by the chat's labels, in order.
func LabelledIn(question string, labels Labels) []string {
	return labelledIn(question, labels, "candidate")
}

// contactsIn are the clients' contacts it names by them.
func contactsIn(question string, labels Labels) []string {
	return labelledIn(question, labels, ScreenContact)
}

func labelledIn(question string, labels Labels, kind string) []string {
	var out []string
	for _, m := range labelRe.FindAllStringSubmatch(question, -1) {
		n, err := strconv.Atoi(m[2])
		if err != nil || !strings.EqualFold(m[1], kind) || n < 1 || n > len(labels) {
			continue
		}
		if id := labels[n-1]; !slices.Contains(out, id) && isKind(id, ScreenContact) == (kind == ScreenContact) {
			out = append(out, id)
		}
	}
	return out
}

// NameRuns are the runs of two to six of the question's words that may be
// someone's whole name, as written ("is mei ling tan good?" holds "mei ling
// tan"), and each with its surname moved, as a name is often said surname
// first ("tan mei ling"): the database matches them ignoring case and accents.
// "Mei Tans" may be Mei Tan's, typed without the apostrophe.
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
	add := func(names []string) {
		for _, s := range names {
			if !slices.Contains(out, s) {
				out = append(out, s)
			}
		}
	}
	for n := 2; n <= nameRunMax; n++ {
		for i := 0; i+n <= len(ws); i++ {
			run := ws[i : i+n]
			add(surnameMoved(run))
			if last := strings.TrimSuffix(run[n-1], "s"); last != run[n-1] && utf8.RuneCountInString(last) > 1 {
				add(surnameMoved(append(slices.Clone(run[:n-1]), last)))
			}
		}
	}
	return out
}

// surnameMoved is a name as it may be kept: its words as they stand, then
// "tan mei ling" as "mei ling tan" and "mei ling tan" as "tan mei ling".
func surnameMoved(ws []string) []string {
	n := len(ws)
	out := []string{strings.Join(ws, " ")}
	for _, run := range [][]string{slices.Concat(ws[1:], ws[:1]), slices.Concat(ws[n-1:], ws[:n-1])} {
		if s := strings.Join(run, " "); !slices.Contains(out, s) {
			out = append(out, s)
		}
	}
	return out
}

// thisOne are words for the candidate open on the recruiter's screen ("is
// she a fit?", "this candidate's gaps", "calon ini sesuai?"): a pronoun
// (pronounRe) or words pointing at one (screenOneRe).
var (
	pronounRe   = `he|she|him|her|his|hers|dia|beliau`
	screenOneRe = `(this|that|the)\s+(candidate|person|profile|cv|resume|guy|lady|one)|calon\s+ini`
	thisOne     = regexp.MustCompile(`(?i)\b(` + pronounRe + `|` + screenOneRe + `)\b`)
)

// aboutAPerson are words that ask about one person ("summarise the
// experience", "any gaps?"), and forOthers words that ask about others.
var (
	aboutAPerson = regexp.MustCompile(`(?i)\b(fit|fits|suitable|sesuai|strengths?|weakness(es)?|gaps?|experience|pengalaman|skills?|background|summar(y|ise|ize)|notice|cv|resume|profile|tell me about)\b`)
	forOthers    = regexp.MustCompile(`(?i)\b(who|whom|which|anyone|anybody|siapa|candidates)\b`)
)

// AboutThisOne reports a question pointing at the candidate open on screen.
func AboutThisOne(question string) bool { return thisOne.MatchString(question) }

// OnPageAsked reports a question that may be about the candidate open on
// screen, so they are read: one that points at them, or asks about a person
// and not about others ("how many jobs are open?" and "who fits the
// auditor job?" are not about them).
func OnPageAsked(question string) bool {
	return AboutThisOne(question) || aboutAPerson.MatchString(question) && !forOthers.MatchString(question)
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

// whyWords say why a candidate is the one meant.
var whyWords = map[string]string{
	whyScreen: "open on the recruiter's screen", whyChat: "the candidate this chat is about", whyDropped: "the one the recruiter dropped on Bola",
}

// meantText says who the question's "her" or "them" means, of those read.
func meantText(r *Read, labels Labels) string {
	var b strings.Builder
	onPageOnly := r.Meant == r.OnPage && r.Also == "" && r.MeantWhy == whyScreen
	if r.Meant != "" && !onPageOnly {
		fmt.Fprintf(&b, "\n%s is who \"this candidate\", \"him\" or \"her\" means (%s).", labels.of(r.Meant), whyWords[r.MeantWhy])
	}
	if r.Dropped != "" && r.Dropped != r.Meant {
		fmt.Fprintf(&b, "\n%s is who \"the one I dropped\" means (%s).", labels.of(r.Dropped), whyWords[whyDropped])
	}
	if r.Also != "" {
		fmt.Fprintf(&b, "\n%s is also read (%s): if the question plainly follows on from them, answer about them, and say which candidate you mean.", labels.of(r.Also), whyWords[r.AlsoWhy])
	}
	switch {
	case len(r.Plural) > 0:
		parts := make([]string, len(r.Plural))
		for i, id := range r.Plural {
			parts[i] = labels.of(id)
		}
		fmt.Fprintf(&b, "\n\"Them\", \"both\" or \"which one\" means %s (who this chat is about).", joinAnd(parts))
	case r.OnPage != "" && (r.Meant == "" || onPageOnly):
		fmt.Fprintf(&b, "\n%s is the candidate open on the recruiter's screen: \"this candidate\", \"him\" or \"her\" means them.", labels.of(r.OnPage))
	case r.OnPage != "" && r.OnPage != r.Meant && r.OnPage != r.Also:
		fmt.Fprintf(&b, "\n%s is the candidate open on the recruiter's screen.", labels.of(r.OnPage))
	}
	return b.String()
}

// joinAnd is "a, b and c".
func joinAnd(parts []string) string {
	if len(parts) < 2 {
		return strings.Join(parts, "")
	}
	return strings.Join(parts[:len(parts)-1], ", ") + " and " + parts[len(parts)-1]
}

// readSections is what the AI sees of the candidates read (none: nothing).
func readSections(r *Read, labels Labels, text catchUpText) []Section {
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
	b.WriteString(meantText(r, labels))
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
	out = append(out, editingSections(r, labels)...)
	if r.Job != nil {
		for _, s := range JobSections(*r.Job) {
			out = append(out, Section{Title: "The job asked about: " + s.Title, Text: text.row(s.Text, maxDescription)})
		}
	}
	return out
}
