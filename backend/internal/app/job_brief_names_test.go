package app

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
)

func TestNobodyOnACallIsNamedInTheBrief(t *testing.T) {
	on := whoWasOn(jobs.BriefCall{
		ContactName: "Mei Tan", AuthorName: "Ben Lee",
		Attendees: []jobs.BriefPerson{{Name: "Siti Aminah"}}, Mentions: []jobs.BriefPerson{{Name: "Farah Aziz"}},
	})
	for said, read := range map[string]string{
		"Mei asks for an HR Manager; Ben told Siti Aminah and Farah": "[name removed] asks for an HR Manager; [name removed] told [name removed] and [name removed]",
		"mei wants someone like Dana, not a dana":                    "[name removed] wants someone like [name removed], not a dana",
		"Like Dana Lim Mei Ling, or dana lim; Mei Ling said no":      "Like [name removed], or [name removed]; [name removed] [name removed] said no",
		"May 2027 suits Grace, not grace may tan":                    "May 2027 suits Grace, not [name removed]", // a month and a word on their own
	} {
		assert.Equal(t, read, withoutNames(said, on, []string{"Dana Lim", "Dana Lim Mei Ling", "Grace May Tan"}))
	}

	// Contacts and colleagues saved as what they do, for want of a name.
	asks := "HR Manager for the finance team, reports to the admin and sales department"
	for _, saved := range []string{"HR Manager", "Finance Dept", "Sales Team", "Admin", "Head of Sales"} {
		assert.Equal(t, asks, withoutNames(asks, []string{saved, "Admin"}, []string{saved}), saved)
	}
}
