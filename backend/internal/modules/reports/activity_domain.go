package reports

// Activity against targets, as plain functions on plain values: which week or
// month a day is in, what each user did in it, their target, and the checks
// on the targets and weights a person saves.

import (
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Periods of activity targets.
const (
	Week  = "week"
	Month = "month"
)

// Custom is the period of a report over a range of days of the user's own
// (1.176.0): it has no targets.
const Custom = "custom"

// MaxRangeDays is the most days a range of one's own covers, first and last
// included.
const MaxRangeDays = 366

// RangeOf is an activity report's period and its first and last day: from..to
// when either is given (both are needed, from not after to, at most
// MaxRangeDays days), else the week or month day is in.
func RangeOf(period string, day time.Time, from, to *time.Time) (string, time.Time, time.Time, apperr.FieldErrors) {
	if from == nil && to == nil {
		if period != Month {
			period = Week
		}
		first, last := PeriodOf(period, day)
		return period, first, last, nil
	}
	var errs apperr.FieldErrors
	switch {
	case from == nil:
		errs.Add("from", "is needed with to")
	case to == nil:
		errs.Add("to", "is needed with from")
	case from.After(*to):
		errs.Add("from", "is after the end of the range")
	case to.Sub(*from) >= MaxRangeDays*24*time.Hour:
		errs.Add("from", "a range covers at most a year")
	}
	if errs != nil {
		return Custom, time.Time{}, time.Time{}, errs
	}
	return Custom, dateOf(*from), dateOf(*to), nil
}

func dateOf(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// PeriodOf returns the first and last day of the week (Monday to Sunday) or
// month that day is in.
func PeriodOf(period string, day time.Time) (time.Time, time.Time) {
	day = time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, time.UTC)
	if period == Month {
		first := time.Date(day.Year(), day.Month(), 1, 0, 0, 0, 0, time.UTC)
		return first, first.AddDate(0, 1, -1)
	}
	back := (int(day.Weekday()) + 6) % 7 // days since Monday
	first := day.AddDate(0, 0, -back)
	return first, first.AddDate(0, 0, 6)
}

// Counts are what a user did: calls with candidates and with clients,
// client meetings, internal interviews, CVs sent to clients, interviews arranged, placements
// recorded, and candidates moved into a stage of each category (by category
// key).
type Counts struct {
	Calls, ClientCalls, ClientMeetings, InternalInterviews, CVsSent, Interviews, Placements int
	Categories                                                                              map[string]int
}

// Goal is a target for each activity; nil when none is set for it. A
// category without a target is left out of Categories.
type Goal struct {
	Calls, ClientCalls, ClientMeetings, InternalInterviews, CVsSent, Interviews, Placements *int
	Categories                                                                              map[string]int
}

// Facts are what users did in a period, as read from other modules.
type Facts struct {
	ScreeningCalls []ScreeningCall
	CallNotes      []CallNote
	ScreeningNotes map[string]bool // notes written with one of the ScreeningCalls: the call itself
	Submitted      []CVSent
	Emailed        []CVSent
	Interviews     []Done
	Placements     []Done
	CategoryMoves  []CategoryMove
}

// CategoryMove is a user moving an application (a candidate on a job) into a
// stage of a category.
type CategoryMove struct {
	By, ApplicationID, CandidateID, JobID, Category string
	At                                              time.Time
}

// CountActivity adds up each user's activity: the items ItemsOf lists, so
// each number is its list's length.
func CountActivity(f Facts, day func(time.Time) time.Time) map[string]*Counts {
	return countItems(ItemsOf(f, day))
}

// countItems adds up each user's items.
func countItems(items []Item) map[string]*Counts {
	out := map[string]*Counts{}
	for _, it := range items {
		c := out[it.By]
		if c == nil {
			c = &Counts{}
			out[it.By] = c
		}
		switch it.Activity {
		case ActCalls:
			c.Calls++
		case ActClientCalls:
			c.ClientCalls++
		case ActClientMeetings:
			c.ClientMeetings++
		case ActInternalInterviews:
			c.InternalInterviews++
		case ActCVsSent:
			c.CVsSent++
		case ActInterviews:
			c.Interviews++
		case ActPlacements:
			c.Placements++
		default:
			if c.Categories == nil {
				c.Categories = map[string]int{}
			}
			c.Categories[strings.TrimPrefix(it.Activity, categoryPrefix)]++
		}
	}
	return out
}

// Target is a target for a user (UserID nil: everyone without their own) for
// a week or month.
type Target struct {
	UserID *string
	Period string
	Goal   Goal
}

// TargetFor is the user's own target for the period, else the one for
// everyone; false when neither is set.
func TargetFor(targets []Target, userID, period string) (Goal, bool) {
	var everyone *Goal
	for _, t := range targets {
		if t.Period != period {
			continue
		}
		if t.UserID != nil && *t.UserID == userID {
			return t.Goal, true
		}
		if t.UserID == nil {
			g := t.Goal
			everyone = &g
		}
	}
	if everyone != nil {
		return *everyone, true
	}
	return Goal{}, false
}

// StageWeight is how likely an application at a stage is to be placed (and
// the fee paid), and the month its fee is expected in (months from this one).
type StageWeight struct {
	Stage       string
	Percent     int
	MonthsAhead int
}

// ForecastStages are the stages the forecast counts, in order.
var ForecastStages = []string{"submitted", "interview", "offer", "placed"}

// DefaultWeights are the weights until a company sets its own.
var DefaultWeights = []StageWeight{
	{Stage: "submitted", Percent: 10, MonthsAhead: 2},
	{Stage: "interview", Percent: 30, MonthsAhead: 1},
	{Stage: "offer", Percent: 70, MonthsAhead: 0},
	{Stage: "placed", Percent: 100, MonthsAhead: 0},
}

// Weights are the company's saved weights over the defaults, in stage order.
func Weights(saved []StageWeight) []StageWeight {
	out := append([]StageWeight{}, DefaultWeights...)
	for _, s := range saved {
		for i := range out {
			if out[i].Stage == s.Stage {
				out[i] = s
			}
		}
	}
	return out
}

// CheckSettings checks targets and weights a person saves: one target per
// user (or everyone) and period, each number in range, and known stages.
// activeUsers are the company's users a target may be for; categories are the
// company's stage categories a target may be set for.
func CheckSettings(targets []Target, weights []StageWeight, activeUsers, categories map[string]bool) apperr.FieldErrors {
	var errs apperr.FieldErrors
	seen := map[string]bool{}
	for i, t := range targets {
		at := "targets." + strconv.Itoa(i) + "."
		if t.Period != Week && t.Period != Month {
			errs.Add(at+"period", "must be week or month")
		}
		who := ""
		if t.UserID != nil {
			who = *t.UserID
			if !activeUsers[who] {
				errs.Add(at+"userId", "is not an active user of this company")
			}
		}
		if seen[who+"|"+t.Period] {
			errs.Add(at+"userId", "already has a target for this period")
		}
		seen[who+"|"+t.Period] = true
		names := []string{"calls", "clientCalls", "clientMeetings", "internalInterviews", "cvsSent", "interviews", "placements"}
		for j, v := range []*int{t.Goal.Calls, t.Goal.ClientCalls, t.Goal.ClientMeetings, t.Goal.InternalInterviews, t.Goal.CVsSent, t.Goal.Interviews, t.Goal.Placements} {
			if v != nil && (*v < 0 || *v > 100000) {
				errs.Add(at+"goal."+names[j], "between 0 and 100000")
			}
		}
		for key, v := range t.Goal.Categories {
			switch {
			case !categories[key]:
				errs.Add(at+"goal.categories."+key, "is not one of the company's stage categories")
			case v < 0 || v > 100000:
				errs.Add(at+"goal.categories."+key, "between 0 and 100000")
			}
		}
	}
	stages := map[string]bool{}
	for i, w := range weights {
		at := "stageWeights." + strconv.Itoa(i) + "."
		known := false
		for _, s := range ForecastStages {
			known = known || s == w.Stage
		}
		switch {
		case !known:
			errs.Add(at+"stage", "must be submitted, interview, offer or placed")
		case stages[w.Stage]:
			errs.Add(at+"stage", "is given twice")
		}
		stages[w.Stage] = true
		if w.Percent < 0 || w.Percent > 100 {
			errs.Add(at+"percent", "between 0 and 100")
		}
		if w.MonthsAhead < 0 || w.MonthsAhead > 12 {
			errs.Add(at+"monthsAhead", "between 0 and 12")
		}
	}
	return errs
}
