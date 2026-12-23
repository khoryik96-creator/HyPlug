package documents

// Name, email and phone read two ways (1.183.0): whenever the AI reads a CV
// it is asked for them too, in the same question as the work history, and
// the worker sends its reading beside the rules' (readTwoWays) when the two
// differ. Here both are checked against the CV like every value: when both
// quote it, the rules' reading stays the field's value and the AI's is kept
// beside it, for Review details to show the field amber, "Read two ways:
// check"; when only one does, that one is the field's value.

import (
	"slices"
	"strings"
	"unicode"

	"github.com/oapi-codegen/nullable"

	"github.com/khoryik96-creator/hiringplug/backend/internal/api"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/currentjob"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/quote"
)

// twoWays settles the fields p read two ways in out (grounded already): the
// AI's reading is checked like any value (dropped, and counted, when the CV
// does not support it).
func (g *grounder) twoWays(p api.ParsedProfile, out *api.ParsedProfile) {
	if p.ReadTwoWays == nil {
		return
	}
	var kept []api.TwoWayReading
	for _, r := range *p.ReadTwoWays {
		field := twoWayField(out, r.Field)
		if field == nil || slices.ContainsFunc(kept, func(k api.TwoWayReading) bool { return k.Field == r.Field }) {
			continue
		}
		kind := FieldText
		if r.Field == api.TwoWayFieldFullName {
			kind = FieldName
		}
		if !g.ok(r.Other, kind) {
			continue // the AI's reading is not in the CV: the rules' stands alone
		}
		rules, err := field.Get()
		switch {
		case err != nil: // the rules' reading is not in the CV (dropped): the AI's is the value
			*field = nullable.NewNullableWithValue(r.Other)
		case SameReading(twoWayKey(r.Field), rules.Value, r.Other.Value): // one reading, written two ways
		default:
			kept = append(kept, r)
		}
	}
	if len(kept) > 0 {
		out.ReadTwoWays = &kept
	}
}

func twoWayField(p *api.ParsedProfile, f api.TwoWayField) *nullable.Nullable[api.SourcedText] {
	switch f {
	case api.TwoWayFieldFullName:
		return &p.FullName
	case api.TwoWayFieldEmail:
		return &p.Email
	case api.TwoWayFieldPhone:
		return &p.Phone
	}
	return nil
}

// twoWayKey is the Review details field a field read two ways is.
func twoWayKey(f api.TwoWayField) string {
	if f == api.TwoWayFieldFullName {
		return "name"
	}
	return string(f)
}

// SameReading reports whether two readings of a CV field (a Review details
// field: name, email, phone, ...) say the same: a name's words in any order
// and case, an email in any case, a phone's digits with or without its
// country code or leading 0, a location with or without a country the other
// leaves out, anything else ignoring case, spacing and typographic quotes and
// dashes. Two empty readings are the same.
func SameReading(field, a, b string) bool {
	switch field {
	case "name":
		x, y := nameWords(a), nameWords(b)
		slices.Sort(x)
		slices.Sort(y)
		return slices.Equal(x, y)
	case "email":
		return strings.EqualFold(strings.TrimSpace(a), strings.TrimSpace(b))
	case "phone":
		return samePhone(a, b)
	case "location":
		return samePlace(string(quote.Prepare(a)), string(quote.Prepare(b)))
	}
	return quote.Prepare(a) == quote.Prepare(b)
}

// samePlace: the same place, or one with a country the other leaves out
// ("Shah Alam, Selangor" is "Shah Alam, Selangor, Malaysia": a location
// corrected before the reader added countries).
func samePlace(a, b string) bool {
	if a == b {
		return true
	}
	if len(a) > len(b) {
		a, b = b, a
	}
	rest, added, ok := strings.Cut(strings.TrimPrefix(b, a), ",")
	return ok && a != "" && strings.TrimSpace(rest) == "" && country.Named(added) != ""
}

func nameWords(s string) []string {
	return strings.FieldsFunc(strings.ToLower(s), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) && r != '\'' })
}

// samePhone: the same digits, or one's digits ending the other's once
// leading zeros are off ("012-345 6789" is "+60 12-345 6789"), at least 8 of them.
func samePhone(a, b string) bool {
	x, y := digits(a), digits(b)
	if x == y {
		return true
	}
	x, y = strings.TrimLeft(x, "0"), strings.TrimLeft(y, "0")
	if len(x) > len(y) {
		x, y = y, x
	}
	return len(x) >= 8 && strings.HasSuffix(y, x)
}

func digits(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return r
		}
		return -1
	}, s)
}

// readingOf is what a CV reading gave for a Review details field ("" when
// nothing): the current title and company are the latest job's, as Review
// details picks it.
func readingOf(p api.ParsedProfile, field string) string {
	get := func(v nullable.Nullable[api.SourcedText]) string {
		if s, err := v.Get(); err == nil {
			return s.Value
		}
		return ""
	}
	switch field {
	case "name":
		return get(p.FullName)
	case "email":
		return get(p.Email)
	case "phone":
		return get(p.Phone)
	case "linkedinUrl":
		return get(p.LinkedinUrl)
	case "location":
		return get(p.Location)
	case "nationality":
		return get(p.Nationality)
	case "residenceCountry":
		return get(p.ResidenceCountry)
	case "industry":
		return get(p.Industry)
	case "noticePeriod":
		return get(p.NoticePeriod)
	case "currentTitle", "currentCompany":
		job := latestJob(p)
		if job == nil {
			return ""
		}
		if field == "currentTitle" {
			return get(job.Title)
		}
		return get(job.Company)
	}
	return ""
}

// otherReadingOf is the AI's reading of a field read two ways ("" when it
// was read one way).
func otherReadingOf(p api.ParsedProfile, field string) string {
	if p.ReadTwoWays == nil {
		return ""
	}
	for _, r := range *p.ReadTwoWays {
		if twoWayKey(r.Field) == field {
			return r.Other.Value
		}
	}
	return ""
}

// latestJob is the job the candidate has now: the one the server picked,
// else the one marked current, else the latest by its dates, else the first
// listed (as Review details and the profile, by currentjob.Shown).
func latestJob(p api.ParsedProfile) *api.ParsedJob {
	if p.SelectedEmployerIndex != nil {
		if i := *p.SelectedEmployerIndex; i >= 0 && i < len(p.Experience) {
			return &p.Experience[i]
		}
		return nil
	}
	jobs := make([]currentjob.Job, 0, len(p.Experience))
	for _, j := range p.Experience {
		start, _ := j.StartDate.Get()
		end, _ := j.EndDate.Get()
		jobs = append(jobs, currentjob.Job{Current: j.Current, Start: start, End: end})
	}
	if i := currentjob.Shown(jobs, -1); i >= 0 {
		return &p.Experience[i]
	}
	return nil
}
