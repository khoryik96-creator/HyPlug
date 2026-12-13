package candidates

// Salary details, as plain rules (part of the domain, kept apart from
// domain.go for its size; tested in domain_test.go).

import (
	"strconv"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// Compensation holds salary details. Amounts are exact decimal strings.
type Compensation struct {
	SalaryNotes *string
	Version     int
	Current     *SalaryAmount
	Expected    *SalaryRange
	UpdatedAt   time.Time
}

// SalaryAmount is one figure, e.g. 8500.00 MYR per month.
type SalaryAmount struct {
	Description *string
	Amount      string
	Currency    string
	Period      string // hour | day | month | year
}

// SalaryRange is an expected salary: Min alone, or Min to Max.
type SalaryRange struct {
	Description *string
	Min         string
	Max         *string
	Currency    string
	Period      string
}

// ValidateCompensation checks salary details beyond what the contract's
// schemas check: an expected range must not run backwards.
func ValidateCompensation(current *SalaryAmount, expected *SalaryRange) apperr.FieldErrors {
	var errs apperr.FieldErrors
	if current != nil {
		if _, ok := Cents(current.Amount); !ok {
			errs.Add("currentSalary.amount", "must be an amount like 8500 or 8500.50")
		}
	}
	if expected != nil {
		lo, okMin := Cents(expected.Min)
		if !okMin {
			errs.Add("expectedSalary.min", "must be an amount like 8500 or 8500.50")
		}
		if expected.Max != nil {
			hi, okMax := Cents(*expected.Max)
			switch {
			case !okMax:
				errs.Add("expectedSalary.max", "must be an amount like 9000 or 9000.50")
			case okMin && hi < lo:
				errs.Add("expectedSalary.max", "must not be less than min")
			}
		}
	}
	return errs
}

// Cents converts a decimal string like "8500.5" to 850050 without floating
// point. It accepts up to 12 digits and 2 decimal places.
func Cents(s string) (int64, bool) {
	whole, frac, hasFrac := strings.Cut(s, ".")
	if whole == "" || len(whole) > 12 || (hasFrac && (frac == "" || len(frac) > 2)) {
		return 0, false
	}
	for len(frac) < 2 {
		frac += "0"
	}
	n, err := strconv.ParseInt(whole+frac, 10, 64)
	if err != nil || n < 0 || strings.ContainsAny(whole+frac, "+-") {
		return 0, false
	}
	return n, true
}
