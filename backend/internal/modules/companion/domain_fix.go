package companion

// A fix (1.207.0; healing 1.264.0): new selectors or find recipes for the
// places a read no longer finds, made by the AI worker from the read's page
// samples and checked on each, checked again here by the companion's own
// rules. Applied (by an owner or admin, or by HyPlug after a trial that
// worked), each place's value is served to the agency's companions over the
// server's file, as long as it is the file's value it was made for.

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
// From 1.26.0 a companion reads the fixes themselves (heal), and takes a
// version above 1000 as made from them (linkedinfind.js FILE_MAX).
const overrideBump = 1000

// The statuses of a fix (CompanionFixStatus).
const (
	FixSuggesting = "suggesting"
	FixReady      = "ready"
	FixNone       = "no_fix"
	FixFailed     = "failed"
	FixTrial      = "trial"
	FixApplied    = "applied"
	FixRolledBack = "rolled_back"
	FixDismissed  = "dismissed"
	FixUndone     = "undone"
)

// Who asked for a fix (CompanionFixOrigin).
const (
	OriginOwner = "owner"
	OriginAuto  = "auto"
)

// Why there is no fix, or why one stopped, in plain words.
const (
	// The page shows "No safe fix found — copy the page sample for a developer." above each reason.
	ReasonNothingMissing = "Every place this read looks for is still on the page: LinkedIn changed something a fix " +
		"cannot follow, and the reader's code needs changing."
	ReasonNoSafeFix = "No fix found the right things on every page it was checked on."
	ReasonNoPlaces  = "This read looked for no place a fix can change."
	ReasonDeveloper = "LinkedIn changed this page in a way only a developer can fix."
	ReasonCompanion = "An older LinkedIn companion reads this page another way, and no fix can change that: update the companion."
	ReasonNoAI      = "Needs the AI, or a page where this read worked: neither was there to make a fix from."
	ReasonGaveUp    = "The AI could not suggest a fix. Try again."
	ReasonReplaced  = "Replaced by a newer fix of the same places."
	ReasonStopped   = "It stopped working: the companion's own reading worked better."
	ReasonPinned    = "A HyPlug update no longer lets a fix change this place: the companion finds it its own way again."
	ReasonUpdated   = "A HyPlug update changed this place itself."
	ReasonPaused    = "It was the second one in a week: HyPlug tries no more fixes of this read for 7 days, a developer should look."
)

// Proposal is a place's new value as the AI worker checked it.
type Proposal struct {
	Key                     string
	Value                   PlaceValue
	Confidence              string // high or medium
	Source                  string // ai or seed
	FoundBefore, FoundAfter int
	Results                 []FixResult
}

// FixResult is how a place's new value did on one page sample.
type FixResult struct {
	Sample string `json:"sample"`
	Kind   string `json:"kind"`
	Passed bool   `json:"passed"`
	Found  int    `json:"found"`
	Check  string `json:"check,omitempty"` // the check it did not pass, in plain words
}

// FixChange is one place a fix changes, with how many elements of the sample
// it was asked for it finds before and after (kept as the fix's changes).
type FixChange struct {
	Key           string      `json:"key"`
	Before        []string    `json:"before"`
	After         []string    `json:"after"`
	RecipesBefore []Recipe    `json:"recipesBefore,omitempty"`
	RecipesAfter  []Recipe    `json:"recipesAfter,omitempty"`
	Confidence    string      `json:"confidence,omitempty"`
	Source        string      `json:"source,omitempty"`
	FoundBefore   int         `json:"foundBefore"`
	FoundAfter    int         `json:"foundAfter"`
	Results       []FixResult `json:"results,omitempty"`
}

// Value is what the change gives the place.
func (c FixChange) Value() PlaceValue {
	return PlaceValue{Selectors: c.After, Recipes: c.RecipesAfter}
}

// The most text a result's check may have, and samples a fix is checked on.
const (
	maxFixCheck   = 200
	maxFixSamples = 8
)

// FixChanges are the proposals a fix may keep: for a place it was asked
// about, a value the companion takes (never one of a place that chooses what
// it clicks; twice the same selector dropped), finding something, and not the
// value it has; one per place. Results are kept for the samples sent only.
func FixChanges(file PageLocations, places []string, inUse func(key string) PlaceValue, sent []string, proposals []Proposal) []FixChange {
	var out []FixChange
	seen := map[string]bool{}
	for _, pr := range proposals {
		if !slices.Contains(places, pr.Key) || seen[pr.Key] || pr.FoundAfter <= 0 {
			continue
		}
		v := PlaceValue{Recipes: pr.Value.Recipes}
		for _, s := range pr.Value.Selectors {
			if !slices.Contains(v.Selectors, s) {
				v.Selectors = append(v.Selectors, s)
			}
		}
		now := inUse(pr.Key)
		if file.CheckValue(pr.Key, v) != "" || v.Same(now) {
			continue // one the companion would refuse, or nothing new
		}
		seen[pr.Key] = true
		c := FixChange{Key: pr.Key, Before: append([]string{}, now.Selectors...), After: append([]string{}, v.Selectors...),
			RecipesBefore: now.Recipes, RecipesAfter: v.Recipes, Confidence: ConfidenceMedium,
			FoundBefore: max(pr.FoundBefore, 0), FoundAfter: pr.FoundAfter}
		if pr.Confidence == ConfidenceHigh {
			c.Confidence = ConfidenceHigh
		}
		if pr.Source == "seed" || pr.Source == "ai" {
			c.Source = pr.Source
		}
		for _, r := range pr.Results {
			if slices.Contains(sent, r.Sample) && len(c.Results) < maxFixSamples {
				r.Check = clip(strings.ToValidUTF8(r.Check, ""), maxFixCheck)
				c.Results = append(c.Results, r)
			}
		}
		out = append(out, c)
	}
	return out
}

// Override is a place an applied fix changed for the agency.
type Override struct {
	Key, FixID string
	Value      PlaceValue
	Base       *PlaceValue // the file's value it was made for (nil: applied before 1.264.0, the file's as it is)
}

// Usable reports whether an applied fix's place is still served: the file has
// the place and it may be fixed, its value is one the companion takes, and
// the file still has the value it was made for.
func (f PageLocations) Usable(o Override) bool {
	return f.CheckValue(o.Key, o.Value) == "" && (o.Base == nil || o.Base.Same(f.Base(o.Key)))
}

// InUse is the value a place has for the agency: its applied fix's, else the file's.
func (f PageLocations) InUse(overrides []Override, key string) PlaceValue {
	for _, o := range overrides {
		if o.Key == key && f.Usable(o) {
			return o.Value
		}
	}
	return f.Base(key)
}

// Served is the page locations every companion is given (older ones read
// nothing else): the server's file with the applied fixes' selectors over
// it, and a version above the file's while any is applied (the file as it is
// otherwise). What the places are, their recipes and the reads stay here.
func Served(file PageLocations, overrides []Override) PageLocations {
	out := PageLocations{Version: file.Version, Find: maps.Clone(file.Find)}
	changed := false
	for _, o := range overrides {
		if _, ok := file.Find[o.Key]; !ok || len(o.Value.Selectors) == 0 || !file.Usable(o) {
			continue
		}
		out.Find[o.Key] = slices.Clone(o.Value.Selectors)
		changed = true
	}
	if changed {
		out.Version = min(file.Version+overrideBump, maxVersion)
	}
	return out
}

// ServedFix is one place a fix changes, as a companion from 1.26.0 takes it.
type ServedFix struct {
	Key   string     `json:"key"`
	Fix   string     `json:"fix"`
	Base  PlaceValue `json:"base"`
	Value PlaceValue `json:"value"`
}

// The most fixed places served at once: applied, and of the one being tried.
const (
	maxServedFixes = 100
	maxTrialFixes  = 20
)

// ServedFixes are the applied fixes' places, in order of their names.
func ServedFixes(file PageLocations, overrides []Override) []ServedFix {
	out := []ServedFix{}
	for _, o := range slices.SortedFunc(slices.Values(overrides), func(a, b Override) int { return strings.Compare(a.Key, b.Key) }) {
		if file.Usable(o) && len(out) < maxServedFixes {
			out = append(out, ServedFix{Key: o.Key, Fix: o.FixID, Base: file.Base(o.Key), Value: o.Value})
		}
	}
	return out
}

// TrialFixes are the places of a fix being tried.
func TrialFixes(file PageLocations, fixID string, changes []FixChange) []ServedFix {
	out := []ServedFix{}
	for _, c := range changes {
		if file.CheckValue(c.Key, c.Value()) == "" && len(out) < maxTrialFixes {
			out = append(out, ServedFix{Key: c.Key, Fix: fixID, Base: file.Base(c.Key), Value: c.Value()})
		}
	}
	return out
}
