package notes

// A note's reminders (/date in it, 1.131.0): days its author is reminded of
// it, each kept as a task of theirs (automations module) due that day.

import (
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// MaxReminders is the most days one note may remind of.
const MaxReminders = 5

// reminderTitleLen is the most characters of the note a reminder's title takes.
const reminderTitleLen = 120

// CheckReminders checks a note's reminder days against today (UTC): none
// before yesterday, none more than five years and a day ahead (the day either
// side is someone else's today: behind UTC it can still be yesterday, ahead
// of it already tomorrow), at most MaxReminders. They come back as days,
// sorted, once each.
func CheckReminders(days []time.Time, today time.Time) ([]time.Time, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	if len(days) > MaxReminders {
		errs.Add("reminders", "has too many days (at most 5)")
		return nil, errs
	}
	y, m, d := today.Date()
	first, last := time.Date(y, m, d-1, 0, 0, 0, 0, time.UTC), time.Date(y+5, m, d+1, 0, 0, 0, 0, time.UTC)
	out := make([]time.Time, 0, len(days))
	for _, day := range days {
		dy, dm, dd := day.Date()
		day = time.Date(dy, dm, dd, 0, 0, 0, 0, time.UTC)
		switch {
		case day.Before(first):
			errs.Add("reminders", "has a day already past: "+day.Format(time.DateOnly))
		case day.After(last):
			errs.Add("reminders", "has a day more than 5 years ahead: "+day.Format(time.DateOnly))
		case !slices.ContainsFunc(out, day.Equal):
			out = append(out, day)
		}
	}
	slices.SortFunc(out, func(a, b time.Time) int { return a.Compare(b) })
	return out, errs
}

// dateMark is a day written in a note by /date ("📅 12 Dec 2026").
var dateMark = regexp.MustCompile(`📅\s*\d{1,2}\s+\p{L}{3,9}\s+\d{4}`)

// ReminderTitle is a reminder's title: the note's first line without its
// days, cut short; a sensitive note's words are not shown.
func ReminderTitle(body string, sensitive bool) string {
	if sensitive {
		return "Reminder: a sensitive note"
	}
	for _, line := range strings.Split(dateMark.ReplaceAllString(body, ""), "\n") {
		line = strings.Join(strings.Fields(line), " ")
		line = strings.TrimRight(strings.TrimSpace(line), ",;:-–")
		if line == "" {
			continue
		}
		if utf8.RuneCountInString(line) > reminderTitleLen {
			line = strings.TrimSpace(string([]rune(line)[:reminderTitleLen])) + "…"
		}
		return "Reminder: " + line
	}
	return "Reminder"
}
