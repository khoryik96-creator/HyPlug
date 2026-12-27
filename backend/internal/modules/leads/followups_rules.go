package leads

// Follow-ups that run themselves (1.180.0): pure rules, no database. A lead
// marked contacted is followed up four days on (unless a day was chosen);
// each follow-up sent sets the next four days on, and after the third none
// is set. Each comes with a drafted note for a person to read, change and
// send: the role and the company, and how many candidates fit it (never
// who, nor anything about pay).

import (
	"strconv"
	"strings"
	"time"
)

// A lead's status: not looked at yet, to be written to, statusContacted: the
// company was approached; statusFollowUp: it is being followed up; it became
// a client.
const (
	statusNew       = "new"
	statusToContact = "to_contact"
	statusContacted = "contacted"
	statusFollowUp  = "follow_up"
	statusClient    = "client"
)

const (
	// FollowUpDays is how long after writing to a company it is followed up.
	FollowUpDays = 4
	// MaxNudges is how many follow-ups are set after it was marked contacted.
	MaxNudges = 3
)

// FirstFollowUp is the follow-up day set when a lead is marked contacted:
// four days on, unless one was chosen with it, one still to come was set
// before, or it was contacted already (a day gone by is not kept: it would
// be due at once).
func FirstFollowUp(before, after string, chosen bool, current *time.Time, today time.Time) *time.Time {
	if chosen || (current != nil && current.After(today)) || after != statusContacted || before == statusContacted {
		return current
	}
	next := today.AddDate(0, 0, FollowUpDays)
	return &next
}

// NextFollowUp is the day after a follow-up was sent (nudges: those sent,
// this one included): four days on, or none after the third.
func NextFollowUp(nudges int, today time.Time) *time.Time {
	if nudges >= MaxNudges {
		return nil
	}
	next := today.AddDate(0, 0, FollowUpDays)
	return &next
}

// Draft is a drafted follow-up note.
type Draft struct{ Subject, Body string }

// FollowUpDraft drafts the next follow-up (nudges: those sent before it).
func FollowUpDraft(title, company, location string, nudges, people int) Draft {
	role := "the " + strings.TrimSpace(title) + " role at " + strings.TrimSpace(company)
	if l := strings.TrimSpace(location); l != "" {
		role += " (" + l + ")"
	}
	fit := ""
	switch {
	case people == 1:
		fit = " I have a candidate who fits it well and is ready to be put forward."
	case people > 1:
		fit = " I have " + strconv.Itoa(people) + " candidates who fit it well and are ready to be put forward."
	}
	var subject, opening, ask string
	switch nudges {
	case 0:
		subject = "Following up: " + strings.TrimSpace(title)
		opening = "I am following up on my note about " + role + "."
		ask = "Would a short call this week suit you? I can send profiles the same day."
	case 1:
		subject = "Still hiring? " + strings.TrimSpace(title)
		opening = "Just checking whether " + role + " is still open."
		ask = "If it helps, I can send two or three anonymised profiles for you to look at, with no obligation."
	default:
		subject = "Last note: " + strings.TrimSpace(title)
		opening = "A last note about " + role + ", in case the timing is better now."
		ask = "If the role is filled or on hold, just let me know and I will not write again about it."
	}
	return Draft{Subject: subject, Body: "Hi,\n\n" + opening + fit + "\n\n" + ask + "\n\nBest regards,"}
}
