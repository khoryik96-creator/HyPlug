package notes

import (
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestRemindersAreDaysFromYesterdayToFiveYearsAhead(t *testing.T) {
	today := time.Date(2026, 12, 4, 15, 0, 0, 0, time.UTC)
	d := func(y int, m time.Month, day int) time.Time { return time.Date(y, m, day, 0, 0, 0, 0, time.UTC) }
	got, errs := CheckReminders([]time.Time{d(2026, 12, 9), d(2026, 12, 3), d(2026, 12, 9)}, today)
	assert.Empty(t, errs)
	assert.Equal(t, []time.Time{d(2026, 12, 3), d(2026, 12, 9)}, got, "sorted, once each; yesterday allowed (a time zone behind UTC)")
	_, errs = CheckReminders([]time.Time{d(2026, 12, 2)}, today)
	assert.Len(t, errs, 1, "already past")
	_, errs = CheckReminders([]time.Time{d(2031, 12, 5)}, today)
	assert.Empty(t, errs, "five years from the day of a time zone ahead of UTC, already the 5th there")
	_, errs = CheckReminders([]time.Time{d(2031, 12, 6)}, today)
	assert.Len(t, errs, 1, "more than 5 years ahead")
	_, errs = CheckReminders(make([]time.Time, 6), today)
	assert.Len(t, errs, 1, "at most 5")
}

func TestAReminderIsTitledByTheNotesFirstLine(t *testing.T) {
	assert.Equal(t, "Reminder: Call back about the offer", ReminderTitle("\n  Call back about the offer 📅 12 Dec 2026\nThen the CV", false))
	assert.Equal(t, "Reminder: Chase references", ReminderTitle("📅 1 Jan 2027 Chase   references", false))
	assert.Equal(t, "Reminder", ReminderTitle("📅 1 Jan 2027", false), "only a day")
	assert.Equal(t, "Reminder: a sensitive note", ReminderTitle("Salary RM 9,000", true))
	assert.Equal(t, "Reminder: RFL: wants regional scope", ReminderTitle("Call on 8 Dec 2026 by Hafiz\n\nRFL: wants regional scope 📅 20 Dec 2026", false),
		"a call logged later: its \"Call on … by …\" header is not what it says")
	long := ReminderTitle(strings.Repeat("word ", 40), false)
	assert.LessOrEqual(t, len([]rune(long)), len("Reminder: ")+121)
	assert.Contains(t, long, "…")
}

func TestAnEditRemindsOnlyOfDaysTheNoteDoesNotYet(t *testing.T) {
	d := func(day int) time.Time { return time.Date(2026, 12, day, 0, 0, 0, 0, time.UTC) }
	set := []time.Time{d(14), time.Date(2026, 12, 20, 0, 0, 0, 0, time.FixedZone("MYT", 8*3600))} // as read back
	add, errs := NewReminders([]time.Time{d(14), d(16), d(20)}, set)
	assert.Empty(t, errs)
	assert.Equal(t, []time.Time{d(16)}, add, "a day it reminds of already (done or not) is never set twice")
	add, errs = NewReminders([]time.Time{d(14)}, set)
	assert.Empty(t, errs)
	assert.Empty(t, add, "nothing new")
	_, errs = NewReminders([]time.Time{d(15), d(16), d(17)}, set)
	assert.Empty(t, errs, "five in all")
	_, errs = NewReminders([]time.Time{d(15), d(16), d(17), d(18)}, set)
	assert.Len(t, errs, 1, "at most 5 in all, those it reminds of included")
}
