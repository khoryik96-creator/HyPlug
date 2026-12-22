package currencies

import (
	"os"
	"regexp"
	"slices"
	"strings"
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

func TestAWordSeveralCountriesUseSaysWhichItMayBe(t *testing.T) {
	kroner := In("25,000 kroner")[0]
	assert.Empty(t, kroner.Code)
	assert.True(t, kroner.Fits("DKK"))
	assert.False(t, kroner.Fits("MYR"))
	yen := In("¥5,000")[0]
	assert.Equal(t, "JPY", yen.Code)
	assert.True(t, yen.Fits("CNY"))
	assert.Nil(t, In("5,000 canadian dollars")[0].May)
}

func TestAmountsAreFoundInAnyTextAndOnlyAmounts(t *testing.T) {
	for text, want := range map[string]string{
		"OMR 850 a month": "OMR 850", "on 750 BHD.": "750 BHD", "paid BHD 750": "BHD 750", "850 dinars": "850 dinars",
		"about 850 rials": "850 rials", "₱45,000": "₱45,000", "12,000 zł": "12,000 zł", "10,000,000 đồng": "10,000,000 đồng",
		"900,000 won": "900,000 won", "Rs45,000": "Rs45,000", "CNY 20,000": "CNY 20,000", "CNY 2024 a month": "CNY 2024", "AED 2000": "AED 2000",
		"since 2023 AED 12 an hour": "AED 12", "since 2023 AED 1200": "AED 1200", "9,000 won't do": "",
		"start after CNY 2027": "", "RS232 and RS485": "", "PHP 8.10": "", "Contoh Sdn Bhd 300 staff": "", "CAD 2024": "",
		"Sek 7, 40000 Shah Alam": "", "won 3 awards": "", "in 2019 won an award": "", "AED 2 day course": "",
	} {
		got := ""
		for _, at := range AmountsIn(text) {
			got += text[at[0]:at[1]]
		}
		assert.Equal(t, want, got, text)
	}
}

// What the browser and the AI worker read money with, from their own source.
const (
	webList = "../../../../web/src/components/currencies.ts"
	aiList  = "../../../../ai/src/hiringplug_ai/currencies.py"
	cvRules = "../../../../ai/cvstudio/engine/cvstudio_cv_normalize.py"
)

func sourceOf(t *testing.T, path string) string {
	t.Helper()
	source, err := os.ReadFile(path) //nolint:gosec // one of the three above
	require.NoError(t, err)
	return string(source)
}

func TestTheScreensAndTheAIWorkerKnowTheSameCurrencies(t *testing.T) {
	quoted := regexp.MustCompile(`"([^"]+)"`)
	for _, path := range []string{webList, aiList} {
		source := strings.Join(regexp.MustCompile(`(?s)= \[.*?\]`).FindAllString(sourceOf(t, path), -1), "\n") // its lists
		var codes, other []string
		for _, m := range quoted.FindAllStringSubmatch(source, -1) {
			if regexp.MustCompile(`^[A-Z]{3}$`).MatchString(m[1]) && !slices.Contains([]string{"RMB", "NTD"}, m[1]) {
				codes = append(codes, m[1])
			} else {
				other = append(other, strings.ToLower(m[1]))
			}
		}
		slices.Sort(codes)
		assert.ElementsMatch(t, Codes(), slices.Compact(codes), path)
		for _, c := range all {
			for _, sign := range c.Signs {
				sign = strings.TrimSuffix(strings.ToLower(sign), ".")
				assert.True(t, slices.ContainsFunc(other, func(w string) bool { return strings.HasSuffix(sign, w) }), "%s: %s", path, sign)
			}
			for _, name := range slices.Concat(c.Names, c.Beside) {
				name = strings.ToLower(name)
				assert.True(t, slices.ContainsFunc(other, func(w string) bool { return strings.HasSuffix(name, w) }), "%s: %s", path, name)
			}
		}
	}
}

func TestPayInEveryCurrencyIsLeftOutOfAFormattedCV(t *testing.T) {
	source := sourceOf(t, cvRules)
	part := func(name string) string {
		from := strings.Index(source, name+" = (")
		require.Positive(t, from, name)
		body := source[from:]
		var pattern strings.Builder
		for _, m := range regexp.MustCompile(`r"([^"]*)"`).FindAllStringSubmatch(body[:strings.Index(body, "\n)")], -1) {
			pattern.WriteString(m[1])
		}
		return regexp.MustCompile(`\(\?<![^)]*\)`).ReplaceAllString(pattern.String(), "") // Go has no look-behind
	}
	code := regexp.MustCompile(`(?i)^` + part("_CV_PAY_CURRENCY_CODE") + `$`)
	sign := regexp.MustCompile(`(?i)^` + part("_CV_PAY_CURRENCY_SYMBOL") + `$`)
	word := regexp.MustCompile(`(?i)^` + part("_CV_PAY_CURRENCY_WORD") + `$`)
	for _, c := range all {
		assert.Regexp(t, code, c.Code)
		for _, s := range c.Signs {
			assert.True(t, code.MatchString(s) || sign.MatchString(s), s)
		}
		for _, n := range slices.Concat(c.Names, c.Beside) {
			assert.Regexp(t, word, n)
		}
	}
}
