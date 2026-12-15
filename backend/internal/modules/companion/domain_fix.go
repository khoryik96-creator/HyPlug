package companion

// A suggested fix (1.207.0): new selectors for the places a failed page's
// sample shows are gone, from the agency's AI, checked against the sample by
// the AI worker and again here, applied only by an owner or admin. Applied,
// each place's selectors are put over the server's file for the agency and
// served with a version above it, so every companion uses them within the
// hour (it takes a newer table over its own).

import (
	"maps"
	"slices"
	"strings"
)

// FixFeature is what a suggested fix counts as in the AI usage.
const FixFeature = "linkedin_fix"

// overrideBump is how far above the server's file the page locations are
// served while the agency has a fix applied: above any companion's own table
// (a companion is updated from its HyPlug, so never far ahead of its file).
const overrideBump = 1000

// The statuses of a fix (CompanionFixStatus).
const (
	FixSuggesting = "suggesting"
	FixReady      = "ready"
	FixNone       = "no_fix"
	FixFailed     = "failed"
	FixApplied    = "applied"
	FixDismissed  = "dismissed"
	FixUndone     = "undone"
)

// Why there is no fix, in plain words.
const (
	ReasonNothingMissing = "Every place this read looks for is still on the page: LinkedIn changed something a new selector cannot fix " +
		"(the reader's code needs changing). No safe fix found: copy the page sample for a developer."
	ReasonNoSafeFix = "No safe fix found: none of the AI's selectors found the right things in the page sample. " +
		"Copy the page sample for a developer."
	ReasonNoPlaces = "This read looked for no place a fix can change. No safe fix found: copy the page sample for a developer."
	ReasonGaveUp   = "The AI could not suggest a fix. Try again."
	ReasonReplaced = "Replaced by a newer fix of the same places."
)

// optionalPlaces are places that are absent on most pages by design (a
// captcha, what is not the profile's, an empty Experience, a last page with
// no Next): finding none there is no sign LinkedIn changed anything.
var optionalPlaces = map[string]bool{
	"access.captcha": true, "job.notHeader": true, "company.notResults": true, "pdf.elsewhere": true,
	"experience.emptyAnchor": true, "experience.legacy": true, "experience.legacyCard": true, "experience.legacyCaption": true,
	"job.verified": true, "hr.popover": true, "search.next": true, "jobs.nextButton": true, "job.descriptionAnywhere": true,
}

// readPlaces are the places each read looks for, by their names' start: used
// when a sample does not say (a companion before 1.23.0).
var readPlaces = map[string][]string{
	"profile":        {"profile."},
	"experience":     {"experience."},
	"profile_pdf":    {"pdf."},
	"company_about":  {"company.header", "company.primary"},
	"company_people": {"company.", "hr."},
	"company_search": {"company."},
	"people_search":  {"hr.", "search.pageList", "search.pageButton"},
	"recruiter":      {"search.", "recruiter.", "profile."},
	"job_search":     {"jobs."},
	"job_ad":         {"job."},
}

// Place is a page location with its selectors.
type Place struct {
	Key       string
	Selectors []string
}

// FixPlaces are the places a fix may change for a read: those its sample
// says it looked for (else those of its kind of read), known to the table,
// not absent by design, in the table's order of keys; 60 at most.
func FixPlaces(table PageLocations, read string, looked []string) []Place {
	want := map[string]bool{}
	for _, k := range looked {
		want[k] = true
	}
	if len(want) == 0 {
		for _, k := range slices.Sorted(maps.Keys(table.Find)) {
			for _, prefix := range readPlaces[read] {
				if strings.HasPrefix(k, prefix) {
					want[k] = true
				}
			}
		}
	}
	var out []Place
	for _, k := range slices.Sorted(maps.Keys(want)) {
		list, ok := table.Find[k]
		if !ok || optionalPlaces[k] || len(out) >= maxSampleKeys {
			continue
		}
		out = append(out, Place{Key: k, Selectors: slices.Clone(list)})
	}
	return out
}

// Proposal is a place's new selectors as the AI worker checked them.
type Proposal struct {
	Key                     string
	Selectors               []string
	FoundBefore, FoundAfter int
}

// FixChange is one place a fix changes, with how many elements of the sample
// its selectors find before and after (kept as the fix's changes).
type FixChange struct {
	Key         string   `json:"key"`
	Before      []string `json:"before"`
	After       []string `json:"after"`
	FoundBefore int      `json:"foundBefore"`
	FoundAfter  int      `json:"foundAfter"`
}

// FixChanges are the proposals a fix may keep: for a place it was asked
// about, 1 to 12 selectors a companion takes (duplicates dropped), finding
// something in the sample, and not the selectors it has; one per place.
func FixChanges(places []Place, proposals []Proposal) []FixChange {
	byKey := map[string]Place{}
	for _, p := range places {
		byKey[p.Key] = p
	}
	var out []FixChange
	seen := map[string]bool{}
	for _, pr := range proposals {
		place, ok := byKey[pr.Key]
		if !ok || seen[pr.Key] || pr.FoundAfter <= 0 {
			continue
		}
		if slices.ContainsFunc(pr.Selectors, func(s string) bool { return checkSelector(s) != nil }) {
			continue // one the companion would refuse: none of them
		}
		var after []string
		for _, s := range pr.Selectors {
			if !slices.Contains(after, s) {
				after = append(after, s)
			}
		}
		if len(after) == 0 || len(after) > maxList || slices.Equal(after, place.Selectors) {
			continue
		}
		seen[pr.Key] = true
		out = append(out, FixChange{Key: pr.Key, Before: slices.Clone(place.Selectors), After: after,
			FoundBefore: max(pr.FoundBefore, 0), FoundAfter: pr.FoundAfter})
	}
	return out
}

// Served is the page locations the agency's companions are given: the
// server's file with the applied fixes' places over it, and a version above
// the file's while any is applied (the file as it is otherwise). An applied
// place the file no longer has, or selectors it would refuse, are left out.
func Served(file PageLocations, overrides map[string][]string) PageLocations {
	out := PageLocations{Version: file.Version, Find: maps.Clone(file.Find)}
	changed := false
	for key, list := range overrides {
		if _, ok := file.Find[key]; !ok || len(list) == 0 || len(list) > maxList {
			continue
		}
		if slices.ContainsFunc(list, func(s string) bool { return checkSelector(s) != nil }) {
			continue
		}
		out.Find[key] = slices.Clone(list)
		changed = true
	}
	if changed {
		out.Version = min(file.Version+overrideBump, maxVersion)
	}
	return out
}
