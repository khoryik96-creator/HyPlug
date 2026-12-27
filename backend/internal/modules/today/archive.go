package today

// What a person finished (their Archive, 1.259.0), as plain functions on
// plain values: each thing once, newest first, by day and by page, with its
// words made from the records as they may see them now. Only ids and numbers
// are kept, so a record since deleted, or hidden from them, is a plain line
// without its name.

import (
	"cmp"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Finished is one thing a person finished: a row marked done, a lead's
// follow-up sent, an applicant not a fit, or a task ticked off anywhere.
type Finished struct {
	Key, Kind, How                    string
	Fact, At                          time.Time
	CandidateID, ApplicationID, JobID string
	Number                            int // how many it was about (emails, candidates); 0: not known
}

// id is what follows the kind in its key: an offer, an answer and what it
// was, an automation and its job...
func (f Finished) id(part int) string {
	parts := strings.Split(f.Key, ":")
	if part >= len(parts) {
		return ""
	}
	return parts[part]
}

// Entry is a finished thing as the Archive shows it.
type Entry struct {
	Finished
	Label      string
	Title      []Text
	Href       string // "": nothing to open
	Gone       bool   // deleted, or no longer seen: the title says so without a name
	CanPutBack bool
}

// DayCount is how many things were finished on one of the agency's days.
type DayCount struct {
	Day   time.Time
	Count int
}

// Records is what the entries' words are made from, as the user may see them.
type Records struct {
	Apps        map[string]Application
	People      map[string]Named // by the id asked for: a merged candidate is the one kept
	Jobs        map[string]Job
	Tasks       map[string]Task
	Notes       map[string]Mention
	Automations map[string]string
	Leads       map[string]string
}

// newestFirst puts finished things in the Archive's order.
func newestFirst(a, b Finished) int {
	if c := b.At.Compare(a.At); c != 0 {
		return c
	}
	return cmp.Compare(b.Key, a.Key)
}

// everyOnce joins what a person marked done with their tasks ticked off
// (wherever: a task done from the list is in both), each task once and as
// done as it is now: one of theirs opened again since (open) is not done.
func everyOnce(marked []Finished, ticked []DoneTask, open map[string]bool) []Finished {
	out := make([]Finished, 0, len(marked)+len(ticked))
	fromList := map[string]Finished{} // the tasks done from the list, with who each was about
	for _, f := range marked {
		if f.Kind == KindTask {
			fromList[f.Key] = f
		}
	}
	seen := make(map[string]bool, len(ticked))
	for _, t := range ticked {
		if key := KindTask + ":" + t.ID; !seen[key] {
			seen[key] = true
			about := fromList[key]
			out = append(out, Finished{Key: key, Kind: KindTask, How: Done, Fact: noFact, At: t.At,
				CandidateID: about.CandidateID, ApplicationID: about.ApplicationID, JobID: about.JobID})
		}
	}
	for _, f := range marked {
		if f.Kind == KindTask {
			if seen[f.Key] || open[f.id(1)] {
				continue
			}
			seen[f.Key] = true
		}
		out = append(out, f)
	}
	slices.SortFunc(out, newestFirst)
	return out
}

// byDay counts finished things (newest first) per day of the agency.
func byDay(list []Finished, loc *time.Location) []DayCount {
	var out []DayCount
	for _, f := range list {
		day := Day(f.At, loc)
		if n := len(out); n > 0 && out[n-1].Day.Equal(day) {
			out[n-1].Count++
			continue
		}
		out = append(out, DayCount{Day: day, Count: 1})
	}
	return out
}

// page cuts the list after a cursor, and says where the next page starts
// ("": this is the last). The cursor is the last thing listed: when it was
// finished and its key, so what is finished or put back meanwhile moves
// nothing on the pages after.
func page(list []Finished, cursor string, limit int) ([]Finished, string, error) {
	if cursor != "" {
		at, key, ok := strings.Cut(cursor, ".")
		micros, err := strconv.ParseInt(at, 10, 64)
		if !ok || err != nil || !keyPattern.MatchString(key) {
			var errs apperr.FieldErrors
			errs.Add("cursor", "is not a page of the Archive")
			return nil, "", errs.Err()
		}
		last := Finished{At: time.UnixMicro(micros), Key: key}
		start := slices.IndexFunc(list, func(f Finished) bool { return newestFirst(last, f) < 0 })
		if start < 0 {
			return nil, "", nil
		}
		list = list[start:]
	}
	if len(list) <= limit {
		return list, "", nil
	}
	last := list[limit-1]
	return list[:limit], strconv.FormatInt(last.At.UnixMicro(), 10) + "." + last.Key, nil
}

// goneWords are the lines of what is deleted, or no longer theirs to see.
var goneWords = map[string]string{
	KindClientQuiet: "A job", KindNoFeedback: "A job", KindPossibleMatch: "A job", KindCallAgain: "A job", KindMention: "A note",
	KindTask:       "A task",
	KindAutomation: "An automation", KindLeadFollowUp: "A lead", KindLeadPitch: "A lead",
}

// describe is a finished thing with its words.
func describe(f Finished, r Records, loc *time.Location) Entry {
	e := Entry{Finished: f, Label: labels[f.Kind]}
	gone := goneWords[f.Kind]
	switch f.Kind {
	case KindClientQuiet, KindNoFeedback, KindPossibleMatch, KindCallAgain, KindAutomation:
		e.Title, e.Href = jobWords(f, r)
	case KindMention:
		if n, ok := r.Notes[f.id(1)]; ok {
			e.Title, e.Href = mentionWords(n), recordHref(n.SubjectType, n.SubjectID, n.NoteID)
		}
	case KindTask:
		if t, ok := r.Tasks[f.id(1)]; ok {
			e.Label, gone = taskLabel(t), "A task about a record"
			e.Title, e.Href = doneTaskWords(f, t, r)
		}
	case KindLeadFollowUp:
		if name, ok := r.Leads[f.id(1)]; ok {
			e.Title, e.Href = []Text{plain("Follow-up on "), strong(name)}, leadHref(f.id(1))
		}
	case KindLeadPitch:
		if name, ok := r.Leads[f.id(1)]; ok {
			e.Title, e.Href = pitchWords(f, r, name), leadHref(f.id(1))
		}
	default:
		e.Title, e.Href = candidateWords(f, r, loc)
	}
	if len(e.Title) == 0 {
		if gone == "" {
			gone = "A candidate"
		}
		e.Title, e.Href, e.Gone = []Text{plain(gone + " no longer in HyPlug")}, "", true
	}
	return e
}

// doneTaskWords is a task's words, or none when what it is about is gone or
// hidden: the title itself can name them (an automation's holds the
// candidate's name, a reminder's its note's words). An application gone
// (taken off the job, merged) leaves the candidate and job kept with it, if any.
func doneTaskWords(f Finished, t Task, r Records) ([]Text, string) {
	var a Application
	if t.ApplicationID != "" || t.Unlinked {
		if t.ApplicationID != "" {
			f.ApplicationID = t.ApplicationID
		}
		var job string
		if a, job, _ = who(f, r); job == "" { // the candidate or the job
			return nil, ""
		}
	}
	if t.SubjectID != "" && t.SubjectName == "" {
		return nil, ""
	}
	return taskWords(t, a)
}

// who is the candidate a thing was about, and the job (" for Accountant ·
// Maju Foods"; "" when it is gone): of the application, or, when it is
// gone, the candidate and job kept with it.
func who(f Finished, r Records) (a Application, job string, ok bool) {
	if a, ok = r.Apps[f.ApplicationID]; ok {
		return a, " for " + jobAt(a.JobTitle, a.Company), true
	}
	p, ok := r.People[f.CandidateID]
	if !ok {
		return a, "", false
	}
	a = Application{CandidateID: p.ID, CandidateName: p.Name}
	if j, found := r.Jobs[f.JobID]; found {
		a.JobTitle, a.Company, job = j.Title, j.Company, " for "+jobAt(j.Title, j.Company)
	}
	return a, job, true
}

func candidateWords(f Finished, r Records, loc *time.Location) ([]Text, string) {
	a, job, ok := who(f, r)
	if !ok {
		return nil, ""
	}
	name := strong(a.CandidateName)
	var title []Text
	switch f.Kind {
	case KindOfferEnds:
		title = []Text{name, plain("'s offer" + job)}
	case KindOfferApproval:
		title = []Text{plain("Offer to "), name, plain(job)}
	case KindClientAnswer:
		client := a.Company
		if client == "" {
			client = "The client"
		}
		verb := map[string]string{"approved": " approved ", "question": " had a question about "}[f.id(2)]
		if verb == "" {
			verb = " rejected "
		}
		title = []Text{strong(client), plain(verb), name}
		if a.JobTitle != "" {
			title = append(title, plain(" for "+a.JobTitle))
		}
	case KindNewApplicant:
		title = []Text{name, plain(" applied" + job)}
	case KindFeedbackDue:
		title = []Text{plain("Your feedback on "), name, plain(job)}
	default: // an interview, and one with no feedback
		title = []Text{name, plain("'s interview" + job + on(f.Fact, loc))}
	}
	return slices.DeleteFunc(title, func(t Text) bool { return t.Text == "" }), candidateHref(a.CandidateID)
}

// on is an interview's day and time (" · Fri 19 Dec, 10:00 AM").
func on(t time.Time, loc *time.Location) string {
	return " · " + t.In(loc).Format("Mon 2 Jan, 3:04 PM")
}

// jobWords are what was about a job: its candidates, its link or its emails.
func jobWords(f Finished, r Records) ([]Text, string) {
	jobID := f.JobID
	j, ok := r.Jobs[jobID]
	name := jobAt(j.Title, j.Company)
	many := func(word, unknown string) Text {
		if f.Number == 0 {
			return strong(unknown)
		}
		return strong(plural(f.Number, word))
	}
	switch f.Kind {
	case KindAutomation:
		automation, found := r.Automations[f.id(1)]
		if !found {
			return nil, ""
		}
		title := []Text{many("email", "Emails"), plain(fmt.Sprintf(" from %q", automation))}
		if ok {
			title = append(title, plain(" · "+name))
		}
		return title, "#/automations"
	case KindClientQuiet:
		if !ok {
			return nil, ""
		}
		client := j.Company
		if client == "" {
			client = "The client"
		}
		return []Text{strong(client), plain(" had not answered the " + j.Title + " shortlist")}, jobHref(jobID)
	case KindPossibleMatch:
		if !ok {
			return nil, ""
		}
		return []Text{many("possible candidate", "Possible candidates"), plain(" for " + name)}, jobHref(jobID)
	case KindCallAgain:
		if !ok {
			return nil, ""
		}
		return []Text{strong(worthACall(f.Number)), plain(" for " + name)}, callAgainHref(jobID)
	}
	if !ok {
		return nil, ""
	}
	waiting := many("candidate", "Candidates")
	if a, _, one := who(f, r); one && f.Number == 1 {
		waiting = strong(a.CandidateName)
	}
	return []Text{waiting, plain(" at Submitted with no answer · " + name)}, jobHref(jobID)
}

// pitchWords: who was pitched for a lead (Sent), or was not (Done: its row
// taken off the list).
func pitchWords(f Finished, r Records, lead string) []Text {
	name := plain("A candidate")
	if p, ok := r.People[f.CandidateID]; ok {
		name = strong(p.Name)
	}
	if f.How == Sent {
		return []Text{name, plain(" pitched for " + lead)}
	}
	return []Text{name, plain(" could fit " + lead)}
}

func mentionWords(n Mention) []Text {
	switch {
	case n.Yourself:
		return []Text{plain("You tagged yourself in a note on "), strong(n.SubjectName)}
	case n.AuthorName == "": // no longer tagged, or who did has left
		return []Text{plain("You were tagged in a note on "), strong(n.SubjectName)}
	}
	return []Text{strong(n.AuthorName), plain(" tagged you in a note on "), strong(n.SubjectName)}
}
