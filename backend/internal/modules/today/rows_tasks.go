package today

// Notes that tag the user, their tasks (and their notes' reminders), the
// automation emails waiting for their OK and their lead follow-ups due.

import (
	"fmt"
	"regexp"
	"slices"
	"time"
)

// recordHref is where a note's record opens (its activity, at the note).
func recordHref(subjectType, subjectID, noteID string) string {
	paths := map[string]string{"candidate": "#/candidates/", "contact": "#/contacts/", "company": "#/companies/", "job": "#/jobs/"}
	p, ok := paths[subjectType]
	if !ok {
		return "#/"
	}
	href := p + subjectID
	if noteID != "" {
		href += "?tab=activity&note=" + noteID
	}
	return href
}

// about adds the record a note is on (a candidate, contact, company or job).
func (r *Refs) about(subjectType, subjectID string) {
	switch subjectType {
	case "candidate":
		r.CandidateID = subjectID
	case "contact":
		r.ContactID = subjectID
	case "company":
		r.CompanyID = subjectID
	case "job":
		r.JobID = subjectID
	}
}

// noteRows is one row for each note that tags the user, itself or in replies
// under it, by who did last; none once they have replied since (1.305.0).
func noteRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	for _, m := range newestTags(in.Mentions) {
		if m.Answered {
			continue
		}
		cat := CatClients
		if m.SubjectType == "candidate" {
			cat = CatCandidates
		}
		who := m.AuthorName
		if who == "" {
			who = "Someone"
		}
		title := []Text{strong(who), plain(" tagged you in " + m.where()), strong(m.SubjectName)}
		if m.Yourself {
			title = []Text{plain("You tagged yourself in " + m.where()), strong(m.SubjectName)}
		}
		refs := Refs{NoteID: m.NoteID}
		refs.about(m.SubjectType, m.SubjectID)
		out = append(out, Item{
			Key: KindMention + ":" + m.NoteID, Kind: KindMention, Category: cat, Label: labels[KindMention],
			Title: title, Why: Ago(m.At, now, loc), At: m.At,
			Action:  Action{Kind: "reply", Label: "Reply", Href: m.href()},
			Fact:    m.At,
			Choices: []string{Done}, Refs: refs,
		})
	}
	return out
}

// newestTags is each note's newest tag, in the order the notes come.
func newestTags(tags []Mention) []Mention {
	var out []Mention
	at := map[string]int{}
	for _, m := range tags {
		if i, ok := at[m.NoteID]; !ok {
			at[m.NoteID] = len(out)
			out = append(out, m)
		} else if m.At.After(out[i].At) {
			out[i] = m
		}
	}
	return out
}

// where is what tags the user, as a row says it before the record's name.
func (m Mention) where() string {
	if m.ReplyID != "" {
		return "a reply on "
	}
	return "a note on "
}

// href opens the record at the note, and at the reply that tags the user.
func (m Mention) href() string {
	href := recordHref(m.SubjectType, m.SubjectID, m.NoteID)
	if m.ReplyID != "" {
		href += "&reply=" + m.ReplyID
	}
	return href
}

// callBack: a task, or a note's reminder ("Reminder: Call back about the
// offer"), that starts with call, ring or phone, after the time of day when
// Bola was told one ("Reminder: 15:00 Call back about the offer").
var callBack = regexp.MustCompile(`(?i)^\s*(reminder:\s*)?(\d{1,2}:\d{2}\s+)?(call|ring|phone)\b`)

const callBackLabel = "Call back"

// taskLabel is a task's tag: Call back, Reminder (a note's) or Task.
func taskLabel(t Task) string {
	switch {
	case callBack.MatchString(t.Title):
		return callBackLabel
	case t.NoteID != "":
		return "Reminder"
	}
	return labels[KindTask]
}

// taskWords is a task's words with who or what it is about (a: whose it is,
// if anyone's), and where that opens ("": nothing to open).
func taskWords(t Task, a Application) ([]Text, string) {
	title, href := []Text{plain(t.Title)}, ""
	if a.CandidateID != "" {
		title, href = append(title, plain(" · "), strong(a.CandidateName)), candidateHref(a.CandidateID)
	}
	if t.SubjectName != "" {
		title, href = append(title, plain(" · "), strong(t.SubjectName)), recordHref(t.SubjectType, t.SubjectID, t.NoteID)
	}
	return title, href
}

// dueWords says when a task is due: "Overdue, due Wed 9 Dec", "Due today", "Due Mon 21 Dec".
func dueWords(due, today time.Time) string {
	switch {
	case due.Before(today):
		return "Overdue, due " + due.Format("Mon 2 Jan")
	case due.Equal(today):
		return "Due today"
	case due.Equal(today.AddDate(0, 0, 1)):
		return "Due tomorrow"
	}
	return "Due " + due.Format("Mon 2 Jan")
}

func taskRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	today := Day(now, loc)
	says := ""
	if !in.May.TickTasks {
		says = "Off your list. The task stays open."
	}
	for _, t := range in.Tasks {
		label, kind := taskLabel(t), "open"
		if label == callBackLabel {
			kind = "call"
		}
		title, href := taskWords(t, in.Apps[t.ApplicationID])
		refs := Refs{TaskID: t.ID, NoteID: t.NoteID}
		if a, ok := in.Apps[t.ApplicationID]; ok {
			refs.CandidateID, refs.ApplicationID, refs.JobID = a.CandidateID, a.ID, a.JobID
		}
		if t.SubjectName != "" {
			refs.about(t.SubjectType, t.SubjectID) // whose numbers a Call back copies
		}
		action := Action{Kind: kind, Label: map[string]string{"open": "Open", "call": "Call"}[kind], Href: href}
		if href == "" { // nothing to open: the main button ticks it off
			action = Action{Kind: "done", Label: "Done", Href: "#/"}
		}
		due := t.DueOn
		out = append(out, Item{
			Key: KindTask + ":" + t.ID, Kind: KindTask, Category: CatTasks, Label: label,
			Title: title, Why: dueWords(t.DueOn, today), At: t.DueOn, Due: &due, Action: action,
			Fact: noFact, DoneSays: says, Choices: []string{Done, Later}, Refs: refs,
		})
	}
	out = append(out, runRows(in)...)
	return append(out, followUpRows(in, now, loc)...)
}

// runRows: per automation and job, the emails waiting for the user's OK:
// those they must approve, and those nobody narrower may (every approver's).
func runRows(in Inputs) []Item {
	type group struct {
		run AutomationRun
		n   int
	}
	var keys []string
	groups := map[string]*group{}
	for _, r := range in.Runs {
		if r.Approver != "" && r.Approver != in.User {
			continue
		}
		key := KindAutomation + ":" + r.AutomationID + ":" + r.JobID
		g, ok := groups[key]
		if !ok {
			g = &group{run: r}
			groups[key] = g
			keys = append(keys, key)
		}
		g.n++
		if r.At.After(g.run.At) {
			g.run.At = r.At
		}
		if r.Since.After(g.run.Since) {
			g.run.Since = r.Since
		}
	}
	var out []Item
	for _, key := range keys {
		g := groups[key]
		verb, says := "wait", fmt.Sprintf("The %d emails from %q still wait for your OK.", g.n, g.run.Automation)
		if g.n == 1 {
			verb, says = "waits", fmt.Sprintf("The email from %q still waits for your OK.", g.run.Automation)
		}
		out = append(out, Item{
			Key: key, Kind: KindAutomation, Category: CatApprovals, Label: labels[KindAutomation],
			Title: []Text{strong(plural(g.n, "email")), plain(fmt.Sprintf(" from %q %s for your OK", g.run.Automation, verb))},
			Why:   jobAt(g.run.JobTitle, g.run.CompanyName), At: g.run.At,
			Action: Action{Kind: "review", Label: "Review", Href: "#/automations"},
			Fact:   g.run.Since, DoneSays: "Off your list. " + says, Number: g.n,
			Choices: []string{Done, Later}, Refs: Refs{AutomationID: g.run.AutomationID, JobID: g.run.JobID},
		})
	}
	return out
}

// followUpRows: Leads › Today's follow-ups; for who manages leads, Done,
// Later and Stop are the lead's own (Sent, in 2 days, no more follow-ups).
// Done only takes it off the list of who may only read leads.
func followUpRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	choices, says := []string{Done}, "Off your list. The follow-up to %s is still due."
	if in.May.FollowLeads {
		choices, says = []string{Done, Later, Stop}, "The follow-up to %s counts as sent."
	}
	for _, f := range in.FollowUps {
		why := "Follow-up " + fmt.Sprint(f.Nudges+1)
		if f.Nudges < 3 {
			why += " of 3"
		}
		if f.Since != nil {
			first := "Contacted "
			if f.Nudges > 0 {
				first = "Last followed up "
			}
			why = first + Ago(*f.Since, now, loc) + " · " + why
		}
		due := f.Due
		out = append(out, Item{
			Key: KindLeadFollowUp + ":" + f.LeadID, Kind: KindLeadFollowUp, Category: CatClients, Label: labels[KindLeadFollowUp],
			Title: []Text{plain("Follow up "), strong(f.CompanyName), plain(" about " + f.Title)},
			Why:   why, At: f.Due, Due: &due,
			Action: Action{Kind: "send_follow_up", Label: "Follow up", Href: "#/leads/today"},
			Fact:   f.Due, DoneSays: fmt.Sprintf(says, f.CompanyName),
			Choices: slices.Clone(choices), Refs: Refs{LeadID: f.LeadID, LeadVersion: f.Version, CompanyID: f.CompanyID},
			Draft: &Draft{Subject: f.Subject, Body: f.Body},
		})
	}
	return out
}
