package notifications

import (
	"fmt"
	"time"
)

// JobadderRun is a Bring in all (the JobAdder archive, 1.261.0) that ended
// or paused without the user doing it.
type JobadderRun struct {
	ID, Status            string // done, stopped or paused
	Made, Joined, Refused int
	Why                   string // of one paused
	At                    time.Time
}

func jobadderItems(runs []JobadderRun) []Item {
	out := make([]Item, 0, len(runs))
	for _, r := range runs {
		it := Item{ID: fmt.Sprintf("%s:%s:%s:%d", KindJobadderBrought, r.ID, r.Status, r.At.Unix()), Kind: KindJobadderBrought, At: r.At, Href: "#/jobadder",
			Detail: fmt.Sprintf("%s new, %s joined to someone here, %s not brought in", thousands(r.Made), thousands(r.Joined), thousands(r.Refused))}
		switch r.Status {
		case "paused":
			it.Title, it.Detail = "Bringing in the JobAdder archive is paused", r.Why
		case "stopped":
			it.Title = "Bringing in the JobAdder archive was stopped"
		default:
			it.Title = "The JobAdder archive is in HyPlug"
		}
		out = append(out, it)
	}
	return out
}
