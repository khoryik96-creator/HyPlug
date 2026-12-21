package assistant

import (
	"strconv"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestOwlPageAddressNamesTheSiteNeverWho(t *testing.T) {
	for in, want := range map[string]string{
		"https://www.linkedin.com/in/ravi-kumar-123/":            "www.linkedin.com/in/…",
		"https://www.linkedin.com/jobs/view/4012345678/?trk=abc": "www.linkedin.com/jobs/…",
		"https://maju.com.my/careers":                            "maju.com.my/careers",
		"https://maju.com.my/":                                   "maju.com.my",
		"not an address":                                         "unknown",
	} {
		assert.Equal(t, want, pageAddress(in), in)
	}
}

func TestOwlKeepsEightTurnsWithinABudget(t *testing.T) {
	var newestFirst []Turn
	newestFirst = append(newestFirst, Turn{"unanswered", ""})
	for i := 10; i >= 1; i-- {
		n := strconv.Itoa(i)
		newestFirst = append(newestFirst, Turn{"q" + n + " " + strings.Repeat("x", 350), "a" + n + " " + strings.Repeat("y", 800)})
	}
	got := RecentTurns(newestFirst)
	require.Len(t, got, 8, "10 answered turns keep 8, the unanswered one left out")
	assert.True(t, strings.HasPrefix(got[0].Question, "q3 "), "oldest first")
	assert.True(t, strings.HasPrefix(got[7].Question, "q10 "))
	for i, turn := range got {
		if i >= 4 { // the newest 4, as they were
			assert.Greater(t, len(turn.Answer), 800, "kept whole: %d", i)
			assert.NotContains(t, turn.Answer, "[... cut here]")
			continue
		}
		assert.LessOrEqual(t, len([]rune(turn.Question)), olderTurnText+len("\n[... cut here]"), "older ones in short")
		assert.LessOrEqual(t, len([]rune(turn.Answer)), olderTurnText+len("\n[... cut here]"))
	}

	huge := []Turn{{"newest", strings.Repeat("n", 1400)}}
	for range 7 {
		huge = append(huge, Turn{strings.Repeat("q", 1000), strings.Repeat("a", 1500)})
	}
	got = RecentTurns(huge)
	total := 0
	for _, turn := range got {
		total += len(turn.Question) + len(clip(turn.Answer, maxTurnAnswer))
	}
	assert.LessOrEqual(t, total, chatBudget, "all of them within the budget")
	assert.Equal(t, "newest", got[len(got)-1].Question, "the newest is always kept")
	assert.Less(t, len(got), 8, "the oldest go first")
	assert.Len(t, RecentTurns([]Turn{{strings.Repeat("q", 1000), strings.Repeat("a", 20000)}}), 1, "the newest kept even alone over the budget")

	sections := ChatSections(&Page{URL: "https://x.example/a", Text: "  "}, []Turn{{"Hi", strings.Repeat("a", 2000)}})
	assert.Len(t, sections, 1, "an empty page is no section")
	assert.LessOrEqual(t, len(sections[0].Text), 1600, "each earlier answer is cut short")
	assert.Empty(t, ChatSections(nil, nil))
}
