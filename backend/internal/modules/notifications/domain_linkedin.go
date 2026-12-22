package notifications

// LinkedIn fixes (1.255.0): when LinkedIn changes a page HyPlug has a fix
// made and tried by itself; owners and admins hear what became of it, by the
// read's name only. For the moment it happens, in the bell only.

import "time"

// LinkedInFixDays is how far back they show in the bell.
const LinkedInFixDays = 7

// What became of a fix (LinkedInFix.Outcome).
const (
	LinkedInFixKept      = "kept"
	LinkedInFixStopped   = "stopped"
	LinkedInFixWaits     = "waits"
	LinkedInFixDeveloper = "developer"
)

// LinkedInFix is a fix HyPlug made by itself: of which read, what became of
// it and, when it waits or stopped, why.
type LinkedInFix struct {
	ID, Read, Outcome, Note string
	At                      time.Time
}

func linkedInFixItems(in Inputs) []Item {
	var out []Item
	for _, f := range in.LinkedInFixes {
		it := Item{ID: KindLinkedInFix + ":" + f.ID + ":" + f.Outcome, Kind: KindLinkedInFix, At: f.At, Href: "#/companion", Detail: f.Note}
		switch f.Outcome {
		case LinkedInFixKept:
			it.Title, it.Detail = "LinkedIn fix kept: "+f.Read, "LinkedIn changed the page. HyPlug fixed it and the read works again."
		case LinkedInFixStopped:
			it.Title = "LinkedIn fix taken back: " + f.Read
		case LinkedInFixWaits:
			it.Title = "LinkedIn fix ready to apply: " + f.Read
		default:
			it.Title = "LinkedIn changed a page: " + f.Read
		}
		out = append(out, it)
	}
	return out
}
