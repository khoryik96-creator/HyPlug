package today

// Done takes a row off its person's list for good, for what it was about
// then. A row about something that goes on (candidates with no answer,
// emails waiting for an OK) is back when something new happens to it: each
// row carries its fact, a time, and the mark keeps the one it was done at.

import "time"

// noFact is the fact of a row about one thing that does not change (a task).
var noFact = time.Unix(0, 0).UTC()

// Mark is a user's mark on a row.
type Mark struct {
	Mark  string
	Until *time.Time // later: hidden until then
	Fact  *time.Time // done: what the row was about then (nil: marked before 1.259.0)
	At    time.Time  // when it was marked
}

// movable reports whether a kind's fact is a time that can be changed (an
// interview's start): any other time is new, an earlier one too.
func movable(kind string) bool {
	return kind == KindInterview || kind == KindInterviewQuiet || kind == KindFeedbackDue
}

// ahead reports whether a kind's fact is a time still to come when its row is
// done (an interview's start, the day an offer lapses): when it was marked
// says nothing about it.
func ahead(kind string) bool { return kind == KindOfferEnds || movable(kind) }

// Again reports whether something new has happened to a row since it was
// marked done: the interview is at another time; the client opened the link
// again and has been quiet for as long since; else its fact is newer than
// the one it was done at (someone else has waited 7 days, new emails came up
// for an OK, approval was asked for again, the client asked something else).
// With no fact kept, what is newer than when it was marked is new, but for a
// fact that lies ahead. The same facts never bring it back.
func Again(kind string, fact time.Time, m Mark, now time.Time) bool {
	seen := m.At
	if m.Fact != nil {
		seen = *m.Fact
	} else if ahead(kind) {
		return false
	}
	switch {
	case movable(kind):
		return !fact.Equal(seen)
	case kind == KindClientQuiet:
		return fact.After(seen) && !fact.After(now.Add(-LinkQuietDays*day))
	}
	return fact.After(seen)
}

// Shows reports whether a row shows with its mark at now: not done (unless
// something new happened since), not stopped, and not put off past now. A
// task's row is there only while the task is open, so Done does not hide it
// from who ticks tasks off: one opened again (on their tasks' page, or by
// its note) is back.
func Shows(it Item, m Mark, marked bool, now time.Time, ticks bool) bool {
	switch {
	case !marked:
		return true
	case m.Mark == Later:
		return m.Until != nil && !m.Until.After(now)
	case m.Mark == Done:
		return (it.Kind == KindTask && ticks) || Again(it.Kind, it.Fact, m, now)
	}
	return false
}

// SeenFact is the fact a row is marked done at: what the person saw, when
// the page says so (seen), never newer than the row's own, so what happened
// since they looked still brings it back.
func SeenFact(it Item, seen *time.Time) time.Time {
	if seen == nil || (!movable(it.Kind) && seen.After(it.Fact)) {
		return it.Fact
	}
	return *seen
}
