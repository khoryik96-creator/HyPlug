package country_test

import (
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
)

// webCodes are the web app's ALL_COUNTRIES.
func webCodes(t *testing.T) []string {
	t.Helper()
	src, err := os.ReadFile("../../../../web/src/components/countries.ts")
	require.NoError(t, err)
	_, list, ok := strings.Cut(string(src), "ALL_COUNTRIES")
	require.True(t, ok)
	list, _, _ = strings.Cut(list, "];")
	codes := regexp.MustCompile(`"([A-Z]{2})"`).FindAllStringSubmatch(list, -1)
	require.Greater(t, len(codes), 200)
	out := make([]string, len(codes))
	for i, c := range codes {
		out[i] = c[1]
	}
	return out
}

func TestEveryCountryOfTheWebsListsHasAName(t *testing.T) {
	t.Parallel()
	codes := webCodes(t)
	assert.ElementsMatch(t, codes, country.Codes(), "country.go and web/src/components/countries.ts list the same countries")
	for _, code := range codes {
		name := country.Name(code)
		assert.NotEqual(t, code, name)
		assert.Equal(t, code, country.Code(name), "%s is read back", name)
		assert.Equal(t, code, country.Of("Main Street 1, "+name), name)
	}
	assert.Equal(t, "Kuwait", country.Name("KW"))
	assert.Equal(t, "Saudi Arabia", country.Name("SA"))
	assert.Equal(t, "Hong Kong", country.Name("HK"), "short, as before")
	assert.Equal(t, "Myanmar", country.Name("MM"))
	assert.Equal(t, "ZZ", country.Name("ZZ"), "no country's code stays as it is")
}

func TestTheWebKnowsTheSameOtherNames(t *testing.T) {
	t.Parallel()
	src, err := os.ReadFile("../../../../web/src/components/countryNames.ts")
	require.NoError(t, err)
	_, list, ok := strings.Cut(string(src), "OTHER_NAMES")
	require.True(t, ok)
	list, _, _ = strings.Cut(list, "};")
	web := map[string]string{}
	for _, m := range regexp.MustCompile(`\b([A-Z]{2}): "([^"]+)"`).FindAllStringSubmatch(list, -1) {
		web[m[1]] = m[2]
	}
	assert.Equal(t, country.AlsoCalled(), web, "countryNames.ts has the other names of country.go")
}

func TestACountryIsKnownByItsUsualNamesAndCodes(t *testing.T) {
	t.Parallel()
	for text, want := range map[string]string{
		"UK": "GB", "U.K.": "GB", "England": "GB", "Great Britain": "GB", "USA": "US", "U.S.A.": "US", "United States of America": "US",
		"UAE": "AE", "KSA": "SA", "Kingdom of Saudi Arabia": "SA", "Viet Nam": "VN", "Türkiye": "TR", "Turkiye": "TR", "Turkey": "TR",
		"Czech Republic": "CZ", "Czechia": "CZ", "Korea": "KR", "Korea, Republic of": "KR", "Republic of Korea": "KR", "Burma": "MM",
		"Myanmar (Burma)": "MM", "Ivory Coast": "CI", "Côte d'Ivoire": "CI", "Macau": "MO", "Macao SAR China": "MO",
		"Hong Kong SAR China": "HK", "Brunei Darussalam": "BN", "The Netherlands": "NL", "Holland": "NL", "Russian Federation": "RU",
		"Iran, Islamic Republic of": "IR", "Trinidad and Tobago": "TT", "Saint Lucia": "LC", "Bosnia and Herzegovina": "BA",
		"Democratic Republic of the Congo": "CD", "Timor-Leste": "TL", " kuwait ": "KW",
		"sa": "SA", "QA": "QA", "SAU": "SA", "GBR": "GB", "TUR": "TR",
	} {
		assert.Equal(t, want, country.Code(text), text)
	}
	for _, text := range []string{"", "ZZ", "XX", "KL", "Atlantis", "ZZZ", "sau", "Riyadh", "New Jersey"} {
		assert.Empty(t, country.Code(text), text)
	}
	assert.Empty(t, country.Named("SA"), "a code is not a name")
}

func TestAPlaceIsInItsCountry(t *testing.T) {
	t.Parallel()
	for place, want := range map[string]string{
		"Riyadh": "SA", "Jeddah, Makkah Region": "SA", "Dubai": "AE", "Doha": "QA", "Kuwait City": "KW", "Muscat": "OM", "Manama": "BH",
		"London, Ontario, Canada": "CA", "London, Ontario": "CA", "Birmingham, Alabama": "US", "Atlanta, Georgia": "US", "Tbilisi, Georgia": "GE",
		"Newark, New Jersey": "US", "Santa Fe, New Mexico": "US", "Sydney, New South Wales": "AU", "Port Moresby, Papua New Guinea": "PG",
		"Bucharest, Romania": "RO", "Osaka": "JP", "Kuala Lumpur": "MY", "George Town, Penang": "MY",
		"Hyderabad, Telangana": "IN", "Hyderabad, Pakistan": "PK", "Santo Domingo, Dominican Republic": "DO",
	} {
		assert.Equal(t, want, country.Of(place), place)
		assert.True(t, country.In(place, want), place)
	}
	for _, place := range []string{"", "Hyderabad", "Remote", "Latin America", "Bank of America Tower", "Work with us"} {
		assert.Empty(t, country.Of(place), place)
	}
	in := func(place, code string) bool { return country.In(place, code) }
	assert.True(t, in("Al Kharj, SA", "SA"), "a closing code")
	assert.False(t, in("Adelaide, SA", "SA"), "South Australia")
	assert.False(t, in("Fresno, CA", "CA"), "California")
	assert.False(t, in("Bucharest, Romania", "OM"), `"oman" inside a word`)
	assert.False(t, in("Lagos, Nigeria", "NE"))
	assert.False(t, in("London, Ontario", "GB"))
	assert.False(t, in("Belfast, Northern Ireland", "IE"))
	assert.False(t, in("Riyadh", "AE"))
	assert.True(t, in("Dubai, Riyadh, Jeddah", "AE"), "several cities: each country")
	assert.True(t, in("Dubai, Riyadh, Jeddah", "SA"))
	assert.True(t, in("New York, US", "US"))
	assert.False(t, country.Mentions("Manager, IT", "IT"), "a code counts only in a place, not in a title")
	assert.False(t, country.Mentions("Finance Manager, CA", "US"), "nor a state's")
	assert.False(t, country.Mentions("Join us", "US"))
}

func TestAPlaceThatEndsInAStateIsInItsCountryOnly(t *testing.T) {
	t.Parallel()
	for place, c := range map[string]struct{ in, not string }{
		"Dublin, Ohio": {"US", "IE"}, "Dublin, OH": {"US", "IE"}, "Dublin, OH 43017": {"US", "IE"}, "Dublin, OH (Remote)": {"US", "IE"},
		"Alexandria, Virginia": {"US", "EG"}, "Medina, Ohio": {"US", "SA"}, "Melbourne, FL": {"US", "AU"}, "Laguna Beach, CA": {"US", "PH"},
		"Clark, NJ": {"US", "PH"}, "Athens, GA": {"US", "GR"}, "Athens, Georgia": {"US", "GR"}, "Paris, TX": {"US", "FR"}, "Bethlehem, PA": {"US", "PS"},
		"Lebanon, PA": {"US", "LB"}, "Plano, TX": {"US", "MY"}, "Irvine, CA": {"US", "CA"}, "Cambridge, MA": {"US", "GB"}, "Vancouver, WA": {"US", "CA"},
		"Perth, Ontario": {"CA", "AU"}, "London, ON": {"CA", "GB"}, "Toronto, ON M5V 2T6": {"CA", "US"}, "Toronto, CA": {"CA", "US"},
		// The same letters, in the country of the city before them.
		"Perth, WA": {"AU", "US"}, "Perth CBD, WA 6000": {"AU", "US"}, "Chennai, TN": {"IN", "US"}, "Bogota, DC": {"CO", "US"}, "Amsterdam, NH": {"NL", "US"},
		"Lagos, LA": {"NG", "US"}, "Milano, MI": {"IT", "US"}, "Berlin, DE": {"DE", "US"}, "Bengaluru, IN": {"IN", "US"}, "Jakarta, ID": {"ID", "US"},
		"Zoetermeer, NL": {"NL", "CA"}, "Washington, DC": {"US", "CO"},
	} {
		assert.True(t, country.In(place, c.in), "%s is in %s", place, c.in)
		assert.False(t, country.In(place, c.not), "%s is not in %s", place, c.not)
	}
	assert.True(t, country.In("London, New York", "GB"), "two cities, not a state")
	assert.True(t, country.In("Austin, TX / Dublin, Ireland", "IE"), "each place on its own")
	assert.Equal(t, "US", country.State("Vienna, VA"))
	assert.Empty(t, country.State("Vienna, VA; Penang"), "not all of them")
	assert.Empty(t, country.State("Vienna"))
	assert.False(t, country.Mentions("Site Engineer, Dublin, OH", "IE"))
}

func TestAPlaceNamedAfterACountryOrACityIsNotInIt(t *testing.T) {
	t.Parallel()
	for place, want := range map[string]string{
		"Holland Village": "SG", "Holland Drive": "SG", "Kent Ridge": "SG", "Clark Quay": "SG", "Little India, Singapore": "SG",
		"Medan Tuanku": "MY", "Mount Austin": "MY", "Taman Austin": "MY", "Little India, Klang": "MY", "Surat Thani": "TH",
		"Little India": "", "Jordan, Kowloon": "", "Perth Road": "", "Menara Dubai": "", "London Weighbridge, Lot 5": "", "Jalan Medan 3": "",
		// The whole of a part, with a postcode or "City" beside it.
		"Riyadh 11564": "SA", "Olaya, Riyadh": "SA", "Riyadh (On-site)": "SA", "Jeddah - Saudi Arabia": "SA", "Kuwait City": "KW", "Dubai City": "AE", "London SW1A 1AA, UK": "GB",
	} {
		assert.Equal(t, want, country.Of(place), place)
	}
	assert.True(t, country.Says("London"), "in one of two countries")
	for _, place := range []string{"", "Remote", "KL office", "Level 5, Contoh Tower", "Latin America"} {
		assert.False(t, country.Says(place), place)
	}
	for _, place := range []string{"Doha, Qatar", "Riyadh, Riyadh, Saudi Arabia", "Petaling Jaya, Selangor", "Port Klang", "London", "Austin, TX", "US", "Penang or Johor"} {
		assert.True(t, country.IsPlace(place), place)
	}
	for _, words := range []string{"", "Charge, Kuala Lumpur", "Oil and Gas, Kuwait", "China Tax", "US GAAP", "Training", "Bank of America", "2026"} {
		assert.False(t, country.IsPlace(words), words)
	}
}
