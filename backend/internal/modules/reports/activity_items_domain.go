package reports

// What is behind each activity number: the calls, CVs sent, interviews,
// placements and moves into a stage category themselves. CountActivity counts
// these, so a list always holds as many as its number says.

import (
	"slices"
	"strings"
	"time"
)

// The activities a list can be asked for; a stage category's is
// categoryPrefix and its key.
const (
	ActCalls       = "calls"
	ActCVsSent     = "cvsSent"
	ActInterviews  = "interviews"
	ActPlacements  = "placements"
	categoryPrefix = "category:"
)

// Ref is a record an activity was about: a candidate, contact, company or job.
type Ref struct{ Type, ID string }

// Item is one thing a user did.
type Item struct {
	Activity      string
	By            string
	At            time.Time
	DayOnly       bool   // At is a day: a screening call is logged by its day
	Kind          string // calls: screening, reference or call; CVs: submitted, emailed or both
	Subject       Ref    // who it was about (interviews and placements: from the application)
	ApplicationID string // the candidate on a job, when known
	JobID         string
	When          *time.Time // an interview's start; a placement's start day
}

// ItemsOf lists what each user did. A screening call is one item (its note
// is the call); a CV sent is one per candidate per day for the same user,
// however it was sent (moved to submitted and emailed: both); a candidate
// moved into a category is one per category however often. The app's own
// work (a worker, an accepted offer) is no one's. day gives the company's
// day of an instant.
func ItemsOf(f Facts, day func(time.Time) time.Time) []Item {
	var out []Item
	for _, c := range f.ScreeningCalls {
		out = append(out, Item{Activity: ActCalls, By: c.By, At: c.Day, DayOnly: true, Kind: "screening", Subject: Ref{"candidate", c.CandidateID}})
	}
	for _, n := range f.CallNotes {
		if n.Kind == "screening" && f.ScreeningNotes[n.ID] {
			continue
		}
		out = append(out, Item{Activity: ActCalls, By: n.By, At: n.At, Kind: n.Kind, Subject: Ref{n.SubjectType, n.SubjectID}})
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
// one of the four, or a category of the company's (categories).
func ValidActivity(activity string, categories []string) bool {
	switch activity {
	case ActCalls, ActCVsSent, ActInterviews, ActPlacements:
		return true
	}
	key, ok := strings.CutPrefix(activity, categoryPrefix)
	return ok && slices.Contains(categories, key)
}
