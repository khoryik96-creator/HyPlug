package jobadder

// What a person's JobAdder record says that HyPlug has a place of its own for,
// besides who they are (ReadPerson): the drop-downs the agency added to its
// JobAdder (IT Skills, Residential Status, Currency) and what they earn and
// ask for. JobAdder gives a salary without its currency, and HyPlug holds one
// only with it: it is the Currency drop-down's or, when that was left empty (it
// mostly was), that of where they live (homeCurrency, the agency's own rule).
// What HyPlug still cannot hold as written stays on their JobAdder page.

import (
	"encoding/json"
	"math/big"
	"regexp"
	"slices"
	"strings"
)

// Extras are those values, as HyPlug keeps them (nil or empty: not said).
type Extras struct {
	Skills   []string
	Work     *WorkRight
	Current  *Salary
	Expected *SalaryRange
}

// WorkRight is whether someone may work here: the status and basis of a
// candidate's work authorization, and a note where JobAdder's words say more.
type WorkRight struct{ Status, Basis, Note string }

// Salary is one figure (exact, as written), its currency and what it is per.
type Salary struct{ Amount, Currency, Period string }

// SalaryRange is what someone asks for: Min alone, or Min to Max.
type SalaryRange struct {
	Min              string
	Max              *string
	Currency, Period string
}

// The agency's own drop-downs, by their labels in JobAdder (sameLabel).
const (
	labelSkills   = "it skills"
	labelResident = "residential status"
	labelCurrency = "currency"
)

// workRights are Residential Status's choices, by their words, as HyPlug's
// work authorization. HyPlug asks what lets an expat work here: "no visa
// required" says only that something does, so JobAdder's words stay as a note.
var workRights = map[string]WorkRight{
	"local citizen":            {Status: "local"},
	"permanent resident":       {Status: "expat_eligible", Basis: "permanent_resident"},
	"expat no visa required":   {Status: "expat_eligible", Basis: "other", Note: "JobAdder: Expat, no visa required"},
	"expat work visa required": {Status: "requires_visa"},
}

// ReadExtras reads them from a candidate's record: record as the archive
// shows it, and whole with the pay kept apart from it (empty when there is none).
func ReadExtras(record, whole []byte) Extras {
	o := object(record)
	f := Extras{Skills: choices(o, labelSkills)}
	if is := choices(o, labelResident); len(is) == 1 {
		if w, ok := workRights[sameLabel(is[0])]; ok {
			f.Work = &w
		}
	}
	if len(whole) == 0 {
		return f
	}
	cur := ""
	switch is := choices(o, labelCurrency); len(is) {
	case 0:
		cur = homeCurrency(object(o["address"]))
	case 1:
		cur = currencyCode(is[0])
	}
	employment := object(object(whole)["employment"])
	f.Current = currentSalary(object(object(employment["current"])["salary"]), cur)
	f.Expected = expectedSalary(object(object(employment["ideal"])["salary"]), cur)
	return f
}

// sameLabel is a label (or a choice) to compare: its words, in small letters.
func sameLabel(s string) string { return strings.Join(words(s), " ") }

// choices are what is chosen in one of a record's own drop-downs ("custom":
// [{"name": "IT Skills", "value": ["Java", "PHP"]}], or one value alone).
func choices(o map[string]json.RawMessage, label string) []string {
	fields, err := items(o["custom"])
	if err != nil {
		return nil
	}
	var out []string
	for _, raw := range fields {
		field := object(raw)
		if name := text(field, "name"); name == nil || sameLabel(*name) != label {
			continue
		}
		if one := text(field, "value"); one != nil {
			out = append(out, strings.TrimSpace(*one))
			continue
		}
		many, err := items(field["value"])
		if err != nil {
			continue
		}
		for _, v := range many {
			if s := text(map[string]json.RawMessage{"v": v}, "v"); s != nil {
				out = append(out, strings.TrimSpace(*s))
			}
		}
	}
	return out
}

// codeInBrackets is where a Currency choice has its code: "Euro (EUR) - Used in
// the European Union".
var codeInBrackets = regexp.MustCompile(`\(([A-Z]{3})\)`)

// currencyCode is a Currency choice's three-letter code; "" when it has none.
func currencyCode(choice string) string {
	if currency.MatchString(choice) {
		return choice
	}
	if m := codeInBrackets.FindStringSubmatch(choice); m != nil {
		return m[1]
	}
	return ""
}

// homeCurrency is what a salary with no currency in JobAdder is in, by their
// address, as the agency decided: ringgit for someone in Malaysia or with no
// country, Singapore dollars for someone in Singapore (its name as the city
// says so too). "" for any other country: that salary is not taken over.
func homeCurrency(addr map[string]json.RawMessage) string {
	if code := countryOf(addr); code != nil {
		return map[string]string{"MY": "MYR", "SG": "SGD"}[*code]
	}
	for _, k := range []string{"countryCode", "country"} {
		if named(addr, k) != nil { // one HyPlug does not know
			return ""
		}
	}
	for _, k := range []string{"city", "state"} {
		if s := named(addr, k); s != nil && slices.Contains(words(*s), "singapore") {
			return "SGD"
		}
	}
	return "MYR"
}

// measure is a salary's currency (its own, else cur) and period; false when
// either is not said, or is one HyPlug does not have (a week).
func measure(salary map[string]json.RawMessage, cur string) (code, period string, ok bool) {
	if own := text(salary, "currency"); own != nil {
		cur = currencyCode(strings.TrimSpace(*own))
	}
	period = periods[strings.ToLower(strings.TrimSpace(ptr(text(salary, "ratePer"))))]
	return cur, period, cur != "" && period != ""
}

// figure is a pay amount as written, when HyPlug can hold it; 0 is none said.
func figure(salary map[string]json.RawMessage, key string) (written string, value *big.Rat) {
	s, given := number(salary, key)
	if !given || !amountText.MatchString(s) {
		return "", nil
	}
	v, ok := new(big.Rat).SetString(s)
	if !ok || v.Sign() == 0 {
		return "", nil
	}
	return s, v
}

func currentSalary(salary map[string]json.RawMessage, cur string) *Salary {
	code, period, ok := measure(salary, cur)
	amount, value := figure(salary, "rate")
	if !ok || value == nil {
		return nil
	}
	return &Salary{Amount: amount, Currency: code, Period: period}
}

// expectedSalary is a range, or its one figure when only one is said or both
// are the same; one that runs backwards is none.
func expectedSalary(salary map[string]json.RawMessage, cur string) *SalaryRange {
	code, period, ok := measure(salary, cur)
	low, from := figure(salary, "rateLow")
	high, to := figure(salary, "rateHigh")
	if !ok || (from == nil && to == nil) {
		return nil
	}
	out := &SalaryRange{Min: low, Currency: code, Period: period}
	switch {
	case from == nil:
		out.Min = high
	case to == nil || from.Cmp(to) == 0:
	case from.Cmp(to) > 0:
		return nil
	default:
		out.Max = &high
	}
	return out
}
