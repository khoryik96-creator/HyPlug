package intake

import (
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/linkedin"
)

// Statuses of an imported file.
const (
	Reading = "reading" // being read
	Created = "created" // a new candidate, filled in from the file
	Added   = "added"   // the file went to the candidate already here (the one duplicate check)
	Unread  = "unread"  // a new candidate named after the file; its details could not be read
	Failed  = "failed"  // not a CV file
	// Duplicate: exactly a CV already in HyPlug; skipped, no candidate made.
	Duplicate = "duplicate"
)

// Statuses lists them in the order the counts show.
var Statuses = []string{Reading, Created, Added, Unread, Failed, Duplicate}

// Counts tallies items by status.
func Counts(statuses []string) map[string]int {
	out := make(map[string]int, len(Statuses))
	for _, s := range Statuses {
		out[s] = 0
	}
	for _, s := range statuses {
		out[s]++
	}
	return out
}

// ProfileURL is a LinkedIn profile's address as a candidate keeps it
// ("https://www.linkedin.com/in/<them>"), however it was written; ok is
// false for any other address (a company's page, a short lnkd.in link).
func ProfileURL(raw string) (string, bool) {
	url, _, ok := linkedin.Profile(raw)
	return url, ok
}

// SameProfile says why a file was skipped: name (the candidate who has its
// LinkedIn profile; "" for one the user may not see) is already in HyPlug.
func SameProfile(name string) string {
	if name == "" {
		return "Already in HyPlug: a colleague's candidate has this LinkedIn profile (ask who owns them). Skipped."
	}
	return "Already in HyPlug: " + name + " has this LinkedIn profile. Skipped."
}

// clip keeps a reason within the 500 characters an item keeps.
func clip(msg string) string {
	if r := []rune(msg); len(r) > 500 {
		return string(r[:500])
	}
	return msg
}
