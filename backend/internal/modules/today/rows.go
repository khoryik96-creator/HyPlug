package today

// Making the list: every kind of row from the records read for the user.

import (
	"slices"
	"time"
)

// Inputs is what the list is made from (each part only when the user may
// see that kind of row). Of it, only User's own work makes rows: an offer
// that lapses on their job or that they made, and the emails they must
// approve (the rest is read for them alone).
type Inputs struct {
	User                                     string // whose list it is
	Lapsing, ToApprove                       []Offer
	Answers                                  []Answer
	Arranged                                 map[string]time.Time // application -> an interview last arranged
	NoContact                                map[string]bool      // candidates who withdrew consent: not told the client's answer
	Applicants, Submitted                    []Sitting
	Interviews, FeedbackDue, QuietInterviews []Interview
	Links                                    []Link
	Mentions                                 []Mention
	Tasks                                    []Task
	Runs                                     []AutomationRun
	FollowUps                                []FollowUp
	Matches, CallAgain                       []JobMatches
	Pitches                                  []LeadPitch
	Apps                                     map[string]Application
	Jobs                                     map[string]Job
	Contacts                                 map[string]Contact
	May                                      May
}

// May is what the user may do from the list.
type May struct {
	TickTasks   bool // tick tasks off (automations.tasks:update)
	Move        bool // close an application: Not a fit (pipeline:update)
	FollowLeads bool // a lead's Sent, Later and Stop (leads:manage)
}

// Build makes every row (not yet ranked, marked or capped). A record the
// user can no longer see (its application or job missing) is left out.
func Build(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	out = append(out, offerRows(in, now, loc)...)
	out = append(out, answerRows(in, now, loc)...)
	out = append(out, applicantRows(in, now, loc)...)
	out = append(out, interviewRows(in, now, loc)...)
	out = append(out, quietRows(in, now, loc)...)
	out = append(out, noteRows(in, now, loc)...)
	out = append(out, taskRows(in, now, loc)...)
	out = append(out, matchRows(in)...)
	out = append(out, pitchRows(in)...)
	return out
}

// ownOffer reports whether an offer is the user's: on a job they own, or
// they made it, asked for its approval or sent it as its approver.
func (in Inputs) ownOffer(o Offer, a Application) bool {
	if j, ok := in.Jobs[a.JobID]; ok && j.OwnerID != "" && j.OwnerID == in.User {
		return true
	}
	return in.User != "" && slices.Contains(o.By, in.User)
}

// over reports whether there is nothing left to chase: the candidate is
// placed, rejected or withdrawn, or the job is filled or closed.
func (in Inputs) over(a Application) bool {
	return in.Jobs[a.JobID].Ended || slices.Contains([]string{"placed", "rejected", "withdrawn"}, a.Stage)
}

func appRefs(a Application) Refs {
	return Refs{CandidateID: a.CandidateID, ApplicationID: a.ID, JobID: a.JobID, CompanyID: a.CompanyID}
}

func offerRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	today := Day(now, loc)
	for _, o := range in.Lapsing {
		a, ok := in.Apps[o.ApplicationID]
		if !ok || !in.ownOffer(o, a) { // someone else's: not the user's to chase
			continue
		}
		if in.over(a) { // nobody marks an offer accepted: the placement says so
			continue
		}
		days := int(o.Due.Sub(today).Hours() / 24)
		if days < 0 || days > OfferDays {
			continue
		}
		why, at := "Offer made "+Ago(o.Made, now, loc), o.Made
		if o.At != nil {
			why, at = "Sent "+Ago(*o.At, now, loc)+", no answer yet", *o.At
		}
		due := o.Due
		refs := appRefs(a)
		refs.OfferID = o.ID
		out = append(out, Item{
			Key: KindOfferEnds + ":" + o.ID, Kind: KindOfferEnds, Category: CatCandidates, Label: labels[KindOfferEnds],
			Title: []Text{strong(a.CandidateName), plain("'s offer for " + jobAt(a.JobTitle, a.Company) + " ends "), strong(DaysWord(days))},
			Why:   why, At: at, Due: &due, Action: Action{Kind: "call", Label: "Call " + a.FirstName, Href: candidateHref(a.CandidateID)},
			Fact: o.Due, Choices: []string{Done, Later}, Refs: refs,
		})
	}
	for _, o := range in.ToApprove {
		a, ok := in.Apps[o.ApplicationID]
		if !ok {
			continue
		}
		at, why, fact := now, "Waiting for your approval", noFact
		if o.At != nil {
			at, why, fact = *o.At, "Sent for approval "+Ago(*o.At, now, loc), *o.At
		}
		refs := appRefs(a)
		refs.OfferID = o.ID
		out = append(out, Item{
			Key: KindOfferApproval + ":" + o.ID, Kind: KindOfferApproval, Category: CatApprovals, Label: labels[KindOfferApproval],
			Title: []Text{plain("Offer to "), strong(a.CandidateName), plain(" for " + jobAt(a.JobTitle, a.Company) + " waits for your approval")},
			Why:   why, At: at, Action: Action{Kind: "review", Label: "Review", Href: candidateHref(a.CandidateID)},
			Fact: fact, DoneSays: "Off your list. The offer to " + a.CandidateName + " still waits for your approval.",
			Choices: []string{Done, Later}, Refs: refs,
		})
	}
	return out
}

// answerRows: the client's answers that nothing has followed yet (the
// application has not moved since, and no interview was arranged since).
func answerRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	for _, ans := range in.Answers {
		a, ok := in.Apps[ans.ApplicationID]
		if !ok || ans.Decision == "" || a.StageChangedAt.After(ans.At.Add(time.Minute)) { // "": taken back
			continue
		}
		if at, ok := in.Arranged[ans.ApplicationID]; ok && at.After(ans.At) {
			continue
		}
		verb, who := " rejected ", a.Company
		switch ans.Decision {
		case "approved":
			verb = " approved "
		case "question":
			verb = " has a question about "
		}
		if who == "" {
			who = "The client"
		}
		why := Ago(ans.At, now, loc)
		if c := clip(ans.Comment, 140); c != "" {
			why += ` · "` + c + `"`
		}
		// Telling the candidate, with a message drafted; never one who withdrew consent.
		action, draft := Action{Kind: "tell", Label: "Tell " + a.FirstName, Href: candidateHref(a.CandidateID)}, tellDraft(a, ans.Decision == "approved")
		if ans.Decision == "question" { // the client waits for the recruiter's reply: nothing to tell the candidate yet
			action, draft = Action{Kind: "open", Label: "Open", Href: candidateHref(a.CandidateID)}, nil
		} else if in.NoContact[a.CandidateID] {
			action, draft = Action{Kind: "open", Label: "Open", Href: candidateHref(a.CandidateID)}, nil
			why += " · Not to be contacted"
		}
		out = append(out, Item{
			// The answer is in the key: a Done on the client's question does not hide their later approval.
			Key: KindClientAnswer + ":" + ans.ID + ":" + ans.Decision, Kind: KindClientAnswer, Category: CatClients, Label: labels[KindClientAnswer],
			Title: []Text{strong(who), plain(verb), strong(a.CandidateName), plain(" for " + a.JobTitle + " on the shortlist link")},
			Why:   why, At: ans.At, Fact: ans.At, Action: action, Choices: []string{Done, Later}, Refs: appRefs(a), Draft: draft,
		})
	}
	return out
}

// tellDraft is a short message telling the candidate the client's answer
// (to meet them, or kindly not), as the bell's Tell words it, from a plain
// template; the email adds the recruiter's signature.
func tellDraft(a Application, approved bool) *Draft {
	first, client := firstName(a.CandidateName), a.Company
	if first == "" {
		first = "there"
	}
	if client == "" {
		client = "the client"
	}
	if approved {
		return &Draft{Subject: "Good news about the " + a.JobTitle + " role", Body: "Hi " + first + ",\n\nGood news: " + client +
			" would like to meet you for the " + a.JobTitle + " role. I will be in touch shortly to arrange the interview. " +
			"Could you let me know the days and times that suit you?"}
	}
	return &Draft{Subject: "An update on the " + a.JobTitle + " role", Body: "Hi " + first + ",\n\nThank you for your interest in the " +
		a.JobTitle + " role, and for your time. The client has decided not to take your application further this time. " +
		"I know this is not the news you hoped for. I will keep you in mind for other roles that suit you."}
}

var channels = map[string]string{
	"careers_page": "the careers page", "jobstreet": "JobStreet", "linkedin": "LinkedIn", "indeed": "Indeed",
	"facebook": "Facebook", "referral": "a referral", "other": "elsewhere",
}

func applicantRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	choices := []string{Done, Later}
	if in.May.Move {
		choices = []string{Done, NotAFit, Later}
	}
	for _, s := range in.Applicants {
		a, ok := in.Apps[s.ID]
		if !ok || a.Stage != "applied" {
			continue
		}
		why := Ago(s.CreatedAt, now, loc)
		if s.Channel != nil {
			if w, ok := channels[*s.Channel]; ok {
				why += ", from " + w
			}
		}
		refs := appRefs(a)
		refs.ApplicationVersion = a.Version
		out = append(out, Item{
			Key: KindNewApplicant + ":" + s.ID, Kind: KindNewApplicant, Category: CatCandidates, Label: labels[KindNewApplicant],
			Title: []Text{strong(a.CandidateName), plain(" applied for " + jobAt(a.JobTitle, a.Company))},
			Why:   why, At: s.CreatedAt, Action: Action{Kind: "screen", Label: "Screen", Href: candidateHref(a.CandidateID)},
			Fact: s.CreatedAt, DoneSays: "Off your list. " + a.CandidateName + " stays at Applied.",
			Choices: slices.Clone(choices), Refs: refs,
		})
	}
	return out
}

// When says when an interview is: "Today, 2:30 PM", "Tomorrow, 10:00 AM",
// "Mon 21 Dec, 10:00 AM" (agency time).
func When(t, now time.Time, loc *time.Location) string {
	local := t.In(loc)
	clock := local.Format("3:04 PM")
	switch DaysBetween(now, t, loc) {
	case 0:
		return "Today, " + clock
	case 1:
		return "Tomorrow, " + clock
	}
	return local.Format("Mon 2 Jan") + ", " + clock
}

func interviewRows(in Inputs, now time.Time, loc *time.Location) []Item {
	var out []Item
	for _, iv := range in.Interviews {
		a, ok := in.Apps[iv.ApplicationID]
		if !ok {
			continue
		}
		refs := appRefs(a)
		refs.InterviewID = iv.ID
		out = append(out, Item{
			Key: KindInterview + ":" + iv.ID, Kind: KindInterview, Category: CatCandidates, Label: labels[KindInterview],
			Title: []Text{strong(a.CandidateName), plain(" · " + iv.Title + " for " + jobAt(a.JobTitle, a.Company))},
			Why:   When(iv.StartsAt, now, loc), At: iv.StartsAt, Action: Action{Kind: "open", Label: "Open", Href: candidateHref(a.CandidateID)},
			Fact: iv.StartsAt, DoneSays: "Off your list. The interview stays as arranged.",
			Choices: []string{Done}, Refs: refs,
		})
	}
	for _, iv := range in.FeedbackDue {
		a, ok := in.Apps[iv.ApplicationID]
		if !ok {
			continue
		}
		refs := appRefs(a)
		refs.InterviewID = iv.ID
		out = append(out, Item{
			Key: KindFeedbackDue + ":" + iv.ID, Kind: KindFeedbackDue, Category: CatCandidates, Label: labels[KindFeedbackDue],
			Title: []Text{plain("Give your feedback on "), strong(a.CandidateName), plain(" · " + iv.Title)},
			Why:   jobAt(a.JobTitle, a.Company) + " · " + Ago(iv.EndsAt, now, loc), At: iv.EndsAt,
			Action: Action{Kind: "give_feedback", Label: "Give feedback", Href: candidateHref(a.CandidateID)},
			Fact:   iv.StartsAt, DoneSays: "Off your list. Your feedback on " + a.CandidateName + " is still to give.",
			Choices: []string{Done, Later}, Refs: refs,
		})
	}
	return out
}
