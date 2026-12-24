package companion

// The companion rules, as plain functions on plain values: no database, no HTTP.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// Actions are the companion's actions an owner or admin may turn off for the
// agency, in the order Settings shows them (the contract's CompanionAction).
var Actions = []string{"connect", "add_to_hyplug", "whatsapp_import", "linkedin_messages", "save_job_ad"}

// IsAction reports whether a is one of Actions.
func IsAction(a string) bool { return slices.Contains(Actions, a) }

// PageLocations is where things are on LinkedIn's pages: each place's CSS
// selectors, in the order they are tried (the companion's linkedinfind.js
// has the same table built in, and uses this one only when it is newer), and
// (1.264.0, domain_places.go) what each place is, the companion's own find
// recipes for the places read by recipe, and the places each read owns.
type PageLocations struct {
	Version int                  `json:"version"`
	Find    map[string][]string  `json:"find"`
	Places  map[string]PlaceInfo `json:"places,omitempty"`
	Recipes map[string][]Recipe  `json:"recipes,omitempty"`
	Reads   map[string][]string  `json:"reads,omitempty"`
}

// The same limits as the companion's own check (linkedinfind.js valid): a
// file it would refuse is refused here first, so it is never served.
const (
	maxPlaces   = 400
	maxList     = 12
	maxSelector = 300
	maxVersion  = 1_000_000
)

var (
	placeKey = regexp.MustCompile(`^[a-z][A-Za-z0-9.]{0,63}$`)
	readName = regexp.MustCompile(`^[a-z][a-z_]{1,39}$`)
	// No markup, no CSS blocks or escapes, nothing a browser could run.
	badSelector = regexp.MustCompile("[\\x00-\\x1f\\x7f`;{}<\\\\]|(?i)(?:url|expression)[\\s\\p{Z}\\x{feff}]*\\(|javascript:")
)

// ParsePageLocations reads and checks a page locations file: a version from
// 1, and each place a known-looking name with 1 to 12 selectors of at most
// 300 characters, none with markup or code ({id} is the one placeholder).
func ParsePageLocations(data []byte) (PageLocations, error) {
	var f PageLocations
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&f); err != nil {
		return PageLocations{}, fmt.Errorf("page locations: %w", err)
	}
	if f.Version < 1 || f.Version > maxVersion {
		return PageLocations{}, errors.New("page locations: the version must be from 1 to 1000000")
	}
	if len(f.Find) == 0 || len(f.Find) > maxPlaces {
		return PageLocations{}, fmt.Errorf("page locations: 1 to %d places", maxPlaces)
	}
	for key, list := range f.Find {
		if !placeKey.MatchString(key) {
			return PageLocations{}, fmt.Errorf("page locations: %q is not a place name", key)
		}
		if len(list) == 0 || len(list) > maxList {
			return PageLocations{}, fmt.Errorf("page locations: %s needs 1 to %d selectors", key, maxList)
		}
		for _, s := range list {
			if err := checkSelector(s); err != nil {
				return PageLocations{}, fmt.Errorf("page locations: %s: %w", key, err)
			}
		}
	}
	return f, f.checkPlaces()
}

func checkSelector(s string) error {
	if strings.TrimSpace(s) == "" || units(s) > maxSelector {
		return fmt.Errorf("a selector must have 1 to %d characters", maxSelector)
	}
	if badSelector.MatchString(strings.ReplaceAll(s, "{id}", "0")) {
		return fmt.Errorf("%q has a character or word a selector may not have", s)
	}
	return nil
}

// ReadCount is how one of the companion's reads went (counts only). Of those
// that worked: Rescued only by the companion's own fallback, Doubted with a
// value that did not look right (companion 1.26.0).
type ReadCount struct {
	Read             string
	Worked, Failed   int
	Rescued, Doubted int
}

// MergeReads adds up the counts of the same read and drops the empty ones,
// keeping the first-seen order.
func MergeReads(reads []ReadCount) []ReadCount {
	var out []ReadCount
	at := map[string]int{}
	for _, r := range reads {
		if r.Worked <= 0 && r.Failed <= 0 {
			continue
		}
		if i, ok := at[r.Read]; ok {
			out[i].Worked += max(r.Worked, 0)
			out[i].Failed += max(r.Failed, 0)
			out[i].Rescued += max(r.Rescued, 0)
			out[i].Doubted += max(r.Doubted, 0)
			continue
		}
		at[r.Read] = len(out)
		out = append(out, ReadCount{Read: r.Read, Worked: max(r.Worked, 0), Failed: max(r.Failed, 0),
			Rescued: max(r.Rescued, 0), Doubted: max(r.Doubted, 0)})
	}
	return out
}

// Failing is a read that kept failing across the agencies on the server.
type Failing struct {
	Read, CompanionVersion   string
	Worked, Failed, Agencies int
}

// readNames are the companion's reads in plain words (the rest are shown as they are).
var readNames = map[string]string{
	"profile": "profile", "experience": "experience", "profile_pdf": "profile PDF", "company_about": "company page",
	"company_people": "company people", "people_search": "people search", "company_search": "company search",
	"recruiter": "Recruiter", "job_search": "job search", "job_ad": "job ad", "page": "LinkedIn page",
}

// ReadText is a read in plain words.
func ReadText(read string) string {
	if name, ok := readNames[read]; ok {
		return name
	}
	return strings.ReplaceAll(read, "_", " ")
}

func companiesText(n int) string {
	if n == 1 {
		return "1 company"
	}
	return fmt.Sprintf("%d companies", n)
}

// FailingText is the alert email's line for a read that keeps failing.
func FailingText(f Failing) string {
	name, agencies := ReadText(f.Read), companiesText(f.Agencies)
	return fmt.Sprintf("The LinkedIn companion %s's %s read failed %d times in the last day and worked %d times (%s): "+
		"LinkedIn may have changed the page. Fix its page locations (pagelocations.json in the companion module) and update the server; "+
		"Settings > LinkedIn companion shows the failed page's outline.", f.CompanionVersion, name, f.Failed, f.Worked, agencies)
}
