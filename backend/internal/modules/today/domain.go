package today

// The today rules, as plain functions on plain values: no database, no HTTP.

import (
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// TodayMark is one today mark record.
type TodayMark struct {
	ID        string
	Name      string
	CreatedAt time.Time
}

// NormalizeName trims and squeezes spaces, and checks the name is not blank.
func NormalizeName(name string) (string, apperr.FieldErrors) {
	var errs apperr.FieldErrors
	name = strings.Join(strings.Fields(name), " ")
	if name == "" {
		errs.Add("name", "is required")
	}
	return name, errs
}
