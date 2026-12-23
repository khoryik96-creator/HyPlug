package today

// The "nothing happened" rows: a client who opened a shortlist link and
// has not answered, candidates at Submitted with no answer, an interview
// with no feedback. Each carries a chaser drafted from a plain template (no
// AI) to the client's contact; nothing is sent until the person sends it
// from the email composer. The drafts never name a candidate the client may
// only know by a blind CV.

import (
	"fmt"
	"slices"
	"strings"
	"time"
)

// chaser is a draft to a contact (the contact's details only when known).
func chaser(c Contact, ok bool, subject, body string) *Draft {
	greeting := "Hi,"
	d := &Draft{Subject: subject}
	if ok {
		if f := firstName(c.Name); f != "" {
			greeting = "Hi " + f + ","
		}
		d.ContactID, d.ContactName, d.To = c.ID, c.Name, c.Email
	}
	d.Body = greeting + "\n\n" + body + "\n\nThank you,"
	return d
}

// contactOf is a link's contact, else the job's hiring contact.
func (in Inputs) contactOf(ids ...string) (Contact, bool) {
	for _, id := range ids {
		if c, ok := in.Contacts[id]; ok && id != "" {
			return c, true
		}
	}
	return Contact{}, false
}

func candidatesWord(n int) string { return plural(n, "candidate") }

func quietRows(in Inputs, now time.Time, loc *time.Location) []Item {
	out := linkRows(in, now, loc)
	out = append(out, submittedRows(in, now, loc)...)
	return append(out, heldRows(in, now, loc)...)
}

func linkRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	for _, l := range in.Links {
		j, ok := in.Jobs[l.JobID]
		if !ok {
			continue
		}
		c, known := in.contactOf(l.ContactID, j.ContactID)
		title := []Text{strong(j.Company)}
		if known {
			title = []Text{strong(c.Name), plain(" (" + j.Company + ")")}
		}
		title = append(title, plain(" opened the "+j.Title+" shortlist "), strong(Ago(l.OpenedAt, now, loc)), plain(" and hasn't answered"))
		why := candidatesWord(l.Waiting) + " waiting on that link"
		if DaysBetween(l.OpenedAt, l.LastOpenedAt, loc) > 0 {
			why += " · opened again " + Ago(l.LastOpenedAt, now, loc)
		}
		draft := chaser(c, known, j.Title+": the shortlist I sent",
			fmt.Sprintf("I hope you are well. Have you had a chance to look at the %s I shared for the %s role? "+
				"A quick note on who you would like to meet is enough, and I am happy to send more profiles or set up interviews.",
				profiles(l.Waiting), j.Title))
		refs := Refs{JobID: l.JobID, CompanyID: j.CompanyID, LinkID: l.ID, ContactID: draft.ContactID}
		out = append(out, Item{
			Key: KindClientQuiet + ":" + l.ID, Kind: KindClientQuiet, Category: CatClients, Label: labels[KindClientQuiet],
			Title: title, Why: why, At: l.OpenedAt,
			Action: Action{Kind: "send_chaser", Label: "Send chaser", Href: jobHref(l.JobID)},
			Fact:   l.LastOpenedAt, DoneSays: "Off your list. It is back if the client opens the link again and stays quiet.",
			Choices: []string{Done, Later, Stop}, Refs: refs, Draft: draft,
		})
	}
	return out
}

func profiles(n int) string {
	if n == 1 {
		return "profile"
	}
	return fmt.Sprintf("%d profiles", n)
}

// submittedRows: per job, the candidates at Submitted for 7 or more days
// (the longest first).
func submittedRows(in Inputs, now time.Time, loc *time.Location) []Item {
	byJob := map[string][]Sitting{}
	var jobs []string
	for _, s := range in.Submitted {
		if a, ok := in.Apps[s.ID]; !ok || a.Stage != "submitted" {
			continue
		}
		if _, seen := byJob[s.JobID]; !seen {
			jobs = append(jobs, s.JobID)
		}
		byJob[s.JobID] = append(byJob[s.JobID], s)
	}
	var out []Item
	for _, jobID := range jobs {
		j, ok := in.Jobs[jobID]
		if !ok {
			continue
		}
		waiting := byJob[jobID]
		slices.SortStableFunc(waiting, func(x, y Sitting) int { return x.Since.Compare(y.Since) })
		first := in.Apps[waiting[0].ID]
		days := DaysBetween(waiting[0].Since, now, loc)
		var title []Text
		why := "No answer from the client yet"
		if len(waiting) == 1 {
			title = []Text{strong(first.CandidateName), plain(" has been at Submitted for "), strong(plural(days, "day")), plain(" · " + jobAt(j.Title, j.Company))}
		} else {
			title = []Text{strong(candidatesWord(len(waiting))), plain(" have been at Submitted for "), strong(fmt.Sprintf("%d+ days", SubmittedDays)),
				plain(" · " + jobAt(j.Title, j.Company))}
			names := make([]string, 0, len(waiting))
			for _, s := range waiting {
				names = append(names, fmt.Sprintf("%s (%d days)", in.Apps[s.ID].CandidateName, DaysBetween(s.Since, now, loc)))
			}
			why = clip(strings.Join(names, ", "), 160)
		}
		c, known := in.contactOf(j.ContactID)
		draft := chaser(c, known, j.Title+": feedback on the candidates I submitted",
			fmt.Sprintf("I am following up on the %s I submitted for the %s role. Have you had a chance to review them? "+
				"Any feedback, or times you could meet them, would help me keep them interested.", submitted(len(waiting)), j.Title))
		refs := Refs{JobID: jobID, CompanyID: j.CompanyID, ContactID: draft.ContactID}
		if len(waiting) == 1 {
			refs.CandidateID, refs.ApplicationID = first.CandidateID, first.ID
		}
		people := make([]string, len(waiting))
		for i, s := range waiting {
			people[i] = in.Apps[s.ID].CandidateID
		}
		out = append(out, Item{
			Key: KindNoFeedback + ":" + jobID, Kind: KindNoFeedback, Category: CatClients, Label: labels[KindNoFeedback],
			Title: title, Why: why, At: waiting[0].Since,
			Action: Action{Kind: "send_chaser", Label: "Send chaser", Href: jobHref(jobID) + "?stage=submitted"},
			// The one who reached 7 days last: someone else reaching them is new.
			Fact: waiting[len(waiting)-1].Since.AddDate(0, 0, SubmittedDays), Number: len(waiting),
			DoneSays: "Off your list. It is back when someone else has waited " + plural(SubmittedDays, "day") + ".",
			Choices:  []string{Done, Later, Stop}, Refs: refs, Draft: draft, People: people,
		})
	}
	return out
}

func submitted(n int) string {
	if n == 1 {
		return "candidate"
	}
	return fmt.Sprintf("%d candidates", n)
}

// heldRows: interviews that took place with no feedback, while the
// candidate is still at Interview.
func heldRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	owed := map[string]bool{} // the user's own feedback is owed first: no chaser to the client then
	for _, iv := range in.FeedbackDue {
		owed[iv.ID] = true
	}
	for _, iv := range in.QuietInterviews {
		a, ok := in.Apps[iv.ApplicationID]
		if !ok || a.Stage != "interview" || owed[iv.ID] {
			continue
		}
		j := in.Jobs[a.JobID]
		c, known := in.contactOf(j.ContactID)
		with := ""
		if a.Company != "" {
			with = " with " + a.Company
		}
		day := iv.StartsAt.In(loc).Format("Mon 2 Jan")
		draft := chaser(c, known, a.JobTitle+": feedback on "+a.CandidateName+"'s interview",
			fmt.Sprintf("Thank you for meeting %s for the %s role on %s. How did it go? "+
				"Your feedback, and the next step you have in mind, would help me keep things moving.", a.CandidateName, a.JobTitle, day))
		refs := appRefs(a)
		refs.InterviewID, refs.ContactID = iv.ID, draft.ContactID
		out = append(out, Item{
			Key: KindInterviewQuiet + ":" + iv.ID, Kind: KindInterviewQuiet, Category: CatClients, Label: labels[KindInterviewQuiet],
			Title: []Text{strong(a.CandidateName), plain("'s " + iv.Title + with + " was "), strong(Ago(iv.EndsAt, now, loc)),
				plain(" and no feedback is recorded")},
			Why: a.JobTitle + " · no feedback from the client yet", At: iv.EndsAt,
			Action: Action{Kind: "send_chaser", Label: "Send chaser", Href: candidateHref(a.CandidateID)},
			Fact:   iv.StartsAt, DoneSays: "Off your list. The interview still has no feedback recorded.",
			Choices: []string{Done, Later, Stop}, Refs: refs, Draft: draft,
		})
	}
	return out
}
