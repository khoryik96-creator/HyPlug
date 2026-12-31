package app

import (
	"testing"

	"github.com/stretchr/testify/assert"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/jobs"
)

func TestWhoWasOnACallIsNotNamedInTheBrief(t *testing.T) {
	call := jobs.BriefCall{
		ContactName: "Mei Tan", AuthorName: "Ben Lee",
		Attendees: []jobs.BriefPerson{{Name: "Siti Aminah"}}, Mentions: []jobs.BriefPerson{{Name: "Farah Aziz"}},
	}
	assert.Equal(t, "[name removed] asks for an HR Manager; [name removed] told [name removed] and [name removed]",
		withoutPeople("Mei asks for an HR Manager; Ben told Siti Aminah and Farah", call))

	// Contacts and colleagues saved as what they do, for want of a name.
	asks := "HR Manager for the finance team, reports to the admin and sales department"
	for _, saved := range []string{"HR Manager", "Finance Dept", "Sales Team", "Admin", "Head of Sales"} {
		assert.Equal(t, asks, withoutPeople(asks, jobs.BriefCall{ContactName: saved, AuthorName: "Admin"}), saved)
	}
}
