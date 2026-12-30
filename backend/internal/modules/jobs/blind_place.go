package jobs

import (
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
)

// placeAtMost is how long a place may be in a message; longer is an address.
const placeAtMost = 60

var (
	postcode    = regexp.MustCompile(`^\d{5,6}\s+|\s+\d{5,6}$`)
	notAPlace   = regexp.MustCompile(`(?i)\(?\b(?:hybrid|remote|on-?\s?site|wfh|wfo|work from (?:home|office)|(?:head|main|branch)\s+office|office|hq|headquarters|branch|based)\b\)?`)
	anAddress   = regexp.MustCompile(`(?i)\d|\b(?:level|floor|tingkat|lot|block|blok|unit|suite|menara|wisma|plaza|towers?|building|bangunan|kompleks|complex|mall|jalan|jln|lorong|persiaran|lebuh|lebuhraya|street|road|rd|avenue|ave|boulevard|plant|factory|kilang|warehouse|hotel|hospital|campus|university|universiti)\b`)
	notKnownYet = regexp.MustCompile(`(?i)^(?:tb[acd]|n/?a|nil|none|various|any|anywhere|nationwide|multiple.*)$`)
	theCountry  = regexp.MustCompile(`^(?:United |Philippines|Netherlands|Maldives|Bahamas|Gambia|Czech Republic|Dominican Republic)`)
)

// placeWithoutClient is where a job is, as a message may tell it: its town
// and state from the location as written, the country (by its code) when
// those are not known. What names the client, and an address, by which it
// can be found, are left out.
func placeWithoutClient(location, code string, c Client) string {
	var kept []string
	for _, part := range strings.FieldsFunc(location, func(r rune) bool { return r == ',' || r == ';' || r == '\n' }) {
		part = strings.TrimSpace(part)
		if NamesClient(part, c) {
			continue
		}
		part = postcode.ReplaceAllString(notAPlace.ReplaceAllString(part, " "), "")
		part = strings.Trim(strings.Join(strings.Fields(part), " "), " .-–—|/:&")
		if part == "" || anAddress.MatchString(part) || notKnownYet.MatchString(part) {
			continue
		}
		kept = append(kept, part)
	}
	if place := strings.Join(kept, ", "); place != "" && utf8.RuneCountInString(place) <= placeAtMost {
		return place
	}
	if code == "" {
		return ""
	}
	name := country.Name(code)
	if theCountry.MatchString(name) {
		return "the " + name
	}
	return name
}
