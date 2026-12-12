package leads

// The morning lead inbox's order (1.179.0): pure rules, no database. A lead
// rises for being a client's, posted again after its earlier ad closed (hard
// to fill), from a company hiring several roles, fitting the caller's
// candidates, and being fresh (or open so long it is hard to fill). Each
// reason is said in words, the strongest first.

import (
	"sort"
	"strconv"
	"time"
)

const (
	// InboxSize is how many leads the inbox shows.
	InboxSize = 10
	// InboxDays is how far back a lead counts as fresh (first seen).
	InboxDays = 7
	// inboxLooksAt is how many fresh leads the inbox weighs (the newest).
	inboxLooksAt = 300
)

// InboxReason is one reason a lead is worth a call today, and its weight.
type InboxReason struct {
	Words  string
	Weight int
}

// InboxReasons says why a lead is worth a call today, the strongest first.
// people is how many of the caller's candidates fit it.
func InboxReasons(sig Signals, people int) []InboxReason {
	var out []InboxReason
	add := func(weight int, words string) { out = append(out, InboxReason{Words: words, Weight: weight}) }
	if sig.Client {
		add(40, "A client")
	}
	if sig.Reposted {
		add(30, "Posted again: hard to fill")
	}
	if sig.Roles > 1 {
		add(10*min(sig.Roles-1, 3), "Hiring "+strconv.Itoa(sig.Roles)+" roles")
	}
	switch {
	case people == 1:
		add(12, "1 of your candidates fits")
	case people > 1:
		add(12*min(people, 3), strconv.Itoa(people)+" of your candidates fit")
	}
	if d := sig.OpenDays; d != nil {
		switch {
		case *d <= 0:
			add(20, "Posted today")
		case *d == 1:
			add(20, "Posted yesterday")
		case *d <= 3:
			add(20, "Posted "+strconv.Itoa(*d)+" days ago")
		case *d <= 7:
			add(10, "Posted "+strconv.Itoa(*d)+" days ago")
		case *d > 30 && !sig.Reposted:
			add(15, "Open "+strconv.Itoa(*d)+" days: hard to fill")
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Weight > out[j].Weight })
	return out
}

// InboxItem is one lead in the inbox: why now, its weight, and how many of
// the caller's candidates fit it.
type InboxItem struct {
	View   LeadView
	People int
	Score  int
	Why    []string
}

// RankInbox weighs the fresh leads and returns the best (at most size), and
// how many were left out. Equal weights: the newest first.
func RankInbox(views []LeadView, people map[string]int, size int) ([]InboxItem, int) {
	items := make([]InboxItem, 0, len(views))
	for _, v := range views {
		var sig Signals
		if v.Signals != nil {
			sig = *v.Signals
		}
		n := people[v.Lead.ID]
		item := InboxItem{View: v, People: n, Why: []string{}}
		for _, r := range InboxReasons(sig, n) {
			item.Score += r.Weight
			item.Why = append(item.Why, r.Words)
		}
		items = append(items, item)
	}
	sort.SliceStable(items, func(i, j int) bool {
		if items[i].Score != items[j].Score {
			return items[i].Score > items[j].Score
		}
		return newer(items[i].View.Lead.FirstSeenAt, items[j].View.Lead.FirstSeenAt)
	})
	if len(items) <= size {
		return items, 0
	}
	return items[:size], len(items) - size
}

func newer(a, b time.Time) bool { return a.After(b) }
