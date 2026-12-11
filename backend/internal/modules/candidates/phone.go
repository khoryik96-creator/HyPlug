package candidates

// Phone numbers, kept in international (E.164) form.

import (
	"slices"
	"strings"

	"github.com/nyaruka/phonenumbers"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// NormalizePhone returns number in E.164 form (+60123456789), or false if it
// is not a valid phone number. A number that is none in region but is one
// with a "+" in front was typed without it (919860470944: +919860470944; 65
// 9123 4567: +6591234567, 1.176.3): only when it is long enough to be a whole
// international number (11 digits or more; 10 for a country next door) and starts with neither 0 (a
// local number) nor 1 (an 11-digit Chinese mobile would read as American).
// No country code starts with 0, so a "+" before a 0 was put on a local
// number by mistake ("(+016)4282034": +60164282034). Last, a number of a
// country next door written as its people do, without the country code
// (9123 4567 from Malaysia is a Singapore number, 1.176.3).
func NormalizePhone(number, region string) (string, bool) {
	e164, _, ok := ReadPhone(number, region)
	return e164, ok
}

// ReadPhone is NormalizePhone, and whether the number was read as one of a
// country next door's, written without its code.
func ReadPhone(number, region string) (e164 string, isNextDoor, ok bool) {
	if e164, ok := validPhone(number, region); ok {
		return e164, false, true
	}
	typed := strings.TrimSpace(number)
	if digits := withoutPlus(typed); digits >= 11 {
		if e164, ok := validPhone("+"+typed, region); ok {
			return e164, false, true
		}
	} else if digits == 10 {
		// Ten digits only as a number next door: an Indian mobile typed
		// without +91 (95123 45678) is no Myanmar number (1.176.4).
		if e164, ok := validPhone("+"+typed, region); ok && slices.Contains(nextDoor[strings.ToUpper(region)], regionOf(e164)) {
			return e164, false, true
		}
	}
	if local, ok := plusOnLocal(typed); ok {
		e164, ok := validPhone(local, region)
		return e164, false, ok
	}
	if !strings.HasPrefix(typed, "+") && !strings.HasPrefix(typed, "0") {
		for _, next := range nextDoor[strings.ToUpper(region)] {
			if e164, ok := validPhone(typed, next); ok {
				return e164, true, true
			}
		}
	}
	return "", false, false
}

// nextDoor are the countries whose numbers people in a region write without
// the country code, as at home: Singaporeans working with a Malaysian agency
// write 9123 4567, and Malaysians in Singapore 12-345 6789.
var nextDoor = map[string][]string{"MY": {"SG"}, "SG": {"MY"}}

// plusOnLocal is typed without its "+" when a 0 follows it, as in
// "+016-428 2034" or "(+016)4282034".
func plusOnLocal(typed string) (string, bool) {
	i := strings.Index(typed, "+")
	if i < 0 || strings.Trim(typed[:i], " (") != "" {
		return "", false
	}
	rest := strings.TrimLeft(typed[i+1:], " (")
	if !strings.HasPrefix(rest, "0") {
		return "", false
	}
	return typed[:i] + typed[i+1:], true
}

// withoutPlus is how many digits typed has when it may be an international
// number with its "+" left out (0 when it plainly is not).
func withoutPlus(typed string) int {
	if typed == "" || strings.ContainsAny(typed[:1], "+01") {
		return 0
	}
	digits := 0
	for _, r := range typed {
		if r >= '0' && r <= '9' {
			digits++
		}
	}
	return digits
}

// regionOf is the country of a number in E.164 form.
func regionOf(e164 string) string {
	parsed, err := phonenumbers.Parse(e164, "")
	if err != nil {
		return ""
	}
	return phonenumbers.GetRegionCodeForNumber(parsed)
}

func validPhone(number, region string) (string, bool) {
	parsed, err := phonenumbers.Parse(number, region)
	if err != nil || !phonenumbers.IsValidNumber(parsed) {
		return "", false
	}
	return phonenumbers.Format(parsed, phonenumbers.E164), true
}

// normalPhone is a phone number in international (E.164) form (nil when
// empty); one that cannot be read is said for field, as typed.
func normalPhone(v *string, field, region string, errs *apperr.FieldErrors) *string {
	v = trimmedOrNil(v)
	if v == nil {
		return nil
	}
	e164, ok := NormalizePhone(*v, region)
	if !ok {
		errs.Add(field, "is not a valid phone number; include the country code, e.g. +60 12 345 6789")
		return v
	}
	return &e164
}
