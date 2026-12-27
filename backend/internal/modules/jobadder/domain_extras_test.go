package jobadder

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// The agency's own drop-downs, each choice as its JobAdder writes it.
func TestReadExtrasReadsTheAgencysDropDowns(t *testing.T) {
	read := func(custom string) Extras { return ReadExtras([]byte(`{"candidateId":7,"custom":[`+custom+`]}`), nil) }
	for choice, want := range map[string]*WorkRight{
		"Local Citizen":               {Status: "local"},
		"Permanent Resident":          {Status: "expat_eligible", Basis: "permanent_resident"},
		"Expat- No Visa Required":     {Status: "expat_eligible", Basis: "other", Note: "JobAdder: Expat, no visa required"},
		"Expat- Work Visa Required":   {Status: "requires_visa"},
		"expat - work visa required ": {Status: "requires_visa"},
		"Not sure":                    nil,
	} {
		assert.Equal(t, want, read(`{"fieldId":5,"name":"Residential Status","type":"List","value":"`+choice+`"}`).Work, choice)
	}
	assert.Equal(t, []string{"Java", "C/ C++", "PHP"}, read(`{"fieldId":3,"name":"IT Skills","type":"List","value":["Java"," C/ C++","PHP"]}`).Skills)
	assert.Equal(t, []string{"Java"}, read(`{"name":"it skills ","value":"Java"}`).Skills, "one value alone")
	for _, none := range []string{``, `{"name":"IT Skills"}`, `{"name":"IT Skills","value":null}`, `{"name":"IT Skills","value":[]}`, `{"name":"IT Skills","value":[7,null,""]}`,
		`{"name":"Industry","value":["Banking"]}`, `{"name":"Residential Status","value":["Local Citizen","Permanent Resident"]}`, `"IT Skills"`} {
		assert.Equal(t, Extras{}, read(none), none)
	}
	assert.Equal(t, Extras{}, ReadExtras([]byte(`{"custom":{"name":"IT Skills","value":["Java"]}}`), nil), "not a list of fields")
	assert.Equal(t, Extras{}, ReadExtras([]byte(`[]`), []byte(`x`)))
}

// A salary is whole only with its currency, which JobAdder keeps in a
// drop-down of its own; what HyPlug cannot hold as written is left out.
func TestReadExtrasReadsASalaryWithItsCurrency(t *testing.T) {
	read := func(cur, current, ideal string) Extras {
		record := `{"custom":[{"name":"Currency","value":` + cur + `}],"employment":{"current":{"salary":` + current + `},"ideal":{"salary":` + ideal + `}}}`
		kept, _, err := SplitPay([]byte(record))
		require.NoError(t, err)
		return ReadExtras(kept, []byte(record))
	}
	max9 := "9500.50"
	assert.Equal(t, Extras{Current: &Salary{"8000", "MYR", "month"}, Expected: &SalaryRange{"9000", &max9, "MYR", "month"}},
		read(`"Malaysian Ringgit (MYR)"`, `{"rate":8000,"ratePer":"Month"}`, `{"rateLow":9000,"rateHigh":9500.50,"ratePer":"Month"}`))
	assert.Equal(t, "EUR", read(`"Euro (EUR) - Used in the European Union"`, `{"rate":70000,"ratePer":"Year"}`, `null`).Current.Currency)
	assert.Equal(t, "SGD", read(`["SGD"]`, `{"rate":"50.5","ratePer":"Hour"}`, `null`).Current.Currency)
	assert.Equal(t, "USD", read(`"Thai Baht (THB)"`, `{"rate":70000,"ratePer":"Year","currency":"USD"}`, `null`).Current.Currency, "the salary's own")
	assert.Equal(t, "7000", read(`"MYR"`, `null`, `{"rateLow":0,"rateHigh":7000,"ratePer":"Month"}`).Expected.Min, "the one figure said")
	assert.Nil(t, read(`"MYR"`, `null`, `{"rateLow":7000,"rateHigh":7000.00,"ratePer":"Month"}`).Expected.Max, "the same figure twice is one")

	for _, c := range []struct{ why, cur, current, ideal string }{
		{"two currencies", `["MYR","SGD"]`, `{"rate":8000,"ratePer":"Month"}`, `{"rateLow":9000,"ratePer":"Month"}`},
		{"a currency with no code", `"Ringgit"`, `{"rate":8000,"ratePer":"Month"}`, `{"rateLow":9000,"ratePer":"Month"}`},
		{"no period", `"MYR"`, `{"rate":8000}`, `{"rateLow":9000}`},
		{"a period HyPlug does not have", `"MYR"`, `{"rate":800,"ratePer":"Week"}`, `{"rateLow":900,"ratePer":"Week"}`},
		{"no figure", `"MYR"`, `{"ratePer":"Month"}`, `{"rateLow":0,"rateHigh":0,"ratePer":"Month"}`},
		{"not a figure", `"MYR"`, `{"rate":"8k","ratePer":"Month"}`, `{"rateLow":-1,"ratePer":"Month"}`},
		{"more decimals than HyPlug keeps", `"MYR"`, `{"rate":8000.125,"ratePer":"Month"}`, `{"rateLow":1e4,"ratePer":"Month"}`},
		{"backwards", `"MYR"`, `null`, `{"rateLow":9000,"rateHigh":8000,"ratePer":"Month"}`},
	} {
		assert.Equal(t, Extras{}, read(c.cur, c.current, c.ideal), c.why)
	}
}

// With no Currency chosen, a salary is in that of where they live: ringgit too
// when no country is given; one from any other country is left out.
func TestReadExtrasReadsASalaryWithNoCurrencyByWhereTheyLive(t *testing.T) {
	for address, want := range map[string]string{
		`{"country":"Malaysia","countryCode":"MY"}`: "MYR",
		`{"country":"Malaysia"}`:                    "MYR",
		`{"city":"Ipoh"}`:                           "MYR",
		`{}`:                                        "MYR",
		`null`:                                      "MYR",
		`{"country":"Singapore","countryCode":"SG"}`: "SGD",
		`{"country":"Singapore"}`:                    "SGD",
		`{"city":"Singapore"}`:                       "SGD",
		`{"city":"Singapore","country":"Malaysia"}`:  "MYR",
		`{"country":"Thailand","countryCode":"TH"}`:  "",
		`{"country":"Nowhere"}`:                      "",
	} {
		record := `{"address":` + address + `,"custom":[{"name":"Currency","value":null}],"employment":{"current":{"salary":{"rate":8000,"ratePer":"Month"}},"ideal":{"salary":{"rateLow":9000,"ratePer":"Month"}}}}`
		got := ReadExtras([]byte(record), []byte(record))
		if want == "" {
			assert.Equal(t, Extras{}, got, address)
			continue
		}
		assert.Equal(t, Extras{Current: &Salary{"8000", want, "month"}, Expected: &SalaryRange{Min: "9000", Currency: want, Period: "month"}}, got, address)
	}
	record := `{"address":{"countryCode":"SG"},"custom":[{"name":"Currency","value":"Malaysian Ringgit (MYR)"}],"employment":{"current":{"salary":{"rate":8000,"ratePer":"Month"}}}}`
	assert.Equal(t, "MYR", ReadExtras([]byte(record), []byte(record)).Current.Currency, "the one JobAdder names comes first")
}
