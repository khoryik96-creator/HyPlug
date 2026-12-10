package assistant

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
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

func TestOwlKeepsTheLastFourAnsweredTurnsOldestFirst(t *testing.T) {
	newestFirst := []Turn{{"q6", ""}, {"q5", "a5"}, {"q4", "a4"}, {"q3", "a3"}, {"q2", "a2"}, {"q1", "a1"}}
	got := RecentTurns(newestFirst)
	assert.Equal(t, []Turn{{"q2", "a2"}, {"q3", "a3"}, {"q4", "a4"}, {"q5", "a5"}}, got, "the unanswered one left out")
	sections := ChatSections(&Page{URL: "https://x.example/a", Text: "  "}, []Turn{{"Hi", strings.Repeat("a", 2000)}})
	assert.Len(t, sections, 1, "an empty page is no section")
	assert.LessOrEqual(t, len(sections[0].Text), 1600, "each earlier answer is cut short")
	assert.Empty(t, ChatSections(nil, nil))
}
