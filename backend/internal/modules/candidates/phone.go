package candidates

// Phone numbers, kept in international (E.164) form.

import (
	"strings"

	"github.com/nyaruka/phonenumbers"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// NormalizePhone returns number in E.164 form (+60123456789), or false if it
// is not a valid phone number. A number that is none in region but is one
// with a "+" in front was typed without it (919860470944: +919860470944):
// only when it is long enough to be a whole international number (11 digits
// or more) and starts with neither 0 (a local number) nor 1 (an 11-digit
// Chinese mobile would read as American). No country code starts with 0, so
// a "+" before a 0 was put on a local number by mistake ("(+016)4282034":
// +60164282034).
func NormalizePhone(number, region string) (string, bool) {
	if e164, ok := validPhone(number, region); ok {
		return e164, true
	}
	typed := strings.TrimSpace(number)
	if withoutPlus(typed) {
		return validPhone("+"+typed, region)
	}
	if local, ok := plusOnLocal(typed); ok {
		return validPhone(local, region)
	}
	return "", false
}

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

// withoutPlus reports whether typed is plainly an international number with
// its "+" left out.
func withoutPlus(typed string) bool {
	if typed == "" || strings.ContainsAny(typed[:1], "+01") {
		return false
	}
	digits := 0
	for _, r := range typed {
		if r >= '0' && r <= '9' {
			digits++
		}
	}
	return digits >= 11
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
