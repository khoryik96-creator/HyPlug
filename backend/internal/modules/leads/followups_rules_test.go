package leads

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestFirstFollowUp(t *testing.T) {
	t.Parallel()
	today := time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)
	chosen := time.Date(2026, 12, 20, 0, 0, 0, 0, time.UTC)
	got := FirstFollowUp("to_contact", "contacted", false, nil, today)
	require.NotNil(t, got)
	assert.Equal(t, time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), *got, "four days on")
	assert.Equal(t, &chosen, FirstFollowUp("new", "contacted", true, &chosen, today), "a day chosen with it is kept")
	assert.Nil(t, FirstFollowUp("new", "contacted", true, nil, today), "cleared on purpose")
	assert.Equal(t, &chosen, FirstFollowUp("new", "contacted", false, &chosen, today), "one still to come set before is kept")
	gone := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	got = FirstFollowUp("follow_up", "contacted", false, &gone, today)
	require.NotNil(t, got)
	assert.Equal(t, time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), *got, "a day gone by is not kept: it would be due at once")
	got = FirstFollowUp("new", "contacted", false, &today, today)
	require.NotNil(t, got)
	assert.Equal(t, time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), *got, "nor today")
	assert.Nil(t, FirstFollowUp("contacted", "contacted", false, nil, today), "contacted already: nothing new")
	assert.Nil(t, FirstFollowUp("new", "to_contact", false, nil, today))
}

func TestNextFollowUp(t *testing.T) {
	t.Parallel()
	today := time.Date(2026, 12, 12, 0, 0, 0, 0, time.UTC)
	for _, n := range []int{1, 2} {
		got := NextFollowUp(n, today)
		require.NotNil(t, got)
		assert.Equal(t, time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), *got)
	}
	assert.Nil(t, NextFollowUp(3, today), "none after the third")
}

func TestFollowUpDraft(t *testing.T) {
	t.Parallel()
	first := FollowUpDraft(" Finance Manager ", "Maju Foods", "Petaling Jaya", 0, 3)
	assert.Equal(t, "Following up: Finance Manager", first.Subject)
	assert.Equal(t, "Hi,\n\nI am following up on my note about the Finance Manager role at Maju Foods (Petaling Jaya)."+
		" I have 3 candidates who fit it well and are ready to be put forward.\n\nWould a short call this week suit you? I can send profiles the same day.\n\nBest regards,", first.Body)
	second := FollowUpDraft("Finance Manager", "Maju Foods", "", 1, 1)
	assert.Equal(t, "Still hiring? Finance Manager", second.Subject)
	assert.Contains(t, second.Body, "whether the Finance Manager role at Maju Foods is still open. I have a candidate who fits it well")
	last := FollowUpDraft("Finance Manager", "Maju Foods", "", 2, 0)
	assert.Equal(t, "Last note: Finance Manager", last.Subject)
	assert.NotContains(t, last.Body, "candidate", "none fit: none mentioned")
}
