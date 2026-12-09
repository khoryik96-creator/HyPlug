package rates

// The rates rules, as plain functions on plain values: no database, no HTTP.
// Reading Bank Negara Malaysia's answer (GET /public/exchange-rate, quote=rm):
//
//	{"data": [{"currency_code": "JPY", "unit": 100,
//	           "rate": {"date": "2026-12-09", "buying_rate": 2.93, "selling_rate": 2.97, "middle_rate": 2.95}}],
//	 "meta": {"quote": "rm", "session": "1200", ...}}
//
// A rate is ringgit for `unit` units of the currency: 1 for most, 100 for
// such as JPY, IDR and KRW.

import (
	"bytes"
	"encoding/json"
	"errors"
	"math/big"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// Source names where the rates come from.
const Source = "Bank Negara Malaysia"

// FetchEvery is how often the rates are fetched.
const FetchEvery = 24 * time.Hour

// Rate is a currency's rate to the ringgit on a day.
type Rate struct {
	Currency string
	Unit     int
	Ringgit  string // ringgit for Unit units, a decimal ("2.95")
	Date     time.Time
}

// Stored is a rate as kept, with when it was fetched.
type Stored struct {
	Rate
	FetchedAt time.Time
}

// ErrUnreadable is an answer that holds no rates. It says nothing of what
// the answer held.
var ErrUnreadable = errors.New("the answer held no exchange rates that could be read")

var currencyCode = regexp.MustCompile(`^[A-Z]{3}$`)

type bnmAnswer struct {
	Data []struct {
		Currency string `json:"currency_code"`
		Unit     json.Number
		Rate     struct {
			Date    string       `json:"date"`
			Buying  *json.Number `json:"buying_rate"`
			Selling *json.Number `json:"selling_rate"`
			Middle  *json.Number `json:"middle_rate"`
		} `json:"rate"`
	} `json:"data"`
}

// ParseBNM reads Bank Negara Malaysia's answer: each currency's middle rate
// (or, without one, the middle of its buying and selling rates). An entry
// that cannot be read is left out; an answer with none is ErrUnreadable.
func ParseBNM(body []byte) ([]Rate, error) {
	var answer bnmAnswer
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.UseNumber()
	if err := dec.Decode(&answer); err != nil {
		return nil, ErrUnreadable
	}
	out := make([]Rate, 0, len(answer.Data))
	seen := map[string]bool{}
	for _, d := range answer.Data {
		code := strings.ToUpper(strings.TrimSpace(d.Currency))
		if !currencyCode.MatchString(code) || code == "MYR" || seen[code] {
			continue
		}
		unit, err := d.Unit.Int64()
		if err != nil || unit < 1 || unit > 1_000_000 {
			continue
		}
		day, err := time.Parse(time.DateOnly, d.Rate.Date)
		if err != nil {
			continue
		}
		rate := middle(d.Rate.Middle, d.Rate.Buying, d.Rate.Selling)
		if rate == nil {
			continue
		}
		seen[code] = true
		out = append(out, Rate{Currency: code, Unit: int(unit), Ringgit: trimDecimal(rate.FloatString(8)), Date: day})
	}
	if len(out) == 0 {
		return nil, ErrUnreadable
	}
	return out, nil
}

// middle is the middle rate, or the middle of buying and selling; nil when
// there is no positive one.
func middle(mid, buy, sell *json.Number) *big.Rat {
	if r := positive(mid); r != nil {
		return r
	}
	b, s := positive(buy), positive(sell)
	if b == nil || s == nil {
		return nil
	}
	return new(big.Rat).Quo(new(big.Rat).Add(b, s), big.NewRat(2, 1))
}

func positive(n *json.Number) *big.Rat {
	if n == nil {
		return nil
	}
	r, ok := new(big.Rat).SetString(n.String())
	if !ok || r.Sign() <= 0 || r.Cmp(big.NewRat(1_000_000_000, 1)) >= 0 {
		return nil
	}
	return r
}

// trimDecimal drops trailing zeros: "2.95000000" → "2.95", "4.00000000" → "4".
func trimDecimal(s string) string {
	if !strings.Contains(s, ".") {
		return s
	}
	return strings.TrimSuffix(strings.TrimRight(s, "0"), ".")
}

// RatesURL is the address to fetch, always asking for rates in ringgit for
// the foreign currency (quote=rm), as they are read.
func RatesURL(base string) (string, error) {
	u, err := url.Parse(base)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return "", errors.New("the exchange rates address is not a URL")
	}
	q := u.Query()
	q.Set("quote", "rm")
	u.RawQuery = q.Encode()
	return u.String(), nil
}
