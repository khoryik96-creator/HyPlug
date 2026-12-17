package assistant

// Bola reads HyPlug (1.215.0): what the AI sees of the recruiter's own work
// when they ask in the chat, as pure functions. Their Today list, their open
// jobs with where the candidates are, the candidates on them and the clients
// the jobs are for. Candidates are never named to the AI: each is "Candidate
// n", the same n all through the chat (the answer keeps the label and HyPlug
// shows the name to the reader); no contact details, salary or amounts.

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// Desk is the recruiter's work that Bola reads, as they may see it.
type Desk struct {
	Today   []ToDo
	Jobs    []DeskJob
	Apps    []DeskApp         // candidates on those jobs, still in the running
	Names   map[string]string // candidate id → name: only to take the names out
	NotRead []string          // what they may not see ("the Today list"), so nothing is known of it
}

// ToDo is one row of the Today list.
type ToDo struct {
	Kind, Text, Why string // Text may hold a candidate's name: taken out here
	Due             *time.Time
	CandidateID     string
}

// DeskJob is one of the recruiter's open jobs and where its candidates are.
type DeskJob struct {
	ID, Title, Company string
	Opened             time.Time
	Counts             map[string]int // stage → candidates there
	LastMoved          *time.Time
}

// DeskApp is a candidate on one of the jobs.
type DeskApp struct {
	CandidateID, JobID, Stage string
	Since                     time.Time
}

// Limits on what Bola reads, so a busy desk stays a short read.
const (
	deskJobs      = 30
	deskPerJob    = 12
	deskPeopleMax = 300 // labels kept through a chat; past it they start again
)

// DeskTitle is the first of Bola's sections (the AI is told what they are).
const DeskTitle = "The recruiter's HyPlug: their Today list"

// Labels is who "Candidate n" is in a chat: the n-th candidate id. Kept with
// each answer (ids only, never names), so the labels stay the same all
// through the chat and the reader sees names.
type Labels []string

// label is the candidate's label, given the next one when new.
func (l *Labels) label(id string) string {
	i := slices.Index(*l, id)
	if i < 0 {
		*l = append(*l, id)
		i = len(*l) - 1
	}
	return labelAt(i)
}

// labelAt is the label of the i-th candidate of a chat (from 0).
func labelAt(i int) string { return fmt.Sprintf("Candidate %d", i+1) }

// DeskSections is what the AI sees of the desk, and the chat's labels after
// it (the earlier ones kept, new candidates added).
func DeskSections(d Desk, known Labels, now time.Time, zone *time.Location) ([]Section, Labels) {
	labels := slices.Clone(known)
	if len(labels) > deskPeopleMax {
		labels = nil
	}
	for _, t := range d.Today {
		if t.CandidateID != "" {
			labels.label(t.CandidateID)
		}
	}
	for _, a := range d.Apps {
		labels.label(a.CandidateID)
	}
	text := deskText(d, labels)
	day := func(t time.Time) string { return t.In(zone).Format("Mon 2 Jan 2006") }
	var out []Section
	notRead := func(what string) bool { return slices.Contains(d.NotRead, what) }

	var b strings.Builder
	fmt.Fprintf(&b, "Today is %s.\n", day(now))
	switch {
	case notRead("today"):
		b.WriteString(catchUpNotRead)
	case len(d.Today) == 0:
		b.WriteString("Nothing on the list: nothing needs them today.")
	}
	for _, t := range d.Today {
		line := "- " + text.clean(t.Text, 300)
		if w := strings.TrimSpace(t.Why); w != "" {
			line += " (" + text.clean(w, 200) + ")"
		}
		if t.Due != nil {
			line += "; due " + day(*t.Due)
		}
		b.WriteString(line + "\n")
	}
	out = append(out, Section{Title: DeskTitle, Text: strings.TrimSpace(b.String())})

	b.Reset()
	if notRead("jobs") {
		b.WriteString(catchUpNotRead)
	} else if len(d.Jobs) == 0 {
		b.WriteString("No open jobs.")
	}
	byJob := map[string][]DeskApp{}
	for _, a := range d.Apps {
		byJob[a.JobID] = append(byJob[a.JobID], a)
	}
	clients := map[string][]string{}
	var clientOrder []string
	for _, j := range d.Jobs[:min(len(d.Jobs), deskJobs)] {
		company := strings.TrimSpace(j.Company)
		fmt.Fprintf(&b, "- %s at %s: open since %s", strings.TrimSpace(j.Title), orUnknown(company), day(j.Opened))
		if counts := stageCounts(j.Counts); counts != "" {
			b.WriteString("; " + counts)
		} else {
			b.WriteString("; no candidates yet")
		}
		if j.LastMoved != nil {
			b.WriteString("; last moved " + day(*j.LastMoved))
		}
		b.WriteString("\n")
		if apps := byJob[j.ID]; len(apps) > 0 && !notRead("candidates") {
			parts := make([]string, 0, len(apps))
			for _, a := range apps[:min(len(apps), deskPerJob)] {
				parts = append(parts, fmt.Sprintf("%s (%s since %s)", labels.label(a.CandidateID), stageWords[a.Stage], day(a.Since)))
			}
			if len(apps) > deskPerJob {
				parts = append(parts, fmt.Sprintf("and %d more", len(apps)-deskPerJob))
			}
			b.WriteString("  Candidates: " + strings.Join(parts, ", ") + "\n")
		}
		if company != "" {
			if _, ok := clients[company]; !ok {
				clientOrder = append(clientOrder, company)
			}
			clients[company] = append(clients[company], strings.TrimSpace(j.Title))
		}
	}
	if len(d.Jobs) > deskJobs {
		b.WriteString("(more open jobs, not listed here)\n")
	}
	out = append(out, Section{Title: "The recruiter's open jobs and their candidates", Text: strings.TrimSpace(b.String())})

	if len(clientOrder) > 0 {
		b.Reset()
		for _, c := range clientOrder {
			fmt.Fprintf(&b, "- %s: %d open (%s)\n", c, len(clients[c]), strings.Join(clients[c], ", "))
		}
		out = append(out, Section{Title: "The clients of those jobs", Text: strings.TrimSpace(b.String())})
	}
	return out, labels
}

// LabelNames takes the desk's candidates out of what the recruiter typed: each
// name as its label ("Draft a WhatsApp to Dana" → "… to Candidate 2").
func LabelNames(s string, d Desk, labels Labels) string {
	return deskText(d, labels).names(s)
}

// deskText cleans the desk's words as Catch me up does: names as labels, no
// contact details, amounts or numbers.
func deskText(d Desk, labels Labels) catchUpText {
	var t catchUpText
	for i, id := range labels {
		if name := strings.TrimSpace(d.Names[id]); name != "" {
			t.people = append(t.people, labelled{id: redact.IdentityOf(name, "", ""), label: labelAt(i)})
		}
	}
	return t.withShared()
}

// names takes only the names out (a question keeps its numbers: "the top 3").
func (c catchUpText) names(text string) string {
	for _, p := range c.people {
		text = redact.ScrubWith(text, redact.Identity{Full: p.id.Full}, p.label)
	}
	for _, p := range c.people {
		own := slices.DeleteFunc(slices.Clone(p.id.Names), func(w string) bool { return slices.Contains(c.shared, strings.ToLower(w)) })
		text = redact.ScrubWith(text, redact.Identity{Full: p.id.Full, Names: own}, p.label)
	}
	return text
}

// stageCounts is "Applied 3, Interview 1" in the stages' order.
func stageCounts(counts map[string]int) string {
	var parts []string
	for _, s := range []string{"applied", "screening", "submitted", "interview", "offer", "placed"} {
		if n := counts[s]; n > 0 {
			parts = append(parts, fmt.Sprintf("%s %d", stageWords[s], n))
		}
	}
	return strings.Join(parts, ", ")
}

func orUnknown(s string) string {
	if s == "" {
		return "an unknown client"
	}
	return s
}
