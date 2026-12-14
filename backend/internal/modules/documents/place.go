package documents

import (
	"regexp"
	"strings"
)

// FieldPlace is where a candidate lives, read from an address: its town,
// state and country ("Kajang, Selangor, Malaysia" from "43000 Kajang,
// Selangor Darul Ehsan"). The reader leaves out what a recruiter does not
// need (postcodes, units, "Federal Territory of", "Darul Ehsan") and adds
// the country a Malaysian or Singaporean CV leaves out.
const FieldPlace = "place"

// The places a country the CV leaves out may be added from: Malaysia's
// states and federal territories and its main towns, and Singapore's towns
// (estates). The CV reader adds a country from the same places
// (ai/src/hiringplug_ai/parsing/location.py): keep the two alike.
var placeCountries = []struct {
	name   string
	places *regexp.Regexp
}{
	{"Malaysia", regexp.MustCompile(`(?i)\b(?:johor|kedah|kelantan|melaka|malacca|negeri\s+sembilan|pahang|penang|` +
		`pulau\s+pinang|perak|perlis|sabah|sarawak|selangor|terengganu|kuala\s+lumpur|putrajaya|labuan|petaling\s+jaya|` +
		`shah\s+alam|subang\s+jaya|klang|cyberjaya|ipoh|seremban|kuching|kota\s+kinabalu|kuantan|kota\s+bharu|` +
		`alor\s+setar|miri)\b`)},
	{"Singapore", regexp.MustCompile(`(?i)\b(?:tampines|jurong|woodlands|punggol|sengkang|bedok|yishun|hougang|` +
		`serangoon|clementi|bishan|sembawang|ang\s+mo\s+kio|toa\s+payoh|bukit\s+(?:batok|panjang|timah)|pasir\s+ris|` +
		`choa\s+chu\s+kang|marine\s+parade|tiong\s+bahru)(?:\s+(?:north|south|east|west|central))?\b`)},
}

// placeFromQuote reports whether a place can be read from its quote: each
// of its comma-separated parts is text of the quote, in the quote's order
// (what lies between them left out), and the last part may be a country the
// quote leaves out when the quote names a state or town of it ("Cheras,
// Kuala Lumpur, Malaysia" from "Cheras, Kuala Lumpur"). Nothing else may be
// added: not another country, nor a country from a place of elsewhere.
func placeFromQuote(value, quote string) bool {
	parts := strings.Split(value, ",")
	whole := squash(quote)
	if last := squash(parts[len(parts)-1]); last != "" && !strings.Contains(whole, last) {
		if !addedCountry(strings.TrimSpace(parts[len(parts)-1]), quote) {
			return false
		}
		parts = parts[:len(parts)-1]
	}
	at := 0
	for _, part := range parts {
		p := squash(part)
		i := strings.Index(whole[at:], p)
		if p == "" || i < 0 {
			return false
		}
		at += i + len(p)
	}
	return len(parts) > 0
}

// addedCountry reports whether country may be added to a place read from
// quote: the quote names one of its states or towns.
func addedCountry(country, quote string) bool {
	for _, c := range placeCountries {
		if c.name == country && c.places.MatchString(quote) {
			return true
		}
	}
	return false
}
