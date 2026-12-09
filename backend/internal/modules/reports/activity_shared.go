package reports

// A client meeting or internal interview several people joined (1.155.0):
// each is credited with it as its writer is, and it counts once when their
// numbers are added up (a team's total, some people together, a performance
// report for several people).

import "slices"

// Credited is everyone credited with a call: its writer, then each who
// joined it in the order listed, once each (a writer listed too counts once).
func Credited(n CallNote) []string {
	out := []string{n.By}
	for _, id := range n.With {
		if id != "" && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// others is everyone credited but by, the people credited too; nil when none.
func others(credited []string, by string) []string {
	var out []string
	for _, id := range credited {
		if id != by && isPerson(id) {
			out = append(out, id)
		}
	}
	return out
}

// Shared is a call credited to more than one person: what it counts as, and
// everyone it counts for.
type Shared struct {
	Activity string
	UserIDs  []string
}

// SharedOf lists the calls among items credited to more than one person, in
// the order of their first item.
func SharedOf(items []Item) []Shared {
	out := []Shared{}
	at := map[string]int{}
	for _, it := range items {
		if it.NoteID == "" {
			continue
		}
		i, ok := at[it.NoteID]
		if !ok {
			i = len(out)
			at[it.NoteID] = i
			out = append(out, Shared{Activity: it.Activity})
		}
		out[i].UserIDs = append(out[i].UserIDs, it.By)
	}
	return slices.DeleteFunc(out, func(s Shared) bool { return len(s.UserIDs) < 2 })
}

// OncePerNote keeps the first item of each call (its writer's when they are
// among them): a meeting several people joined is one in a list of everyone's.
func OncePerNote(items []Item) []Item {
	seen := map[string]bool{}
	return slices.DeleteFunc(items, func(it Item) bool {
		if it.NoteID == "" {
			return false
		}
		if seen[it.NoteID] {
			return true
		}
		seen[it.NoteID] = true
		return false
	})
}
