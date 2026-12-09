// Package ownerfilter is how a list (candidates, contacts, companies) shows
// only the records some people own: the API's owner values ("me", "none" or
// user ids) read once, the same way for every list.
package ownerfilter

import "slices"

// Filter is whose records a list shows. The zero value is everyone's.
type Filter struct {
	IDs  []string // the users whose records are shown
	None bool     // also the records nobody owns
}

// Parse reads the owner values of a request: "me" is the caller (me, their
// id: a caller with none owns nothing, so finds nothing), "none" the records
// nobody owns, anything else a user id. Each value counts once.
func Parse(values []string, me string) Filter {
	var f Filter
	for _, v := range values {
		switch v {
		case "":
			continue
		case "none":
			f.None = true
			continue
		case "me":
			v = me
		}
		if !slices.Contains(f.IDs, v) {
			f.IDs = append(f.IDs, v)
		}
	}
	return f
}

// Of is Parse for an optional list (a query parameter not given: everyone's).
func Of(values *[]string, me string) Filter {
	if values == nil {
		return Filter{}
	}
	return Parse(*values, me)
}

// On says whether the list is narrowed at all.
func (f Filter) On() bool { return len(f.IDs) > 0 || f.None }

// Owners is what the queries take: nil for everyone's, else the users (an
// empty list when only those nobody owns are asked for, which matches none).
func (f Filter) Owners() []string {
	if !f.On() {
		return nil
	}
	return append([]string{}, f.IDs...)
}
