package contacts

import (
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
)

// The web app offers every country but NO_LINKEDIN_NUMBER: the same ones as
// here, so no one can choose a country the server refuses, and one added here
// is offered.
func TestFindHROffersTheCountriesItHasANumberFor(t *testing.T) {
	src, err := os.ReadFile("../../../../web/src/components/findHrCountries.ts")
	require.NoError(t, err)
	listed := func(name string) []string {
		_, list, ok := strings.Cut(string(src), name+": readonly string[] = [")
		require.True(t, ok, name)
		list, _, _ = strings.Cut(list, "];")
		return regexp.MustCompile(`[A-Z]{2}`).FindAllString(list, -1)
	}
	offered := listed("NO_LINKEDIN_NUMBER")
	for code := range HRCountries {
		offered = append(offered, code)
	}
	assert.ElementsMatch(t, country.Codes(), offered, "each country is either in HRCountries or in NO_LINKEDIN_NUMBER")
	for _, code := range listed("FIND_HR_USUAL") {
		assert.Contains(t, HRCountries, code, "a usual country is one of them")
	}
}

func TestEachCountryHasItsOwnNumberOnLinkedIn(t *testing.T) {
	number := regexp.MustCompile(`^[0-9]{8,9}$`)
	seen := map[string]string{}
	for code, c := range HRCountries {
		assert.Regexp(t, number, c.Geo, code)
		assert.NotEmpty(t, c.Name, code)
		assert.LessOrEqual(t, len(c.Name), 100, "the companion takes no longer name")
		assert.Empty(t, seen[c.Geo], "%s has the number of another country", code)
		seen[c.Geo] = code
	}
	// Those Find HR has always had, and some of the new ones.
	for code, want := range map[string]HRCountry{
		"MY": {"Malaysia", "106808692"}, "SG": {"Singapore", "102454443"}, "HK": {"Hong Kong SAR", "103291313"},
		"GB": {"United Kingdom", "101165590"}, "US": {"United States", "103644278"}, "AE": {"United Arab Emirates", "104305776"},
		"SA": {"Saudi Arabia", "100459316"}, "QA": {"Qatar", "104170880"}, "KW": {"Kuwait", "103239229"}, "BN": {"Brunei", "103809722"},
		"TR": {"Türkiye", "102105699"},
	} {
		assert.Equal(t, want, HRCountries[code], code)
	}
}
