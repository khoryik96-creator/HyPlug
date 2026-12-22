package notifications

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLinkedInFixesInTheBell(t *testing.T) {
	now := time.Date(2026, 12, 22, 9, 0, 0, 0, time.UTC)
	in := Inputs{LinkedInFixes: []LinkedInFix{
		{ID: "fix_1", Read: "company page", Outcome: LinkedInFixKept, At: now.Add(-1 * time.Hour)},
		{ID: "fix_2", Read: "profile", Outcome: LinkedInFixStopped, Note: "The read did not work again while it was tried.", At: now.Add(-2 * time.Hour)},
		{ID: "fix_3", Read: "Recruiter", Outcome: LinkedInFixWaits, Note: "Checked on one page only.", At: now.Add(-3 * time.Hour)},
		{ID: "fix_4", Read: "profile PDF", Outcome: LinkedInFixDeveloper, Note: "LinkedIn changed this page in a way only a developer can fix.", At: now.Add(-4 * time.Hour)},
	}}
	items := Build(in, nil, WindowAt(now, time.UTC))
	require.Len(t, items, 4)
	assert.Equal(t, "LinkedIn fix kept: company page", items[0].Title)
	assert.Equal(t, "LinkedIn fix taken back: profile", items[1].Title)
	assert.Equal(t, "The read did not work again while it was tried.", items[1].Detail)
	assert.Equal(t, "LinkedIn fix ready to apply: Recruiter", items[2].Title)
	assert.Equal(t, "LinkedIn changed a page: profile PDF", items[3].Title)
	for _, it := range items {
		assert.Equal(t, KindLinkedInFix, it.Kind)
		assert.Equal(t, "#/companion", it.Href)
		assert.NotEmpty(t, it.Detail)
	}
	assert.Contains(t, Kinds, KindLinkedInFix, "it can be turned off like the others")
	assert.Empty(t, DigestFor(items, now.Add(-24*time.Hour)), "for the moment it happens: never in the morning email")
	in.LinkedInFixes[0].Outcome = LinkedInFixWaits
	assert.NotEqual(t, items[0].ID, Build(in, nil, WindowAt(now, time.UTC))[0].ID, "kept after waiting is something new")
}
