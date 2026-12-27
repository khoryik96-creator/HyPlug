package savedviews

// The saved_views rules, as plain functions on plain values: no database, no HTTP.

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

const (
	maxName  = 60
	maxQuery = 8000 // characters of what a view keeps, as JSON
	maxViews = 50   // of one list, for one person
)

// SavedView is one person's view of a list.
type SavedView struct {
	ID, Kind, Name string
	Query          map[string]any
	CreatedAt      time.Time
}

// cleanName trims and squeezes spaces, and checks the name is not blank.
func cleanName(name string, errs *apperr.FieldErrors) string {
	name = strings.Join(strings.Fields(name), " ")
	switch {
	case name == "":
		errs.Add("name", "is required")
	case len([]rune(name)) > maxName:
		errs.Add("name", "must be at most 60 characters")
	}
	return name
}

// written is what a view keeps, as it is stored.
func written(query map[string]any, errs *apperr.FieldErrors) []byte {
	if query == nil {
		query = map[string]any{}
	}
	out, err := json.Marshal(query)
	if err != nil || len([]rune(string(out))) > maxQuery || strings.Contains(string(out), `\u0000`) {
		errs.Add("query", "is too long to keep")
	}
	return out
}
