package candidates

// Who set a candidate's current title, employer, industry, location, phone
// and name: a person (on the profile, a screening call) or a CV. A CV fills
// empty fields and keeps what a CV set up to date; it never changes what a
// person set. What it says against a person's value is kept as a suggestion
// ("CV says X · you set Y") until someone keeps theirs or uses the CV's. A
// field nobody is recorded for counts as the CV's (the values a candidate
// was added with), as before.

import (
	"context"
	"strings"
	"time"

	"github.com/khoryik96-creator/hiringplug/backend/internal/modules/candidates/internal/store"
)

const (
	byPerson = "person"
	byCV     = "cv"
)

// suggestedFields are the fields a CV keeps up to date, and so may suggest
// against a person's value; the name is only filled in (an imported CV), so
// a person's name is kept without a suggestion.
var suggestedFields = []string{"currentTitle", "currentCompany", "industry", "location", "phone"}

// sourcedFields are the fields whose setter is kept.
var sourcedFields = append(append([]string{}, suggestedFields...), "firstName", "lastName")

// CVSuggestion is what a CV says against a value a person set.
type CVSuggestion struct {
	Field       string
	Value       string
	DocumentID  string
	SuggestedAt time.Time
}

// fieldSources is who set each field, and the suggestions standing.
type fieldSources struct {
	person      map[string]bool
	declined    map[string]string // what a CV said that the person kept theirs against
	suggestions []CVSuggestion
}

func loadSources(ctx context.Context, q *store.Queries, id string) (fieldSources, error) {
	rows, err := q.FieldSources(ctx, id)
	out := fieldSources{person: map[string]bool{}, declined: map[string]string{}}
	for _, r := range rows {
		out.person[r.Field] = r.Source == byPerson
		if r.DeclinedValue != nil {
			out.declined[r.Field] = *r.DeclinedValue
		}
		if r.CvValue != nil && r.CvDocumentID != nil && r.SuggestedAt != nil {
			out.suggestions = append(out.suggestions, CVSuggestion{Field: r.Field, Value: *r.CvValue, DocumentID: *r.CvDocumentID, SuggestedAt: *r.SuggestedAt})
		}
	}
	return out, err
}

func (f fieldSources) suggestion(field string) *CVSuggestion {
	for i := range f.suggestions {
		if f.suggestions[i].Field == field {
			return &f.suggestions[i]
		}
	}
	return nil
}

// KeepPersons puts back, in after, every field a person set that a CV
// changed (person: by field), and returns what the CV said instead for the
// fields a CV may suggest, by field. A person's name is kept whole.
func KeepPersons(after *Profile, before Profile, person map[string]bool) map[string]string {
	said := map[string]string{}
	for _, f := range suggestedFields {
		now, was := cvText(after, f), cvText(&before, f)
		if !person[f] || sameValue(*now, *was) {
			continue
		}
		if *now != nil && strings.TrimSpace(**now) != "" {
			said[f] = **now
		}
		*now = *was
	}
	if person["firstName"] || person["lastName"] {
		after.FirstName, after.LastName = before.FirstName, before.LastName
	}
	return said
}

// changedFields are the sourced fields that differ between two profiles.
func changedFields(before, after Profile) []string {
	var out []string
	for _, f := range sourcedFields {
		switch f {
		case "firstName":
			if before.FirstName != after.FirstName {
				out = append(out, f)
			}
		case "lastName":
			if before.LastName != after.LastName {
				out = append(out, f)
			}
		default:
			if !sameValue(*cvText(&before, f), *cvText(&after, f)) {
				out = append(out, f)
			}
		}
	}
	return out
}

func sameValue(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

// markSetBy records who set the fields that changed (a person's change
// answers any suggestion on the field).
func markSetBy(ctx context.Context, q *store.Queries, id, source string, before, after Profile) error {
	for _, f := range changedFields(before, after) {
		if err := q.SetFieldSource(ctx, store.SetFieldSourceParams{CandidateID: id, Field: f, Source: source}); err != nil {
			return err
		}
	}
	return nil
}

// guardFromCV keeps a person's values out of what a CV would change (normal,
// as the rules leave it), keeps what the CV says against them as
// suggestions (when the CV is known: documentID), drops a suggestion the CV
// now agrees with, and records the CV as the setter of what it changes. It
// returns the fields suggested.
func guardFromCV(ctx context.Context, q *store.Queries, id, documentID string, before Profile, normal *Profile, cv Profile) ([]string, error) {
	sources, err := loadSources(ctx, q, id)
	if err != nil {
		return nil, err
	}
	said := KeepPersons(normal, before, sources.person)
	var suggested []string
	for _, f := range suggestedFields {
		if !sources.person[f] || documentID == "" {
			continue
		}
		if v, ok := said[f]; ok {
			standing := sources.suggestion(f)
			if (standing != nil && standing.Value == v && standing.DocumentID == documentID) || sources.declined[f] == clip(v, 300) {
				continue // said again: already suggested, or the person kept theirs against it
			}
			value := clip(v, 300)
			if err := q.SuggestFieldValue(ctx, store.SuggestFieldValueParams{
				CandidateID: id, Field: f, CvValue: &value, CvDocumentID: &documentID,
			}); err != nil {
				return nil, err
			}
			suggested = append(suggested, f)
		} else if sources.suggestion(f) != nil && sameText(*cvText(&cv, f), *cvText(&before, f)) {
			if _, err := q.ClearFieldSuggestion(ctx, store.ClearFieldSuggestionParams{CandidateID: id, Field: f}); err != nil {
				return nil, err
			}
		}
	}
	return suggested, markSetBy(ctx, q, id, byCV, before, *normal)
}

// keepMergedPersons records as a person's, on the kept candidate (keepID),
// each field a merge filled (before to after) with the duplicate's value
// (dup) that a person set there (dupSources), so a CV read later never
// changes it: a recruiter's fix survives merging the duplicate it was made on.
func keepMergedPersons(ctx context.Context, q *store.Queries, keepID string, dupSources fieldSources, dup, before, after Profile) error {
	for _, f := range changedFields(before, after) {
		if !dupSources.person[f] || f == "firstName" || f == "lastName" || !sameValue(*cvText(&after, f), *cvText(&dup, f)) {
			continue
		}
		if err := q.SetFieldSource(ctx, store.SetFieldSourceParams{CandidateID: keepID, Field: f, Source: byPerson}); err != nil {
			return err
		}
	}
	return nil
}

func clip(s string, n int) string {
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}
