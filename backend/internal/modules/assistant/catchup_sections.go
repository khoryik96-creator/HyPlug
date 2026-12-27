package assistant

// What the AI sees for Catch me up: the record's history as text sections,
// each dated, with no names, contact details, salary or other amounts (the
// numbers in what people wrote are hidden, as call sorting hides them), and
// a job's candidates as "Candidate 1", "Candidate 2"...

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// stageWord is a stage as the AI reads it: the job's own stage when it was
// recorded (Shortlisted), else its kind's word.
func stageWord(stage string, step *string) string {
	if step != nil && strings.TrimSpace(*step) != "" {
		return *step
	}
	return stageWords[stage]
}

// stageWords are the stages as the AI reads them.
var stageWords = map[string]string{
	"applied": "Applied", "screening": "Screening", "submitted": "Submitted to the client", "interview": "Interview",
	"offer": "Offer", "placed": "Placed", "rejected": "Rejected", "withdrawn": "Withdrawn",
}

// noteWords are the kinds of note as the AI reads them.
var noteWords = map[string]string{
	"general": "Note", "screening": "Screening call", "interview": "Interview note", "call": "Call",
	"reference": "Reference check", "whatsapp": "WhatsApp messages", "bd_call": "Business development call",
	"update_call": "Update call", "internal_interview": "Internal interview", "client_meeting": "Client meeting",
}

// outcomeWords are how a call ended (its outcome, 1.195.0) as the AI reads it.
var outcomeWords = map[string]string{
	"interested": "interested", "not_now": "not now", "not_interested": "not interested",
	"call_back": "asked to be called back", "no_answer": "no answer", "voicemail": "voicemail left",
}

var recommendationWords = map[string]string{"strong_yes": "strong yes", "yes": "yes", "no": "no", "strong_no": "strong no"}

var interviewWords = map[string]string{"scheduled": "scheduled", "completed": "completed", "cancelled": "cancelled", "no_show": "the candidate did not come"}

// catchUpNotRead stands for a kind of history the recruiter may not see.
const catchUpNotRead = "(not read: the recruiter may not see these, so nothing is known of them)"

// catchUpText cleans what people wrote for the AI: no contact details, no
// names of the candidates it is about (each as its label), no salary or
// other amounts, and every number hidden.
type catchUpText struct {
	people []labelled
	shared []string // name words two of them have ("Tan"): no one in particular
}

type labelled struct {
	id    redact.Identity
	label string
}

func (c catchUpText) clean(text string, n int) string {
	// Contact details and links, salary and amounts, every number left; then
	// the names (a label may hold a number: "Candidate 2"): each whole name
	// first, then the words of a name only one of them has, then the words
	// two share, so "Siti Tan and Wei Tan" is never "Candidate 1 Candidate 2".
	text = redact.WithoutNumbers(redact.WithoutMoney(redact.Scrub(strings.TrimSpace(text), redact.Identity{})))
	for _, p := range c.people {
		text = redact.ScrubWith(text, redact.Identity{Full: p.id.Full}, p.label)
	}
	for _, p := range c.people {
		own := slices.DeleteFunc(slices.Clone(p.id.Names), func(w string) bool { return slices.Contains(c.shared, strings.ToLower(w)) })
		text = redact.ScrubWith(text, redact.Identity{Full: p.id.Full, Names: own}, p.label)
	}
	if len(c.shared) > 0 {
		text = redact.ScrubWith(text, redact.Identity{Names: c.sharedNames()}, "a candidate")
	}
	return clip(text, n)
}

// sharedNames are the name words two of them share, as their names write
// them.
func (c catchUpText) sharedNames() []string {
	var out []string
	for _, p := range c.people {
		for _, w := range p.id.Names {
			if slices.Contains(c.shared, strings.ToLower(w)) && !slices.Contains(out, w) {
				out = append(out, w)
			}
		}
	}
	return out
}

// withShared finds the name words more than one of them has.
func (c catchUpText) withShared() catchUpText {
	seen := map[string]int{}
	for _, p := range c.people {
		words := map[string]bool{}
		for _, w := range p.id.Names {
			words[strings.ToLower(w)] = true
		}
		for w := range words {
			seen[w]++
		}
	}
	for w, n := range seen {
		if n > 1 {
			c.shared = append(c.shared, w)
		}
	}
	slices.Sort(c.shared)
	return c
}

// CatchUpSections is what the AI sees for Catch me up: about the record (a
// candidate's profile or the job, never its description), today's date, and
// the history read, each part dated in the company's time zone. person is
// the candidate it is about (empty for a job).
func CatchUpSections(about Section, h History, person redact.Identity, now time.Time, zone *time.Location) []Section {
	h = Capped(h)
	who, text := catchUpPeople(h, person)
	today := Section{Title: "Today", Text: now.In(zoneOr(zone)).Format("2 Jan 2006")}
	return append([]Section{about, today}, historySections(h, who, text, now, zone)...)
}

// historySections is a record's history (Capped) as text, one section for
// each kind: who says who an item is about, and text cleans what people wrote.
func historySections(h History, who func(OnJob) string, text catchUpText, now time.Time, zone *time.Location) []Section {
	zone = zoneOr(zone)
	date := func(t time.Time) string { return t.In(zone).Format("2 Jan 2006") }
	var sections []Section
	list := func(title, none string, notRead bool, lines []string) {
		body := strings.Join(lines, "\n")
		switch {
		case notRead: // not "none": the AI must not read silence into it
			body = catchUpNotRead
		case body == "":
			body = none
		}
		sections = append(sections, Section{Title: title, Text: body})
	}

	var lines []string
	for _, m := range h.Moves {
		moved := "was added at " + stageWord(m.To, m.ToStepName)
		if m.From != nil {
			moved = "moved from " + stageWord(*m.From, m.FromStepName) + " to " + stageWord(m.To, m.ToStepName)
		}
		lines = append(lines, fmt.Sprintf("- %s: %s %s", date(m.At), who(m.OnJob), moved))
	}
	list("Stage moves (newest first)", "(none in the last 90 days)", h.NotRead.Moves, lines)

	lines = nil
	for _, n := range h.Notes {
		kind := noteWords[n.Kind]
		if ended := outcomeWords[n.Outcome]; ended != "" {
			kind += " (outcome: " + ended + ")"
		}
		lines = append(lines, fmt.Sprintf("- %s, %s:\n  %s", date(n.At), kind,
			strings.ReplaceAll(text.clean(n.Body, maxCatchUpNoteText), "\n", "\n  ")))
	}
	list("Notes and calls (newest first; sensitive ones are never included)", "(none in the last 90 days)", h.NotRead.Notes, lines)

	lines = nil
	for _, iv := range h.Interviews {
		lines = append(lines, fmt.Sprintf("- %s: %s with %s (%s)", date(iv.StartsAt), text.clean(iv.Title, 200), who(iv.OnJob), interviewWords[iv.Status]))
		for _, f := range iv.Feedback {
			line := fmt.Sprintf("  Feedback (%s): %s", date(f.At), recommendationWords[f.Recommendation])
			if f.Comments != nil && strings.TrimSpace(*f.Comments) != "" {
				line += ". " + strings.ReplaceAll(text.clean(*f.Comments, maxCatchUpComment), "\n", " ")
			}
			lines = append(lines, line)
		}
	}
	list("Interviews (latest first, those to come included)", "(none in the last 90 days)", h.NotRead.Interviews, lines)

	lines = nil
	for _, a := range h.ClientAnswers {
		verdict, said := "turned down", ". Their comment: "
		switch a.Decision {
		case "approved":
			verdict = "approved"
		case "question":
			verdict, said = "asked a question about", ". Their question: "
		}
		line := fmt.Sprintf("- %s: the client %s %s", date(a.At), verdict, who(a.OnJob))
		if c := strings.TrimSpace(a.Comment); c != "" {
			line += said + strings.ReplaceAll(text.clean(c, maxCatchUpComment), "\n", " ")
		}
		lines = append(lines, line)
	}
	list("The client's answers on shortlist links (newest first)", "(none in the last 90 days)", h.NotRead.ClientAnswers, lines)

	lines = nil
	today := day(now.In(zone))
	for _, t := range h.Tasks {
		due := "due " + t.DueOn.Format("2 Jan 2006")
		if t.DueOn.Before(today) {
			due += ", overdue"
		}
		lines = append(lines, fmt.Sprintf("- %s (%s)", text.clean(t.Title, 200), due))
	}
	list("The recruiter's open tasks and reminders on it (soonest first)", "(none open)", h.NotRead.Tasks, lines)
	return sections
}

// catchUpPeople says who an item is about, as the AI may read it: on a
// candidate, "the candidate for <job> at <client>"; on a job, its candidate
// as "Candidate n" (the same number throughout), their names taken out of
// what people wrote.
func catchUpPeople(h History, person redact.Identity) (func(o OnJob) string, catchUpText) {
	if len(person.Full) > 0 || len(person.Emails) > 0 || len(person.Phones) > 0 {
		text := catchUpText{people: []labelled{{id: person, label: "the candidate"}}}
		return func(o OnJob) string { return fmt.Sprintf("the candidate for %s at %s", o.JobTitle, o.CompanyName) }, text
	}
	labels := map[string]string{}
	var text catchUpText
	add := func(id, name string) {
		if _, ok := labels[id]; ok || id == "" {
			return
		}
		labels[id] = fmt.Sprintf("Candidate %d", len(labels)+1)
		if strings.TrimSpace(name) != "" {
			text.people = append(text.people, labelled{id: redact.IdentityOf(name, "", ""), label: labels[id]})
		}
	}
	for _, m := range h.Moves {
		add(m.CandidateID, m.CandidateName)
	}
	for _, iv := range h.Interviews {
		add(iv.CandidateID, iv.CandidateName)
	}
	for _, a := range h.ClientAnswers {
		add(a.CandidateID, a.CandidateName)
	}
	for _, p := range h.People {
		add(p.ID, p.Name)
	}
	return func(o OnJob) string {
		if l, ok := labels[o.CandidateID]; ok {
			return l
		}
		return "a candidate"
	}, text.withShared()
}
