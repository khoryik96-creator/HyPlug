package today

// The rows' shared rules, as plain functions on plain values: no database,
// no HTTP. Each kind of row is made in rows_*.go.

import (
	"cmp"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// The kinds of row.
const (
	KindOfferEnds      = "offer_ends"
	KindClientAnswer   = "client_answer"
	KindNewApplicant   = "new_applicant"
	KindInterview      = "interview"
	KindOfferApproval  = "offer_approval"
	KindClientQuiet    = "client_quiet"
	KindNoFeedback     = "no_feedback"
	KindInterviewQuiet = "interview_quiet"
	KindFeedbackDue    = "feedback_due"
	KindMention        = "mention"
	KindTask           = "task"
	KindAutomation     = "automation_approval"
	KindLeadFollowUp   = "lead_follow_up"
	KindPossibleMatch  = "possible_match"
	KindCallAgain      = "call_again"
	KindLeadPitch      = "lead_pitch"
)

// labels are the kinds' tags, on the list and in the Archive (a task's can
// also be Reminder or Call back: taskLabel).
var labels = map[string]string{
	KindOfferEnds: "Offer ends", KindClientAnswer: "Client answered", KindNewApplicant: "New applicant", KindInterview: "Interview",
	KindOfferApproval: "To approve", KindClientQuiet: "Client quiet", KindNoFeedback: "No feedback", KindInterviewQuiet: "No feedback",
	KindMention: "You were mentioned", KindTask: "Task", KindFeedbackDue: "Your feedback", KindAutomation: "To approve",
	KindLeadFollowUp: "Follow up", KindPossibleMatch: "Possible match", KindCallAgain: "Worth a call",
	KindLeadPitch: "Worth a pitch",
}

// The filters.
const (
	CatCandidates = "candidates"
	CatClients    = "clients"
	CatApprovals  = "approvals"
	CatTasks      = "tasks"
)

// The choices beside a row's main button.
const (
	Done    = "done"
	Later   = "later"
	Stop    = "stop"
	NotAFit = "not_a_fit"
)

// Sent is how a lead's follow-up is finished (its Done), and a candidate
// pitched to its company.
const Sent = "sent"

// Settings of the list (the defaults the owner approved).
const (
	Shown          = 30 // rows listed at most
	ApplicantDays  = 3  // new applicants: who applied in the last 3 days
	AnswerDays     = 7  // the client's answers of the last 7 days
	MentionDays    = 7
	MatchDays      = 7  // who Bola found for the user's jobs in the last 7 days
	CallAgainJobs  = 3  // people worth a call again: for at most 3 jobs at a time (the next once one is done)
	PitchLeads     = 3  // candidates worth pitching: to at most 3 companies at a time, for one ad of each (the next once one is done)
	LinkQuietDays  = 3  // a client opened a link 3 or more days ago and has not answered
	SubmittedDays  = 7  // at Submitted 7 or more days with no answer
	InterviewDays  = 2  // an interview 2 or more days ago with no feedback
	QuietUpTo      = 30 // ... and at most 30 days ago
	InterviewAhead = 14 // interviews today and in the next 14 days
	OfferDays      = 2  // offers that lapse today, tomorrow or in 2 days
	KeptDays       = 30 // how long the Archive keeps what was finished
	DoneShown      = 50 // of today's finished things, listed beside the list
)

// Text is part of a row's title; Strong parts are shown in bold.
type Text struct {
	Text   string
	Strong bool
}

// Action is a row's main button: what it does, its words and where it opens.
type Action struct{ Kind, Label, Href string }

// Draft is a chaser drafted from a plain template, for the email composer.
type Draft struct{ ContactID, ContactName, To, Subject, Body string }

// Refs is what a row is about (only those that apply).
type Refs struct {
	CandidateID, ApplicationID, JobID, CompanyID, ContactID, LinkID string
	TaskID, InterviewID, OfferID, NoteID, LeadID, AutomationID      string
	ApplicationVersion, LeadVersion                                 int
}

// Item is one row of the list.
type Item struct {
	Key, Kind, Category, Label string
	Title                      []Text
	Why                        string
	At                         time.Time
	Due                        *time.Time
	Fact                       time.Time // what it is about, as a time: only something newer brings it back once done (facts.go)
	DoneSays                   string    // what to say after Done when the work itself is still to do
	Number                     int       // how many it is about (emails, candidates), for the Archive's line; 0: one
	Action                     Action
	Choices                    []string
	Refs                       Refs
	Draft                      *Draft
	People                     []string // the candidates it names (a row about several names them in Why), for Bola to take out
	Of                         string   // the company it is about, when its rows show one at a time (fewAtOnce); "": they need not
}

// tier is where a kind ranks: lower first. Within a tier, what is due
// soonest comes first (soonFirst), else the newest.
var tier = map[string]struct {
	rank      int
	soonFirst bool
}{
	KindOfferEnds: {1, true}, KindClientAnswer: {2, false}, KindNewApplicant: {3, false}, KindInterview: {4, true},
	KindOfferApproval: {5, true}, KindClientQuiet: {6, true}, KindNoFeedback: {7, true}, KindInterviewQuiet: {8, true},
	KindFeedbackDue: {9, true}, KindMention: {10, false}, KindTask: {11, true}, KindAutomation: {12, true},
	KindLeadFollowUp: {13, true}, KindPossibleMatch: {14, false}, KindCallAgain: {15, false}, KindLeadPitch: {16, false},
}

// later rows (an interview after today, a task due after today) come after all the rest.
const laterRank = 20

// Rank sorts rows best first: the kinds in their order (an offer about to
// lapse, the client's answers, new applicants, today's interviews, offers
// to approve, what has gone quiet, feedback owed, mentions, tasks due,
// emails to approve, lead follow-ups, who Bola found for a job, who is worth
// a call again for one, who is worth pitching to a company: clients first,
// as made), then what is not due today (interviews and tasks on later days,
// soonest first).
func Rank(items []Item, today time.Time, loc *time.Location) {
	end := today.AddDate(0, 0, 1)
	rank := func(it Item) int {
		switch {
		case it.Kind == KindInterview && !it.At.In(loc).Before(time.Date(end.Year(), end.Month(), end.Day(), 0, 0, 0, 0, loc)):
			return laterRank
		case it.Kind == KindTask && it.Due != nil && it.Due.After(today):
			return laterRank
		}
		return tier[it.Kind].rank
	}
	slices.SortStableFunc(items, func(a, b Item) int {
		ra, rb := rank(a), rank(b)
		if ra != rb {
			return cmp.Compare(ra, rb)
		}
		if a.Kind == b.Kind && a.Kind != KindLeadPitch && !a.At.Equal(b.At) {
			if ra == laterRank || tier[a.Kind].soonFirst {
				return a.At.Compare(b.At)
			}
			return b.At.Compare(a.At)
		}
		if ra == laterRank && !a.At.Equal(b.At) {
			return a.At.Compare(b.At)
		}
		return 0 // as made (e.g. the jobs with most waiting first)
	})
}

// Counts is how many rows there are in all and in each filter.
type Counts struct{ All, Candidates, Clients, Approvals, Tasks int }

// Count counts rows per filter.
func Count(items []Item) Counts {
	c := Counts{All: len(items)}
	for _, it := range items {
		switch it.Category {
		case CatCandidates:
			c.Candidates++
		case CatClients:
			c.Clients++
		case CatApprovals:
			c.Approvals++
		case CatTasks:
			c.Tasks++
		}
	}
	return c
}

var keyPattern = regexp.MustCompile(`^([a-z_]{1,30}):[A-Za-z0-9_:.-]{1,200}$`)

// chasers are the kinds whose rows carry a chaser: only they can be stopped.
var chasers = []string{KindClientQuiet, KindNoFeedback, KindInterviewQuiet}

// CheckMark checks a mark asked for on a row's key and returns the row's kind.
func CheckMark(key, mark string) (string, error) {
	var errs apperr.FieldErrors
	m := keyPattern.FindStringSubmatch(key)
	kind := ""
	if m != nil {
		kind = m[1]
	}
	switch {
	case m == nil, tier[kind].rank == 0:
		errs.Add("key", "is not a row of the Today list")
	case kind == KindLeadFollowUp && (mark == Later || mark == Stop):
		errs.Add("mark", "a lead's Later and Stop are its own (on the lead)")
	case mark == Stop && !slices.Contains(chasers, kind):
		errs.Add("mark", "only a chaser can be stopped")
	case mark == NotAFit && kind != KindNewApplicant:
		errs.Add("mark", "only a new applicant can be marked not a fit")
	}
	if !slices.Contains([]string{Done, Later, Stop, NotAFit}, mark) {
		errs.Add("mark", "must be done, later, stop or not_a_fit")
	}
	return kind, errs.Err()
}

// The times Later puts a row off until.
const (
	LaterToday = "later_today"
	Tomorrow   = "tomorrow"
	NextWeek   = "next_week"
)

// morning is when a row put off to another day comes back (agency time).
const morning = 8

// LaterUntil is when a row put off at now comes back: later today in 3
// hours, tomorrow at 8:00, next week on Monday at 8:00 (in loc); tomorrow
// when not said.
func LaterUntil(when string, now time.Time, loc *time.Location) (time.Time, error) {
	local := now.In(loc)
	y, mo, d := local.Date()
	switch when {
	case LaterToday:
		return now.Add(3 * time.Hour), nil
	case Tomorrow, "":
		return time.Date(y, mo, d+1, morning, 0, 0, 0, loc), nil
	case NextWeek:
		days := (8 - int(local.Weekday())) % 7
		if days == 0 {
			days = 7
		}
		return time.Date(y, mo, d+days, morning, 0, 0, 0, loc), nil
	}
	var errs apperr.FieldErrors
	errs.Add("later", "must be later_today, tomorrow or next_week")
	return time.Time{}, errs.Err()
}

// Day is the agency's day of a moment (midnight UTC, as due days are kept).
func Day(t time.Time, loc *time.Location) time.Time {
	y, m, d := t.In(loc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

// DayStart is when the agency's day of a moment began, and the next day's.
func DayStart(t time.Time, loc *time.Location) (time.Time, time.Time) {
	y, m, d := t.In(loc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, loc), time.Date(y, m, d+1, 0, 0, 0, 0, loc)
}

// Ago says how long ago a moment was: "just now", "35 minutes ago", "2
// hours ago", "yesterday", "4 days ago".
func Ago(t, now time.Time, loc *time.Location) string {
	d := now.Sub(t)
	switch {
	case d < time.Minute:
		return "just now"
	case d < time.Hour:
		return plural(int(d/time.Minute), "minute") + " ago"
	case d < 12*time.Hour || Day(t, loc).Equal(Day(now, loc)):
		return plural(int(d/time.Hour), "hour") + " ago"
	}
	return daysAgo(max(DaysBetween(t, now, loc), 1))
}

// daysAgo names a day not long past: "today", "yesterday", "4 days ago".
func daysAgo(days int) string {
	switch {
	case days <= 0:
		return "today"
	case days == 1:
		return "yesterday"
	}
	return plural(days, "day") + " ago"
}

// DaysBetween is how many of the agency's days lie between two moments.
func DaysBetween(from, to time.Time, loc *time.Location) int {
	return int(Day(to, loc).Sub(Day(from, loc)).Hours() / 24)
}

// DaysWord names a day near today: "today", "tomorrow", "in 2 days".
func DaysWord(days int) string {
	switch days {
	case 0:
		return "today"
	case 1:
		return "tomorrow"
	}
	return fmt.Sprintf("in %d days", days)
}

func plural(n int, word string) string {
	if n == 1 {
		return "1 " + word
	}
	return fmt.Sprintf("%d %ss", n, word)
}

// firstName is the first word of a name ("" stays "").
func firstName(name string) string {
	if f := strings.Fields(name); len(f) > 0 {
		return f[0]
	}
	return ""
}

// clip shortens words to at most n letters, on one line.
func clip(s string, n int) string {
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); len(r) > n {
		return strings.TrimSpace(string(r[:n-1])) + "…"
	}
	return s
}

// jobAt is "Finance Manager · Maju Foods" (without the company when unknown).
func jobAt(title, company string) string {
	if company == "" {
		return title
	}
	return title + " · " + company
}

func strong(s string) Text { return Text{Text: s, Strong: true} }
func plain(s string) Text  { return Text{Text: s} }

func candidateHref(id string) string { return "#/candidates/" + id }
func jobHref(id string) string       { return "#/jobs/" + id }

// callAgainHref opens the job on who is worth a call again for it.
func callAgainHref(id string) string { return jobHref(id) + "?show=call-again" }

func leadHref(id string) string { return "#/leads?lead=" + id }

// pitchHref opens the lead on the email pitching the candidate to its company.
func pitchHref(leadID, candidateID string) string {
	return leadHref(leadID) + "&pitch=" + candidateID
}
