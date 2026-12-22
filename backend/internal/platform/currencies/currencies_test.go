package currencies

import (
	"os"
	"regexp"
	"slices"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEveryCurrencyIsFoundByItsCodeSignsAndNames(t *testing.T) {
	for _, c := range all {
		written := slices.Concat(c.Signs, c.Names)
		if !slices.Contains(unread, c.Code) {
			written = append(written, c.Code)
		}
		require.NotEmpty(t, written, c.Code)
		for _, w := range written {
			for _, text := range []string{w + " 15,000", "15,000 " + w} {
				found := In(text)
				if assert.NotEmpty(t, found, text) {
					assert.Equal(t, c.Code, found[0].Code, text)
				}
			}
		}
	}
}

func TestOrdinaryWordsAreNotMoney(t *testing.T) {
	for _, text := range []string{
		"15k, will try to get 18k", "Contoh Sdn Bhd 2019", "won an award in 2019", "a pen test in 2024",
		"used CAD for 5 years", "random checks", "branded goods", "wonderful",
	} {
		assert.Empty(t, In(text), text)
	}
}

func TestAWordSeveralCountriesUseIsAskedAbout(t *testing.T) {
	assert.Equal(t, "kroner", Unclear("25,000 kroner"))
	assert.Equal(t, "dollars", Unclear("5,000 dollars"))
	assert.Empty(t, Unclear("5,000 canadian dollars"))
	assert.Empty(t, Unclear("RM 5,000"))
}

func TestTheScreensOfferTheSameCurrencies(t *testing.T) {
	source, err := os.ReadFile("../../../../web/src/components/currencies.ts")
	require.NoError(t, err)
	var offered []string
	for _, m := range regexp.MustCompile(`"([A-Z]{3})"`).FindAllStringSubmatch(string(source), -1) {
		offered = append(offered, m[1])
	}
	assert.ElementsMatch(t, Codes(), offered)
}
