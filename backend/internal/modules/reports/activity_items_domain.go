package reports

// What is behind each activity number: the calls with candidates and with
// clients, client meetings, internal interviews, CVs sent, interviews, placements and moves
// into a stage category themselves. CountActivity counts
// these, so a list always holds as many as its number says.

import (
	"slices"
	"strings"
	"time"
)

// The activities a list can be asked for; a stage category's is
// categoryPrefix and its key.
const (
	ActCalls              = "calls" // with candidates
	ActClientCalls        = "clientCalls"
	ActClientMeetings     = "clientMeetings"
	ActInternalInterviews = "internalInterviews"
	ActCVsSent            = "cvsSent"
	ActInterviews         = "interviews"
	ActPlacements         = "placements"
	categoryPrefix        = "category:"
)

// The note kinds of a screening call, an update call, an internal interview
// and a meeting with a client.
const (
	KindScreening         = "screening"
	KindUpdateCall        = "update_call"
	KindInternalInterview = "internal_interview"
	KindClientMeeting     = "client_meeting"
)

// callActivity is what a call note counts as: an internal interview, a
// client meeting, a call with a candidate, or else a call with a client (a
// contact, or about a company or job).
func callActivity(n CallNote) string {
	switch {
	case n.Kind == KindInternalInterview:
		return ActInternalInterviews
	case n.Kind == KindClientMeeting:
		return ActClientMeetings
	case n.SubjectType == "candidate":
		return ActCalls
	default:
		return ActClientCalls
	}
}

// Ref is a record an activity was about: a candidate, contact, company or job.
type Ref struct{ Type, ID string }

// Item is one thing a user did.
type Item struct {
	Activity      string
	By            string
	At            time.Time
	DayOnly       bool   // At is a day: a screening call is logged by its day, as an update call made on another
	Kind          string // calls: the note's kind; CVs: submitted, emailed or both
	Subject       Ref    // who it was about (interviews and placements: from the application)
	ApplicationID string // the candidate on a job, when known
	JobID         string
	When          *time.Time  // an interview's start; a placement's start day
	Fee           *MoneyTotal // a placement's in a performance list (nil when none, or hidden)
	NoteID        string      // a call's note: one item for each person credited with it
	With          []string    // the others credited with it (several joined a meeting or interview)
}

// withCall: a note of a kind that may have been written with one of the
// ScreeningCalls, which is then the call.
func withCall(n CallNote) bool { return n.Kind == KindScreening || n.Kind == KindUpdateCall }

// ItemsOf lists what each user did. A screening call, or an update call
// recorded as one is, is one item (its note is the call); a client meeting or internal interview is one for its writer
// and one for each who joined it (Credited); a CV sent is one per candidate per day for the same user,
// however it was sent (moved to submitted and emailed: both); a candidate
// moved into a category is one per category however often. The app's own
// work (a worker, an accepted offer) is no one's. day gives the company's
// day of an instant.
func ItemsOf(f Facts, day func(time.Time) time.Time) []Item {
	var out []Item
	for _, c := range f.ScreeningCalls {
		it := Item{Activity: ActCalls, By: c.By, At: c.Day, DayOnly: true, Kind: c.Kind, Subject: Ref{"candidate", c.CandidateID}}
		if c.Kind == KindUpdateCall && day(c.LoggedAt).Equal(c.Day) { // with its time, as an update call that is a note alone
			it.At, it.DayOnly = c.LoggedAt, false
		}
		out = append(out, it)
	}
	for _, n := range f.CallNotes {
		if withCall(n) && f.ScreeningNotes[n.ID] {
			continue
		}
		credited := Credited(n)
		for _, by := range credited { // each who joined, as its writer (1.155.0)
			out = append(out, Item{Activity: callActivity(n), By: by, At: n.At, Kind: n.Kind, Subject: Ref{n.SubjectType, n.SubjectID},
				NoteID: n.ID, With: others(credited, by)})
		}
	}
	sent := map[string]int{} // by, candidate and day: the item
	addCV := func(cv CVSent, how string) {
		key := cv.By + "|" + cv.CandidateID + "|" + day(cv.At).Format(time.DateOnly)
		if i, ok := sent[key]; ok {
			if out[i].Kind != how {
				out[i].Kind = "both"
			}
			if out[i].ApplicationID == "" {
				out[i].ApplicationID, out[i].JobID = cv.ApplicationID, cv.JobID
			}
			return
		}
		sent[key] = len(out)
		out = append(out, Item{Activity: ActCVsSent, By: cv.By, At: cv.At, Kind: how, Subject: Ref{"candidate", cv.CandidateID},
			ApplicationID: cv.ApplicationID, JobID: cv.JobID})
	}
	for _, cv := range f.Submitted {
		addCV(cv, "submitted")
	}
	for _, cv := range f.Emailed {
		addCV(cv, "emailed")
	}
	for _, d := range f.Interviews {
		when := d.When
		out = append(out, Item{Activity: ActInterviews, By: d.By, At: d.At, ApplicationID: d.ApplicationID, When: &when})
	}
	for _, d := range f.Placements {
		when := d.When
		out = append(out, Item{Activity: ActPlacements, By: d.By, At: d.At, ApplicationID: d.ApplicationID, When: &when})
	}
	moved := map[string]bool{}
	for _, m := range f.CategoryMoves {
		key := m.By + "|" + m.CandidateID + "|" + m.Category
		if moved[key] {
			continue
		}
		moved[key] = true
		out = append(out, Item{Activity: categoryPrefix + m.Category, By: m.By, At: m.At, Subject: Ref{"candidate", m.CandidateID},
			ApplicationID: m.ApplicationID, JobID: m.JobID})
	}
	return slices.DeleteFunc(out, func(it Item) bool { return !isPerson(it.By) })
}

// ValidActivity reports whether activity is one a list can be asked for:
// one of the activities, or a category of the company's (categories).
func ValidActivity(activity string, categories []string) bool {
	switch activity {
	case ActCalls, ActClientCalls, ActClientMeetings, ActInternalInterviews, ActCVsSent, ActInterviews, ActPlacements:
		return true
	}
	key, ok := strings.CutPrefix(activity, categoryPrefix)
	return ok && slices.Contains(categories, key)
}

// ValidPerfMetric reports whether metric is one a performance list can be
// asked for: one of its numbers, or a category of the company's (categories).
func ValidPerfMetric(metric string, categories []string) bool {
	switch metric {
	case ActCalls, ActClientCalls, ActClientMeetings, ActInternalInterviews, ActCVsSent, ActPlacements:
		return true
	}
	key, ok := strings.CutPrefix(metric, categoryPrefix)
	return ok && slices.Contains(categories, key)
}
