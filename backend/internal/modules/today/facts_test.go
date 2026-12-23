package today

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
)

func TestARowDoneComesBackOnlyForSomethingNew(t *testing.T) {
	at := func(days int) time.Time { return now.AddDate(0, 0, days) }
	done := func(fact time.Time) Mark { return Mark{Mark: Done, Fact: &fact, At: now.Add(-time.Hour)} }
	before := Mark{Mark: Done, At: at(-1)} // marked done before 1.259.0: no fact kept

	for _, kind := range []string{KindOfferEnds, KindClientAnswer, KindNewApplicant, KindOfferApproval, KindNoFeedback, KindMention,
		KindAutomation, KindLeadFollowUp, KindPossibleMatch} {
		assert.False(t, Again(kind, at(-3), done(at(-3)), now), "%s: the same facts", kind)
		assert.False(t, Again(kind, at(-4), done(at(-3)), now), "%s: only older ones left (the newest went)", kind)
		assert.True(t, Again(kind, at(-2), done(at(-3)), now), "%s: something newer", kind)
		assert.False(t, Again(kind, at(-3), before, now), "%s: done before facts were kept, nothing since", kind)
		assert.Equal(t, kind != KindOfferEnds, Again(kind, now, before, now), "%s: ... and something since", kind)
	}
	assert.False(t, Again(KindOfferEnds, at(2), before, now), "it lapses after it was marked: nothing new")
	for _, kind := range []string{KindInterview, KindInterviewQuiet, KindFeedbackDue} {
		assert.False(t, Again(kind, at(1), done(at(1)), now), kind)
		assert.True(t, Again(kind, at(3), done(at(1)), now), "%s: moved on", kind)
		assert.True(t, Again(kind, at(-3), done(at(1)), now), "%s: moved forward", kind)
		assert.False(t, Again(kind, at(3), before, now), "%s: when it was then is not known", kind)
	}
	assert.False(t, Again(KindClientQuiet, at(-1), done(at(-6)), now), "opened again yesterday: they may still answer")
	assert.True(t, Again(KindClientQuiet, at(-LinkQuietDays), done(at(-6)), now), "opened again, and quiet for as long since")
	assert.False(t, Again(KindClientQuiet, at(-6), done(at(-6)), now))
}

func TestDoneKeepsWhatThePersonSaw(t *testing.T) {
	newer, older := now, now.Add(-time.Hour)
	run := Item{Kind: KindAutomation, Fact: newer}
	assert.Equal(t, older, SeenFact(run, &older), "an email came up since they looked: it brings the row back")
	assert.Equal(t, older, SeenFact(Item{Kind: KindAutomation, Fact: older}, &newer), "never newer than the row's own")
	assert.Equal(t, newer, SeenFact(run, nil), "not said: as it is now")
	assert.Equal(t, newer, SeenFact(Item{Kind: KindInterview, Fact: older}, &newer), "an interview: the time they saw, though it was moved to an earlier one")
}

func TestMarksHideRowsUntilTheirTime(t *testing.T) {
	past, future := now.Add(-time.Minute), now.Add(time.Hour)
	shows := func(kind string, m Mark, marked bool) bool {
		return Shows(Item{Kind: kind, Fact: noFact}, m, marked, now, true)
	}
	assert.True(t, shows(KindNewApplicant, Mark{}, false), "no mark")
	assert.False(t, shows(KindNewApplicant, Mark{Mark: Done, Fact: &noFact, At: now}, true))
	assert.False(t, shows(KindClientQuiet, Mark{Mark: Stop, At: past}, true))
	assert.False(t, shows(KindNewApplicant, Mark{Mark: Later, Until: &future}, true))
	assert.True(t, shows(KindNewApplicant, Mark{Mark: Later, Until: &past}, true), "back once its time came")
	assert.True(t, shows(KindTask, Mark{Mark: Done, At: past}, true), "a task listed is open: opened again after Done, it is back")
	assert.False(t, Shows(Item{Kind: KindTask, Fact: noFact}, Mark{Mark: Done, Fact: &noFact, At: past}, true, now, false),
		"who may not tick tasks off only took it off their list")
	assert.False(t, shows(KindTask, Mark{Mark: Later, Until: &future}, true))
}
