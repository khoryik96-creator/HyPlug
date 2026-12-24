package companion

// The companions in use are of more than one version (1.264.0): Google's
// review of an update takes hours to days. What only an older one trips over,
// and a page LinkedIn did not change at all, are told from a change of
// LinkedIn's here, so nobody is sent looking for one.

import (
	"slices"
	"strconv"
	"strings"
)

// healsSince is the first companion that reads with HyPlug's find recipes and
// heals: one before it reads some pages by its own code alone.
const healsSince = "1.26.0"

// compareVersions orders two companion versions ("1.25.4" before "1.26.0").
func compareVersions(a, b string) int {
	numbers := func(v string) []int {
		out := make([]int, 3)
		for i, part := range strings.SplitN(v, ".", 3) {
			out[i], _ = strconv.Atoi(part) // checked when it was reported
		}
		return out
	}
	return slices.Compare(numbers(a), numbers(b))
}

// Outdated reports whether a companion is older than the newest in use at the
// agency ("": none known), or than the first that heals.
func Outdated(version, newest string) bool {
	return compareVersions(version, healsSince) < 0 || (newest != "" && compareVersions(version, newest) < 0)
}

// OnlyItsOwnWay reports whether a read that has places a fix may change
// looked for none of them: that companion's own code reads the page.
func OnlyItsOwnWay(file PageLocations, read string, looked []string) bool {
	return len(FixPlaces(file, read, looked)) == 0 && len(FixPlaces(file, read, nil)) > 0
}

// idle reports whether an ask had nothing to do: answered at once, or for an
// older companion only. It takes none of the day's asks.
func (f FixBrief) idle() bool {
	return f.Reason == ReasonCompanion || f.Reason == ReasonDeveloper || f.Reason == ReasonNoAI
}

// ofOlderOnly reports whether an ask came to nothing for an older companion
// than this one: what the newer one meets is looked at all the same.
func (f FixBrief) ofOlderOnly(version string) bool {
	nothing := f.Status == FixNone || f.Status == FixFailed || (f.Status == FixDismissed && !f.ByOwner) // its card put away
	return nothing && compareVersions(f.Version, version) < 0
}

// NothingFilledIn reports whether a page a read failed on is an ordinary one
// that holds none of the facts it wants (a company that filled in nothing but
// its name): every other place of the read was found on it, and nothing on
// the page says any of the labels. It shows no change of LinkedIn's.
func NothingFilledIn(file PageLocations, s Sample) bool {
	if s.Kind != SampleFailed || s.Cut {
		return false
	}
	none := false
	for _, key := range FixPlaces(file, s.Read, nil) {
		labels := file.Places[key].labels()
		switch {
		case !slices.Contains(s.Keys, key), len(labels) == 0 && len(s.Found[key]) == 0, len(labels) > 0 && len(s.Found[key]) > 0:
			return false
		case len(labels) > 0 && slices.ContainsFunc(s.Nodes, func(n SampleNode) bool { return n.says(labels) }):
			return false
		}
		none = none || len(labels) > 0
	}
	return none
}

// labels are the labels a place's facts are read by (none: it has no facts).
func (p PlaceInfo) labels() []string {
	known, _ := p.Expect["labels"].(map[string]any)
	list, _ := known["set"].([]any)
	var out []string
	for _, l := range list {
		if s, ok := l.(string); ok {
			out = append(out, s)
		}
	}
	return out
}

// says reports whether an element's words, or the name it gives itself, have
// one of these labels among them.
func (n SampleNode) says(labels []string) bool {
	for _, said := range []string{n.Text, n.Attrs["aria-label"]} {
		words := " " + strings.Join(strings.FieldsFunc(strings.ToLower(said), func(r rune) bool { return strings.ContainsRune(" \t\n:,.()·", r) }), " ") + " "
		if slices.ContainsFunc(labels, func(l string) bool { return strings.Contains(words, " "+l+" ") }) {
			return true
		}
	}
	return false
}
