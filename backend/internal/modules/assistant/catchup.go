package assistant

// Catch me up (1.189.0): a candidate's or a job's recent history that is not
// sensitive (notes and calls, interview feedback, the client's comments on
// shortlist links, stage moves, the asker's open tasks), for the AI to put in
// four short parts, or, with the AI off, as data the page puts in the same
// four parts. Pure functions: what the AI may see, what was read, the plain
// catch-up.

import (
	"fmt"
	"slices"
	"strings"
	"time"
)

// CatchUpDays is how far back Catch me up reads.
const CatchUpDays = 90

// KindCatchUp is the kind of answer Catch me up is.
const KindCatchUp = "catch_up"

// History is a record's recent history as the asking user may see it, none
// of it sensitive (internal/app gathers it from the notes, pipeline,
// interviews, shortlists and automations modules). Each list newest first,
// but Tasks: soonest due first.
type History struct {
	Notes         []HistoryNote
	Replies       []HistoryReply
	Moves         []HistoryMove
	Interviews    []HistoryInterview
	ClientAnswers []HistoryClientAnswer
	Tasks         []HistoryTask
	// People are the candidates the history may name (a job's pipeline), to
	// take their names out of what the AI sees.
	People []Person
	// NotRead are the kinds the asker may not see (their permissions): the
	// AI is told they were not read, never that there were none.
	NotRead Kinds
}

// Kinds says, for each kind of history, yes or no.
type Kinds struct{ Notes, Moves, Interviews, ClientAnswers, Tasks bool }

// Person is a candidate on a job's pipeline.
type Person struct{ ID, Name string }

// HistoryNote is a note or a call's note that is not sensitive.
type HistoryNote struct {
	Kind    string // the note's kind: general, screening, call...
	Body    string
	At      time.Time
	Outcome string // how a call ended (interested, call_back...; 1.195.0); "" when none
}

// HistoryReply is what a colleague replied under a note that is not
// sensitive (1.305.0): read apart from the notes, it is no contact with anyone.
type HistoryReply struct {
	NoteKind string // the kind of the note it is under
	Body     string
	At       time.Time
}

// OnJob is which candidate, on which job, an item is about.
type OnJob struct {
	ApplicationID, CandidateID, CandidateName, JobTitle, CompanyName string
}

// HistoryMove is an application added (From nil) or moved to a stage.
type HistoryMove struct {
	OnJob
	From                     *string
	To                       string
	FromStepName, ToStepName *string // the job's own stages, when recorded
	At                       time.Time
}

// HistoryInterview is an interview, with the feedback the user may see.
type HistoryInterview struct {
	OnJob
	Title    string
	StartsAt time.Time
	Status   string // scheduled, completed, cancelled, no_show
	Feedback []HistoryFeedback
}

// HistoryFeedback is one interviewer's feedback.
type HistoryFeedback struct {
	Recommendation string // strong_yes, yes, no, strong_no
	Comments       *string
	At             time.Time
}

// HistoryClientAnswer is the client's answer on a shortlist link.
type HistoryClientAnswer struct {
	OnJob
	Decision string // approved, rejected or question
	Comment  string // "" when none (with a question: the question)
	At       time.Time
}

// HistoryTask is one of the asker's open tasks or reminders on the record.
type HistoryTask struct {
	Title string
	DueOn time.Time // a day (midnight UTC)
}

// Most of each kind of history Catch me up reads (the newest), and of each
// text, in characters.
const (
	maxCatchUpNotes      = 20
	maxCatchUpReplies    = 20
	maxCatchUpMoves      = 40
	maxCatchUpInterviews = 20
	maxCatchUpAnswers    = 20
	maxCatchUpTasks      = 20
	maxCatchUpNoteText   = 1200
	maxCatchUpComment    = 800
)

// callKinds are the kinds of note that are a call or a meeting.
var callKinds = []string{"screening", "call", "reference", "bd_call", "update_call", "client_meeting", "internal_interview"}

// IsCall reports whether a note's kind is a call or a meeting.
func IsCall(kind string) bool { return slices.Contains(callKinds, kind) }

// Capped is the history Catch me up reads: the newest of each kind, up to its
// limit.
func Capped(h History) History {
	h.Notes = h.Notes[:min(len(h.Notes), maxCatchUpNotes)]
	h.Replies = h.Replies[:min(len(h.Replies), maxCatchUpReplies)]
	h.Moves = h.Moves[:min(len(h.Moves), maxCatchUpMoves)]
	h.Interviews = h.Interviews[:min(len(h.Interviews), maxCatchUpInterviews)]
	h.ClientAnswers = h.ClientAnswers[:min(len(h.ClientAnswers), maxCatchUpAnswers)]
	h.Tasks = h.Tasks[:min(len(h.Tasks), maxCatchUpTasks)]
	return h
}

// Counts is how much of each kind of history was read.
type Counts struct {
	Notes, Calls, Replies, Interviews, StageMoves, ClientComments, Tasks int
}

// CountsOf counts what a history holds.
func CountsOf(h History) Counts {
	c := Counts{Replies: len(h.Replies), Interviews: len(h.Interviews), StageMoves: len(h.Moves), ClientComments: len(h.ClientAnswers), Tasks: len(h.Tasks)}
	for _, n := range h.Notes {
		if IsCall(n.Kind) {
			c.Calls++
		} else {
			c.Notes++
		}
	}
	return c
}

// ReadText says what was read: "6 notes, 2 calls, 1 interview, 4 stage
// moves" (none of a kind: left out; nothing at all: "nothing").
func ReadText(c Counts) string {
	var parts []string
	for _, p := range []struct {
		n           int
		one, plural string
	}{
		{c.Notes, "note", "notes"}, {c.Calls, "call", "calls"}, {c.Replies, "reply", "replies"},
		{c.Interviews, "interview", "interviews"}, {c.StageMoves, "stage move", "stage moves"},
		{c.ClientComments, "client comment", "client comments"}, {c.Tasks, "open task", "open tasks"},
	} {
		switch {
		case p.n == 1:
			parts = append(parts, "1 "+p.one)
		case p.n > 1:
			parts = append(parts, fmt.Sprintf("%d %s", p.n, p.plural))
		}
	}
	if len(parts) == 0 {
		return "nothing"
	}
	return strings.Join(parts, ", ")
}

// Plain is Catch me up without the AI: the parts of the history that fill
// its four parts on the page.
type Plain struct {
	Since         time.Time
	Read          Counts
	ReadText      string
	Moves         []HistoryMove // the latest of each application, newest first
	LastContact   *HistoryNote  // the newest note or call
	NextInterview *HistoryInterview
	ClientAnswers []HistoryClientAnswer
	Tasks         []PlainTask
}

// PlainTask is an open task, and whether it is overdue.
type PlainTask struct {
	HistoryTask
	Overdue bool
}

// Most of each list the plain catch-up shows.
const (
	maxPlainMoves   = 5
	maxPlainAnswers = 3
	maxPlainTasks   = 5
)

// PlainCatchUp is the plain catch-up of a history read since then, at now
// in the company's time zone (for what is overdue).
func PlainCatchUp(h History, since, now time.Time, zone *time.Location) Plain {
	h = Capped(h)
	c := CountsOf(h)
	out := Plain{Since: since, Read: c, ReadText: ReadText(c)}
	seen := map[string]bool{}
	for _, m := range h.Moves {
		if !seen[m.ApplicationID] && len(out.Moves) < maxPlainMoves {
			seen[m.ApplicationID] = true
			out.Moves = append(out.Moves, m)
		}
	}
	if len(h.Notes) > 0 {
		n := h.Notes[0]
		out.LastContact = &HistoryNote{Kind: n.Kind, At: n.At, Outcome: n.Outcome} // never its words
	}
	for i := range h.Interviews { // the latest first: the last one to come is the soonest
		iv := h.Interviews[i]
		if iv.Status == "scheduled" && iv.StartsAt.After(now) {
			iv.Feedback = nil
			out.NextInterview = &iv
		}
	}
	for _, a := range h.ClientAnswers[:min(len(h.ClientAnswers), maxPlainAnswers)] {
		a.Comment = ""
		out.ClientAnswers = append(out.ClientAnswers, a)
	}
	today := day(now.In(zoneOr(zone)))
	for _, t := range h.Tasks[:min(len(h.Tasks), maxPlainTasks)] {
		out.Tasks = append(out.Tasks, PlainTask{HistoryTask: t, Overdue: t.DueOn.Before(today)})
	}
	return out
}

// day is a moment's calendar day as a date (midnight UTC), as tasks keep it.
func day(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func zoneOr(z *time.Location) *time.Location {
	if z == nil {
		return time.UTC
	}
	return z
}
