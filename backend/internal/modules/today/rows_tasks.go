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

func noteRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	for _, m := range in.Mentions {
		cat := CatClients
		if m.SubjectType == "candidate" {
			cat = CatCandidates
		}
		who := m.AuthorName
		if who == "" {
			who = "Someone"
		}
		title := []Text{strong(who), plain(" tagged you in a note on "), strong(m.SubjectName)}
		if m.Yourself {
			title = []Text{plain("You tagged yourself in a note on "), strong(m.SubjectName)}
		}
		refs := Refs{NoteID: m.NoteID}
		refs.about(m.SubjectType, m.SubjectID)
		out = append(out, Item{
			Key: KindMention + ":" + m.NoteID, Kind: KindMention, Category: cat, Label: "You were mentioned",
			Title: title, Why: Ago(m.At, now, loc), At: m.At,
			Action:  Action{Kind: "reply", Label: "Reply", Href: recordHref(m.SubjectType, m.SubjectID, m.NoteID)},
			Choices: []string{Done}, Refs: refs,
		})
	}
	return out
}

// callBack: a task, or a note's reminder ("Reminder: Call back about the
// offer"), that starts with call, ring or phone, after the time of day when
// Bola was told one ("Reminder: 15:00 Call back about the offer").
var callBack = regexp.MustCompile(`(?i)^\s*(reminder:\s*)?(\d{1,2}:\d{2}\s+)?(call|ring|phone)\b`)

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
	choices := []string{Later}
	if in.May.TickTasks {
		choices = []string{Done, Later}
	}
	for _, t := range in.Tasks {
		label, kind := "Task", "open"
		if t.NoteID != "" {
			label = "Reminder"
		}
		if callBack.MatchString(t.Title) {
			label, kind = "Call back", "call"
		}
		title := []Text{plain(t.Title)}
		refs := Refs{TaskID: t.ID, NoteID: t.NoteID}
		href := ""
		if a, ok := in.Apps[t.ApplicationID]; ok {
			title = append(title, plain(" · "), strong(a.CandidateName))
			refs.CandidateID, refs.ApplicationID, refs.JobID = a.CandidateID, a.ID, a.JobID
			href = candidateHref(a.CandidateID)
		}
		if t.SubjectName != "" {
			title = append(title, plain(" · "), strong(t.SubjectName))
			href = recordHref(t.SubjectType, t.SubjectID, t.NoteID)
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
			Choices: slices.Clone(choices), Refs: refs,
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
	}
	var out []Item
	for _, key := range keys {
		g := groups[key]
		verb := "wait"
		if g.n == 1 {
			verb = "waits"
		}
		out = append(out, Item{
			Key: key, Kind: KindAutomation, Category: CatApprovals, Label: "To approve",
			Title: []Text{strong(plural(g.n, "email")), plain(fmt.Sprintf(" from %q %s for your OK", g.run.Automation, verb))},
			Why:   jobAt(g.run.JobTitle, g.run.CompanyName), At: g.run.At,
			Action:  Action{Kind: "review", Label: "Review", Href: "#/automations"},
			Choices: []string{Later}, Refs: Refs{AutomationID: g.run.AutomationID, JobID: g.run.JobID},
		})
	}
	return out
}

// followUpRows: Leads › Today's follow-ups; Done, Later and Stop are the
// lead's own (Sent, in 2 days, no more follow-ups), for who manages leads.
func followUpRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	choices := []string{}
	if in.May.FollowLeads {
		choices = []string{Done, Later, Stop}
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
			Key: KindLeadFollowUp + ":" + f.LeadID, Kind: KindLeadFollowUp, Category: CatClients, Label: "Follow up",
			Title: []Text{plain("Follow up "), strong(f.CompanyName), plain(" about " + f.Title)},
			Why:   why, At: f.Due, Due: &due,
			Action:  Action{Kind: "send_follow_up", Label: "Follow up", Href: "#/leads/today"},
			Choices: slices.Clone(choices), Refs: Refs{LeadID: f.LeadID, LeadVersion: f.Version, CompanyID: f.CompanyID},
			Draft: &Draft{Subject: f.Subject, Body: f.Body},
		})
	}
	return out
}
