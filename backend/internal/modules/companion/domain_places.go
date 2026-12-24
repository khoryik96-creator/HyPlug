package companion

// What each place on LinkedIn's pages is (1.264.0), beside where it is: the
// same data as the companion's linkedinplaces.js, shipped in
// pagelocations.json (places, recipes and reads; a test on the companion's
// side keeps them equal). It says which places a fix may change, and which
// one HyPlug may try by itself:
//
//   - pin: the place chooses what the companion clicks, types in or scrolls
//     (or finds LinkedIn's messages): never fixed, never served;
//   - owner: it decides which person, company or ad is read: a fix waits for
//     an owner or admin;
//   - auto: every other.

import (
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
)

// PlaceInfo is what a place is (pagelocations.json "places").
type PlaceInfo struct {
	Kind         string         `json:"kind"` // what one element found is: name, line, card, region, control, field, any
	Class        string         `json:"cls"`  // pin, owner or auto
	Mode         string         `json:"mode"` // first, all, pairs or list
	Scope        string         `json:"scope,omitempty"`
	Most         int            `json:"most,omitempty"`
	Optional     bool           `json:"optional,omitempty"`     // may well find nothing on a page that works
	FallbackFrom int            `json:"fallbackFrom,omitempty"` // the first of its own recipes that is a generic fallback
	Expect       map[string]any `json:"expect,omitempty"`       // what a right find holds (the companion's findcheck.js, the worker's companion_fix_expect.py)
}

// The classes and modes of a place.
const (
	classPin   = "pin"
	classOwner = "owner"
	classAuto  = "auto"
	modeFirst  = "first"
	modePairs  = "pairs"
)

var (
	placeKinds   = []string{"name", "line", "card", "region", "control", "field", "any"}
	placeClasses = []string{classPin, classOwner, classAuto}
	placeModes   = []string{modeFirst, "all", modePairs, "list"}
)

// PlaceValue is where one place is: selectors or find recipes, never both.
type PlaceValue struct {
	Selectors []string `json:"selectors,omitempty"`
	Recipes   []Recipe `json:"recipes,omitempty"`
}

// Same reports whether two values are the same data.
func (v PlaceValue) Same(o PlaceValue) bool {
	if len(v.Selectors) != len(o.Selectors) || len(v.Recipes) != len(o.Recipes) {
		return false
	}
	return slices.Equal(v.Selectors, o.Selectors) && (len(v.Recipes) == 0 || reflect.DeepEqual(v.Recipes, o.Recipes))
}

// checkPlaces checks the places, recipes and reads a page locations file has.
func (f PageLocations) checkPlaces() error {
	for key, p := range f.Places {
		if !placeKey.MatchString(key) || !slices.Contains(placeKinds, p.Kind) || !slices.Contains(placeClasses, p.Class) || !slices.Contains(placeModes, p.Mode) {
			return fmt.Errorf("page locations: %s is not a place (its kind, cls or mode)", key)
		}
		if _, ok := f.Places[p.Scope]; p.Scope != "" && !ok {
			return fmt.Errorf("page locations: %s is found in %q, which is no place", key, p.Scope)
		}
		if (len(f.Find[key]) > 0) == (len(f.Recipes[key]) > 0) {
			return fmt.Errorf("page locations: %s needs selectors or recipes, not both", key)
		}
	}
	for key := range f.Find {
		if _, ok := f.Places[key]; !ok && len(f.Places) > 0 {
			return fmt.Errorf("page locations: %s is not in places", key)
		}
	}
	for key, list := range f.Recipes {
		p, ok := f.Places[key]
		if !ok || len(list) == 0 || len(list) > maxRecipes {
			return fmt.Errorf("page locations: %s needs a place with 1 to %d recipes", key, maxRecipes)
		}
		for _, r := range list {
			if why := CheckRecipe(map[string]any(r), p.Mode == modePairs); why != "" {
				return fmt.Errorf("page locations: %s: %s", key, why)
			}
		}
	}
	for read, keys := range f.Reads {
		if !readName.MatchString(read) {
			return fmt.Errorf("page locations: %q is not a read", read)
		}
		for _, k := range keys {
			if _, ok := f.Places[k]; !ok {
				return fmt.Errorf("page locations: %s looks for %s, which is no place", read, k)
			}
		}
	}
	return nil
}

// Complete reports whether the file says what its places are (the one the
// server ships must).
func (f PageLocations) Complete() error {
	if len(f.Places) == 0 || len(f.Recipes) == 0 || len(f.Reads) == 0 {
		return errors.New("page locations: the server's file needs places, recipes and reads")
	}
	return nil
}

// Known reports whether the file has the place.
func (f PageLocations) Known(key string) bool {
	_, place := f.Places[key]
	_, find := f.Find[key]
	return place || find
}

// Pinned reports whether a place is never served, fixed or healed: it chooses
// what the companion clicks, types in or scrolls. So is one the file does not
// say anything about.
func (f PageLocations) Pinned(key string) bool {
	p, ok := f.Places[key]
	return !ok || p.Class == classPin
}

// Base is a place's value in the server's own file, without any fix.
func (f PageLocations) Base(key string) PlaceValue {
	if list := f.Find[key]; len(list) > 0 {
		return PlaceValue{Selectors: slices.Clone(list)}
	}
	return PlaceValue{Recipes: slices.Clone(f.Recipes[key])}
}

// CheckValue reports why a fix may not give a place this value ("": it may),
// by the companion's own rules (findrecipe.js placeValue): 1 to 12 selectors
// (never for labels and values), or 1 to 4 recipes for a place one element or
// labels and values are read from.
func (f PageLocations) CheckValue(key string, v PlaceValue) string {
	p, ok := f.Places[key]
	switch {
	case !ok:
		return "not a place"
	case p.Class == classPin:
		return "the place chooses what the companion clicks"
	case (len(v.Selectors) > 0) == (len(v.Recipes) > 0):
		return "not selectors or recipes"
	case len(v.Selectors) > maxList || len(v.Recipes) > maxRecipes:
		return "too many"
	case len(v.Selectors) > 0 && p.Mode == modePairs:
		return "labels and values need recipes"
	case len(v.Recipes) > 0 && p.Mode != modeFirst && p.Mode != modePairs:
		return "the place takes no recipes"
	}
	for _, s := range v.Selectors {
		if !healSelector(s) {
			return "not a selector the companion takes"
		}
	}
	for _, r := range v.Recipes {
		if why := CheckRecipe(map[string]any(r), p.Mode == modePairs); why != "" {
			return why
		}
	}
	return ""
}

// FixPlaces are the places a fix may change for a read: those its samples say
// it looked for among the read's own (all of the read's own when none says),
// and those found inside one it looked for (a panel LinkedIn renamed hides
// that it renamed the name in it too: the read never came to look), never one that chooses what the companion clicks, nor one that may well be
// absent on a page that works; in the file's order. A read whose sample
// looked for none of its own places has none: LinkedIn changed something only
// the companion's code can follow.
func FixPlaces(file PageLocations, read string, looked []string) []string {
	var out []string
	for _, k := range file.Reads[read] {
		if file.Pinned(k) || file.Places[k].Optional || (len(looked) > 0 && !file.within(k, looked)) || slices.Contains(out, k) {
			continue
		}
		out = append(out, k)
	}
	return out[:min(len(out), maxSampleKeys)]
}

// within reports whether a place is one of these or found inside one of them.
func (f PageLocations) within(key string, these []string) bool {
	for range len(f.Places) { // never round and round, whatever the file says
		if slices.Contains(these, key) {
			return true
		}
		if key = f.Places[key].Scope; key == "" {
			return false
		}
	}
	return false
}

// FixableReads are the reads with a place a fix may change, in order: those
// HyPlug wants a sample of a working page of.
func FixableReads(file PageLocations) []string {
	var out []string
	for _, read := range slices.Sorted(maps.Keys(file.Reads)) {
		if len(FixPlaces(file, read, nil)) > 0 {
			out = append(out, read)
		}
	}
	return out
}
