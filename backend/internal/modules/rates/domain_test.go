package rates

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestParseBNMReadsEachCurrencysMiddleRateAndItsUnit(t *testing.T) {
	t.Parallel()
	body := []byte(`{"data": [
		{"currency_code": "USD", "unit": 1, "rate": {"date": "2026-12-09", "buying_rate": 4.40, "selling_rate": 4.44, "middle_rate": 4.4215}},
		{"currency_code": "JPY", "unit": 100, "rate": {"date": "2026-12-09", "buying_rate": 2.93, "selling_rate": 2.97, "middle_rate": 2.95}},
		{"currency_code": "SGD", "unit": 1, "rate": {"date": "2026-12-08", "buying_rate": 3.2, "selling_rate": 3.3, "middle_rate": null}},
		{"currency_code": "XDR", "unit": 1, "rate": {"date": "2026-12-09", "buying_rate": null, "selling_rate": null, "middle_rate": null}},
		{"currency_code": "MYR", "unit": 1, "rate": {"date": "2026-12-09", "middle_rate": 1}},
		{"currency_code": "bad!", "unit": 1, "rate": {"date": "2026-12-09", "middle_rate": 1}},
		{"currency_code": "EUR", "unit": 0, "rate": {"date": "2026-12-09", "middle_rate": 4.9}},
		{"currency_code": "GBP", "unit": 1, "rate": {"date": "yesterday", "middle_rate": 5.6}},
		{"currency_code": "AUD", "unit": 1, "rate": {"date": "2026-12-09", "middle_rate": -1}}
	], "meta": {"quote": "rm", "session": "1200"}}`)
	got, err := ParseBNM(body)
	require.NoError(t, err)
	day := func(s string) time.Time { d, _ := time.Parse(time.DateOnly, s); return d }
	assert.Equal(t, []Rate{
		{Currency: "USD", Unit: 1, Ringgit: "4.4215", Date: day("2026-12-09")},
		{Currency: "JPY", Unit: 100, Ringgit: "2.95", Date: day("2026-12-09")},
		{Currency: "SGD", Unit: 1, Ringgit: "3.25", Date: day("2026-12-08")}, // no middle rate: buying and selling's middle
	}, got)
}

func TestParseBNMRefusesAnAnswerWithNoRates(t *testing.T) {
	t.Parallel()
	for _, body := range []string{``, `<html>busy</html>`, `{"data": []}`, `{"data": [{"currency_code": "USD", "unit": 1, "rate": {"date": "2026-12-09"}}]}`} {
		_, err := ParseBNM([]byte(body))
		assert.ErrorIs(t, err, ErrUnreadable, body)
	}
	// The error says nothing of what the answer held (no figures in logs).
	_, err := ParseBNM([]byte(`{"data": "4.4215"}`))
	assert.NotContains(t, err.Error(), "4.4215")
}

func TestRatesURLAsksForRinggit(t *testing.T) {
	t.Parallel()
	u, err := RatesURL("https://api.bnm.gov.my/public/exchange-rate")
	require.NoError(t, err)
	assert.Equal(t, "https://api.bnm.gov.my/public/exchange-rate?quote=rm", u)
	u, err = RatesURL("http://127.0.0.1:9/rates?quote=fx&session=1130")
	require.NoError(t, err)
	assert.Equal(t, "http://127.0.0.1:9/rates?quote=rm&session=1130", u, "always in ringgit")
	_, err = RatesURL("not a url")
	assert.Error(t, err)
}
