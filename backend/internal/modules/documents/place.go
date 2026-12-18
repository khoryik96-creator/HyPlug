package documents

import (
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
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
		`alor\s+setar|miri|puchong|cheras|kajang|bangi|ampang|bangsar|mont\s+kiara|damansara|seri\s+kembangan|` +
		`semenyih|rawang|sepang|setapak|kepong|wangsa\s+maju|bukit\s+jalil|butterworth|bukit\s+mertajam|taiping|` +
		`sungai\s+petani|kangar|sandakan|tawau|bintulu|sibu|muar|kluang|batu\s+pahat|skudai|nilai|port\s+dickson)\b`)},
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
	if !aPlace(value) {
		return false
	}
	parts := strings.Split(value, ",")
	whole := squash(quote)
	if last := squash(parts[len(parts)-1]); last != "" && !strings.Contains(whole, last) {
		kept := parts[:len(parts)-1]
		if len(kept) == 0 || aCountry.MatchString(strings.TrimSpace(kept[len(kept)-1])) ||
			!addedCountry(strings.TrimSpace(parts[len(parts)-1]), strings.Join(kept, ",")) {
			return false
		}
		parts = kept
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

// aPlace reports whether a value reads as where someone lives (a town, its
// state and country, or an address), not a line of their work history
// copied word for word ("• Launched Northwind Pay in, the first corporate
// internet banking to use Malaysia's Digital ID"): no bullet or list mark,
// not two words only a sentence has, no part longer than an address's, and
// no longer than an address runs. The CV reader keeps the same rule
// (reads_as_place in ai/src/hiringplug_ai/parsing/location.py): keep the two alike.
func aPlace(value string) bool {
	value = strings.TrimSpace(value)
	if value == "" || utf8.RuneCountInString(value) > placeAtMost || strings.ContainsAny(value, "@•▪●◦■►✓✔") ||
		listMark.MatchString(value) {
		return false
	}
	for _, part := range strings.Split(value, ",") {
		if len(strings.Fields(part)) > partWordsAtMost {
			return false
		}
	}
	// Words as written between spaces and commas: "Barrow-in-Furness" is one.
	said := 0
	for _, word := range strings.FieldsFunc(value, func(r rune) bool { return unicode.IsSpace(r) || r == ',' }) {
		if sentenceWords[strings.Trim(word, "().;:!?")] {
			said++
		}
	}
	return said < 2
}

const (
	placeAtMost     = 120 // an address runs at most this long (the CV reader's _ABOUT)
	partWordsAtMost = 8   // "No 12 Jalan Contoh 50450 Kuala Lumpur" on one line is 7
)

var listMark = regexp.MustCompile(`^[-*–—]\s`)

// sentenceWords are words a sentence has, written in small letters as in a
// sentence. Two make a sentence; one may be part of a place's name
// ("Sankt Johann in Tirol", "Stow on the Wold"). "Trinidad and Tobago",
// "Isle of Man" and "off Jalan Klang Lama" are places, so "and", "of" and
// "off" are not among them.
var sentenceWords = map[string]bool{
	"the": true, "to": true, "in": true, "for": true, "with": true, "from": true, "by": true, "was": true,
	"were": true, "are": true, "been": true, "has": true, "have": true, "had": true, "our": true, "my": true,
	"their": true, "his": true, "her": true, "we": true, "which": true, "who": true, "that": true, "this": true,
	"into": true, "than": true, "also": true, "while": true,
}

// addedCountry reports whether country may be added to a place's own parts
// (its town and state, as read): they name one of its states or towns, not
// only a street named after one ("Woodlands Road", "Jalan Ipoh").
func addedCountry(country, kept string) bool {
	for _, c := range placeCountries {
		if c.name != country {
			continue
		}
		for _, m := range c.places.FindAllStringIndex(kept, -1) {
			if !streetAfter.MatchString(kept[m[1]:]) && !streetBefore.MatchString(kept[:m[0]]) {
				return true
			}
		}
	}
	return false
}

// A street's words after or before a place's name: "Woodlands Road", "Jalan Ipoh".
var (
	streetAfter = regexp.MustCompile(`(?i)^\s+(?:road|rd|street|st|close|avenue|ave|drive|dr|lane|ln|crescent|cres|` +
		`way|walk|link|terrace|boulevard|highway|hwy)\b`)
	streetBefore = regexp.MustCompile(`(?i)\b(?:jalan|jln|lorong|lrg|lebuh|lebuhraya|persiaran|lengkok|changkat|` +
		`lintang|solok)\s+$`)
	// A country of its own before the one added ("Napier, New Zealand, Singapore"): nothing is added to it.
	aCountry = regexp.MustCompile(`(?i)^(?:malaysia|singapore|indonesia|philippines|thailand|viet\s?nam|india|brunei|` +
		`hong\s+kong|australia|china|japan|south\s+korea|korea|taiwan|united\s+kingdom|uk|u\.k\.|england|scotland|wales|` +
		`united\s+states|usa|us|u\.s\.a?\.?|america|united\s+arab\s+emirates|uae|qatar|saudi\s+arabia|ksa|bangladesh|` +
		`pakistan|sri\s+lanka|nepal|myanmar|cambodia|laos|new\s+zealand|canada|germany|france|netherlands|ireland|` +
		`switzerland|italy|spain|portugal|belgium|austria|sweden|norway|denmark|finland|poland|russia|turkey|egypt|` +
		`south\s+africa|nigeria|kenya|mexico|brazil|argentina|oman|kuwait|bahrain|macau|mauritius|maldives)$`)
)
