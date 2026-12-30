package assistant

// Bola reads HyPlug (1.215.0): what the AI sees of the recruiter's own work
// when they ask in the chat, as pure functions. Their Today list, their open
// jobs with where the candidates are, the candidates on them and the clients
// the jobs are for. Candidates are never named to the AI: each is "Candidate
// n", the same n all through the chat (the answer keeps the label and HyPlug
// shows the name to the reader); no contact details, salary or amounts.

import (
	"cmp"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Desk is the recruiter's work that Bola reads, as they may see it.
type Desk struct {
	Today   []ToDo
	Jobs    []DeskJob
	Apps    []DeskApp         // candidates on those jobs, still in the running
	Names   map[string]string // candidate id → name: only to take the names out
	Named   []string          // those a task, a note or the page open names besides (1.301.0)
	Hidden  map[string]string // and those of them the recruiter may not see: never told who, to the reader neither
	As      asWritten         // how what was typed and written has their names, where it is not as they are saved (1.306.1)
	Clients []string          // the clients this and the chat's earlier questions may name: their names stay whole (1.301.0)
	NotRead []string          // what they may not see ("the Today list"), so nothing is known of it
	Found   *Found            // the candidates found for a job the question asks about (1.217.0); nil: none asked
	Read    *Read             // the candidates the question is about, read in full (1.220.0); nil: none
	Screen  *OnScreen         // the job, company or contact open on screen (1.224.0); nil: none
	JobsFor *JobsFor          // the jobs to match the one candidate read against (1.225.0); nil: not asked
	PitchTo *PitchTo          // the companies the one candidate read can be pitched to (1.283.0); nil: not asked
}

// written is what people wrote that the desk holds, for the names in it.
func (d Desk) written() []string {
	var out []string
	for _, t := range d.Today {
		out = append(out, t.Text, t.Why)
	}
	var jobs []*Job
	if s := d.Screen; s != nil {
		out, jobs = append(out, deref(s.About)), append(jobs, s.Job)
	}
	if d.Read != nil {
		jobs = append(jobs, d.Read.Job)
	}
	if d.JobsFor != nil {
		for i := range d.JobsFor.Jobs {
			jobs = append(jobs, &d.JobsFor.Jobs[i].Job)
		}
	}
	for _, j := range jobs {
		if j != nil {
			out = append(out, clipRunes(deref(j.Description), maxDescription))
		}
	}
	return out
}

// ToDo is one row of the Today list.
type ToDo struct {
	Kind, Text, Why string // Text and Why may hold candidates' names: taken out here
	Due             *time.Time
	CandidateIDs    []string // the candidates it names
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
	deskPeopleMax = 400 // labels kept through a chat; past it they start again
	labelsMax     = 700 // and with those of the people looked up for one question (1.301.0; the database keeps no more)
)

// DeskTitle is the first of Bola's sections (the AI is told what they are).
// The AI worker looks for it by name (bola_actions.DESK_TITLE): Bola offers
// actions only beside it, where today's date is given (1.232.0).
const DeskTitle = "The recruiter's HyPlug: their Today list"

// Labels is who "Candidate n" is in a chat: the n-th id, a candidate's or
// (1.301.0, "Contact n") a client's contact's. Kept with each answer (ids
// only, never names), so the labels stay the same all through the chat and
// the reader sees names.
type Labels []string

// of is the person's label, or "a candidate" ("a contact") when they have none.
func (l Labels) of(id string) string {
	if i := slices.Index(l, id); i >= 0 {
		return l.at(i)
	}
	return unlabelled(id)
}

// at is the label of the i-th person of a chat (from 0).
func (l Labels) at(i int) string {
	if isKind(l[i], ScreenContact) {
		return fmt.Sprintf("Contact %d", i+1)
	}
	return fmt.Sprintf("Candidate %d", i+1)
}

// unlabelled is what a person without a label is called.
func unlabelled(id string) string {
	if isKind(id, ScreenContact) {
		return "a contact"
	}
	return "a candidate"
}

// labelsFor is the chat's labels after the desk: the earlier ones kept and
// the candidates the desk writes out added; when that would pass
// deskPeopleMax they start again from the desk's own (at most deskPeopleMax:
// any more are "a candidate").
func labelsFor(known Labels, ids []string) Labels {
	add := func(l Labels, limit int) Labels {
		for _, id := range ids {
			if id != "" && len(l) < limit && !slices.Contains(l, id) {
				l = append(l, id)
			}
		}
		return l
	}
	if labels := add(slices.Clone(known), deskPeopleMax+1); len(labels) <= deskPeopleMax {
		return labels
	}
	return add(nil, deskPeopleMax)
}

// Restarted reports labels that started again: the earlier ones no longer
// mean the same candidates, so the chat's earlier turns are left out.
func Restarted(known, labels Labels) bool {
	return len(labels) < len(known) || !slices.Equal(labels[:len(known)], known)
}

// stageRank is how far along a stage is, for the candidates a job lists
// first: an offer and interviews before the applicants, the placed last.
func stageRank(stage string) int {
	return slices.Index([]string{"placed", "applied", "screening", "submitted", "interview", "offer"}, stage)
}

// listed is each job's candidates as written out: the furthest along first
// (then who moved last), at most deskPerJob of them.
func listed(apps []DeskApp) map[string][]DeskApp {
	byJob := map[string][]DeskApp{}
	for _, a := range apps {
		byJob[a.JobID] = append(byJob[a.JobID], a)
	}
	for id, list := range byJob {
		slices.SortStableFunc(list, func(x, y DeskApp) int {
			if c := cmp.Compare(stageRank(y.Stage), stageRank(x.Stage)); c != 0 {
				return c
			}
			return y.Since.Compare(x.Since)
		})
		byJob[id] = list
	}
	return byJob
}

// DeskSections is what the AI sees of the desk, and the chat's labels after
// it (the earlier ones kept, the candidates it writes out added).
func DeskSections(d Desk, known Labels, now time.Time, zone *time.Location) ([]Section, Labels) {
	notRead := func(what string) bool { return slices.Contains(d.NotRead, what) }
	byJob := listed(d.Apps)
	jobs := d.Jobs[:min(len(d.Jobs), deskJobs)]
	var shown []string // who is written out: the Today list's candidates, then each job's listed ones
	for _, t := range d.Today {
		shown = append(shown, t.CandidateIDs...)
	}
	if !notRead("candidates") {
		for _, j := range jobs {
			for _, a := range byJob[j.ID][:min(len(byJob[j.ID]), deskPerJob)] {
				shown = append(shown, a.CandidateID)
			}
		}
	}
	shown = append(shown, foundIDs(d.Found)...)
	shown = append(shown, readIDs(d.Read)...)
	shown = append(shown, screenIDs(d.Screen)...)
	shown = append(shown, d.Named...)
	labels := labelsFor(known, shown)
	text := deskText(d, labels)
	day := func(t time.Time) string { return t.In(zone).Format("Mon 2 Jan 2006") }
	var out []Section

	var b strings.Builder
	fmt.Fprintf(&b, "Today is %s.\n", day(now))
	switch {
	case notRead("today"):
		b.WriteString(catchUpNotRead)
	case len(d.Today) == 0:
		b.WriteString("Nothing on the list: nothing needs them today.")
	}
	for _, t := range d.Today {
		line := "- " + text.row(t.Text, 300)
		if w := strings.TrimSpace(t.Why); w != "" {
			line += " (" + text.row(w, 200) + ")"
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
	clients := map[string][]string{}
	var clientOrder []string
	for _, j := range jobs {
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
				parts = append(parts, fmt.Sprintf("%s (%s since %s)", labels.of(a.CandidateID), stageWords[a.Stage], day(a.Since)))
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

	if f := foundSection(d.Found, labels, text, day); f != nil {
		out = append(out, *f)
	}
	out = append(out, readSections(d.Read, labels, text)...)
	out = append(out, jobsForSection(d.JobsFor, labels, text)...)
	out = append(out, pitchToSection(d.PitchTo, labels, day)...)
	out = append(out, screenSections(d.Screen, labels, text, day)...)
	if len(clientOrder) > 0 {
		b.Reset()
		for _, c := range clientOrder {
			fmt.Fprintf(&b, "- %s: %d open (%s)\n", c, len(clients[c]), strings.Join(clients[c], ", "))
		}
		out = append(out, Section{Title: "The clients of those jobs", Text: strings.TrimSpace(b.String())})
	}
	return out, labels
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
