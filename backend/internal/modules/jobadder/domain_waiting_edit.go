package jobadder

// What a waiting record's edit form shows and takes (00348), as pure
// functions: money taken out of the texts shown (as in the record's
// fields), the longest value of each field, a placement's own checks (a
// company's, contact's and job's are their modules': Clients, Jobs), and
// which changes are none.

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/country"
	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/redact"
)

// WaitingField is a field of a waiting record's form: what Make live writes
// and what JobAdder sent, as shown.
type WaitingField struct {
	Name             string
	Value, Sent      *string // a company's or contact's: their choice id (nil: JobAdder gave no record of the one Shown names)
	Shown, SentShown *string // a company's or contact's name; a status's SentShown is JobAdder's own word for it
	Changed          bool
	Required         bool
	HidesMoney       bool // an amount was taken out of Value or Sent
	Locked           bool // cannot be edited: saving the text shown would lose the amount
}

// waitingLimits are the longest values HyPlug's own forms take, in
// characters (their contracts'), by entity and field.
var waitingLimits = map[string]map[string]int{
	"companies":  {"name": 200, "website": 300, "phone": 40, "linkedinUrl": 300, "industry": 100, "address": 500, "city": 100, "about": 4000},
	"contacts":   {"firstName": 100, "lastName": 100, "position": 200, "email": 254, "mobile": 40, "phone": 40},
	"jobs":       {"title": 200, "location": 200, "description": 20000},
	"placements": {"jobTitle": 200, "companyName": 200},
}

// moneyTexts are the fields that are free text: an amount of money in one
// is never shown, nor taken.
var moneyTexts = map[string]bool{"name": true, "firstName": true, "lastName": true, "position": true, "title": true, "location": true,
	"description": true, "jobTitle": true, "companyName": true}

// isRef reports a field that names a company or contact.
func isRef(field string) bool { return field == "company" || field == "contact" }

// shownText is a field's value as the form shows it, and whether an amount
// of money was taken out of it.
func shownText(field string, value *string) (*string, bool) {
	if value == nil || !moneyTexts[field] {
		return value, false
	}
	without := redact.WithoutMoney(*value)
	return &without, without != *value
}

// textFields are the form's fields that are not a company or contact (the
// caller adds those: they are looked up).
func textFields(entity string, now, sent, edits Edits) []WaitingField {
	out := make([]WaitingField, 0, len(editFields[entity]))
	for _, f := range editFields[entity] {
		_, changed := edits[f.Name]
		w := WaitingField{Name: f.Name, Required: f.Required, Changed: changed}
		if !isRef(f.Name) {
			var inValue, inSent bool
			w.Value, inValue = shownText(f.Name, now[f.Name].Value)
			w.Sent, inSent = shownText(f.Name, sent[f.Name].Value)
			w.HidesMoney, w.Locked = inValue || inSent, inValue && f.Name == "description"
		}
		out = append(out, w)
	}
	return out
}

// sentStatus is a job's or placement's status in JobAdder's own word: Sent
// is only how HyPlug reads it.
func sentStatus(sent []byte) *string {
	word, _ := shownText("name", named(object(sent), "status"))
	return word
}

// textEdit is what setting a text field to typed makes of it: the edit it
// is now (none: as JobAdder sent it), or why it cannot be. checked is typed
// as HyPlug's own form would save it, wrong what that says is wrong.
func textEdit(entity string, f EditField, typed, checked *string, wrong string, now, sent *string) (edit Edit, none bool, why string) {
	t := strings.TrimSpace(ptr(typed))
	shown, hides := shownText(f.Name, now)
	shownSent, _ := shownText(f.Name, sent)
	same := func(v *string) bool { return t == strings.TrimSpace(ptr(v)) }
	switch {
	case same(shown) || same(now):
		return Edit{Value: now}, same(sent) || same(shownSent), ""
	case t == "" && f.Required:
		return Edit{}, false, "is required"
	case same(sent) || same(shownSent):
		return Edit{}, true, ""
	case hides && f.Name == "description":
		return Edit{}, false, "cannot be edited here: an amount of money was taken out of this text, and saving would lose it"
	case wrong != "":
		return Edit{}, false, wrong
	case ptr(checked) == ptr(sent):
		return Edit{}, true, ""
	case tooLong(ptr(checked), waitingLimits[entity][f.Name]):
		return Edit{}, false, fmt.Sprintf("must be at most %d characters", waitingLimits[entity][f.Name])
	case moneyTexts[f.Name] && strings.Contains(ptr(checked), redact.AmountRemoved):
		return Edit{}, false, "still says " + redact.AmountRemoved + ": take that out"
	}
	if _, money := shownText(f.Name, checked); money {
		return Edit{}, false, "has an amount of money in it: pay and fees are not edited here"
	}
	return Edit{Value: checked}, false, ""
}

func tooLong(s string, limit int) bool { return limit > 0 && len([]rune(s)) > limit }

// checkChoices says what is wrong with a company's fields that are chosen
// from a list: its category (the agency's), size and country.
func checkChoices(c CompanyIn, categories []Category) apperr.FieldErrors {
	var errs apperr.FieldErrors
	if k := ptr(c.Category); k != "" && !slices.ContainsFunc(categories, func(c Category) bool { return c.Key == k }) {
		errs.Add("category", "is not one of your company categories (Settings)")
	}
	if s := ptr(c.Size); s != "" && !slices.Contains([]string{"micro", "small", "medium", "large", "enterprise"}, s) {
		errs.Add("size", "must be micro, small, medium, large or enterprise")
	}
	if code := ptr(c.Country); code != "" && country.Code(code) != code {
		errs.Add("country", "is not a country's two-letter code")
	}
	return errs
}

// checkPlacement is a placement's own checks: the values tidied, and what
// is wrong by field.
func checkPlacement(v map[string]*string) (map[string]*string, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	out := map[string]*string{}
	for field, value := range v {
		out[field] = opt(strings.Join(strings.Fields(ptr(value)), " "))
	}
	for _, field := range []string{"startDate", "endDate"} {
		if d := out[field]; d != nil {
			if t, err := time.Parse(time.DateOnly, *d); err != nil || t.Year() < 1900 {
				errs.Add(field, "is not a date, e.g. 2016-02-01")
			}
		}
	}
	for field, allowed := range map[string][]string{"status": {"active", "cancelled"}, "type": {"permanent", "contract"}} {
		if s := ptr(out[field]); s != "" && !slices.Contains(allowed, s) {
			errs.Add(field, "must be "+strings.Join(allowed, " or "))
		}
	}
	days := "0"
	if d := out["guaranteeDays"]; d != nil {
		n, err := strconv.Atoi(*d)
		if err != nil || n < 0 || n > 365 {
			errs.Add("guaranteeDays", "must be 0 to 365")
		}
		days = strconv.Itoa(n)
	}
	out["guaranteeDays"] = &days
	return out, errs
}

// datesRunBackwards says what is wrong with a placement's dates, when one of
// them was changed: it is told of the end date, unless only the start was.
func datesRunBackwards(start, end *string, endChanged bool) (field, why string) {
	from, err1 := time.Parse(time.DateOnly, ptr(start))
	to, err2 := time.Parse(time.DateOnly, ptr(end))
	switch {
	case err1 != nil || err2 != nil || !to.Before(from):
		return "", ""
	case endChanged:
		return "endDate", "is before the start date"
	}
	return "startDate", "is after the end date, " + to.Format("2 Jan 2006") + ": change that too"
}
