package candidates

import (
	"context"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/khoryik96-creator/hiringplug/backend/internal/platform/apperr"
)

// FieldRules is what this module needs from the settings module: the
// fields a company made mandatory, and its list of sources.
type FieldRules interface {
	Mandatory(ctx context.Context, tx pgx.Tx, form string) ([]string, error)
	HasOption(ctx context.Context, tx pgx.Tx, list, key string) (bool, error)
}

// filled reports whether a profile has a value for a field (its API name).
func filled(p Profile, field string) bool {
	set := func(s *string) bool { return s != nil && *s != "" }
	switch field {
	case "email":
		return set(p.Email)
	case "phone":
		return set(p.Phone)
	case "nationality":
		return set(p.Nationality)
	case "residenceCountry":
		return set(p.ResidenceCountry)
	case "linkedinUrl":
		return set(p.LinkedinURL)
	case "location":
		return set(p.Location)
	case "currentTitle":
		return set(p.CurrentTitle)
	case "currentCompany":
		return set(p.CurrentCompany)
	case "industry":
		return set(p.Industry)
	case "source":
		return set(p.Source)
	case "noticePeriod":
		return p.NoticePeriod != nil
	case "workAuthorization":
		return p.WorkAuthorization != nil
	}
	return true
}

// MissingMandatory checks a company's mandatory fields: a new candidate
// (before nil) needs them all; a change may not empty one, so records from
// before a field became mandatory can still be edited.
func MissingMandatory(mandatory []string, before *Profile, after Profile) apperr.FieldErrors {
	var errs apperr.FieldErrors
	for _, f := range mandatory {
		if !filled(after, f) && (before == nil || filled(*before, f)) {
			errs.Add(f, "is mandatory in your company's settings")
		}
	}
	return errs
}

// listWords are the fields picked from the company's Settings lists, kept as
// their words: the field's API name, its list, and what the list is called.
var listWords = []struct{ field, list, name string }{
	{"specialization", "specialization", "Specialization"},
	{"skills", "it_skill", "IT skills"},
	{"certifications", "certification", "Professional certifications"},
}

// wordsOf are a profile's words in one of listWords' fields.
func wordsOf(p *Profile, field string) []string {
	if p == nil {
		return nil
	}
	switch field {
	case "specialization":
		if p.Specialization != nil && *p.Specialization != "" {
			return []string{*p.Specialization}
		}
		return nil
	case "skills":
		return p.Skills
	}
	return p.Certifications
}

// NotInLists are the words a change adds to fields picked from the company's
// lists (lists: list -> key -> label) that are not in them, ignoring case,
// one problem per field with all of its words, so one save says every one
// (a role that may not read the lists cannot tell which they are). A word
// the candidate already had may stay (it may have been removed from the list
// since), and hidden words are in the list. Pure: unit tested.
func NotInLists(lists map[string]map[string]string, before *Profile, after Profile) apperr.FieldErrors {
	var errs apperr.FieldErrors
	for _, f := range listWords {
		known := map[string]bool{}
		for key, label := range lists[f.list] {
			known[strings.ToLower(key)], known[strings.ToLower(label)] = true, true
		}
		for _, w := range wordsOf(before, f.field) {
			known[strings.ToLower(w)] = true
		}
		var unknown, quoted []string
		for _, w := range wordsOf(&after, f.field) {
			if !known[strings.ToLower(w)] {
				unknown, quoted = append(unknown, w), append(quoted, fmt.Sprintf("%q", w))
			}
		}
		if len(unknown) == 0 {
			continue
		}
		are := "is"
		if len(unknown) > 1 {
			are = "are"
		}
		errs = append(errs, apperr.FieldError{
			Field: f.field, Values: unknown,
			Message: fmt.Sprintf("%s %s not in your company's %s list (Settings)", strings.Join(quoted, ", "), are, f.name),
		})
	}
	return errs
}

// checkFields applies the company's settings to a person's change: its
// mandatory fields, a source from its list, and words from its lists.
func (s *Service) checkFields(ctx context.Context, tx pgx.Tx, before *Profile, after Profile) error {
	if s.rules == nil {
		return nil
	}
	mandatory, err := s.rules.Mandatory(ctx, tx, "candidate")
	if err != nil {
		return err
	}
	errs := MissingMandatory(mandatory, before, after)
	if src := after.Source; src != nil && (before == nil || before.Source == nil || *before.Source != *src) {
		ok, err := s.rules.HasOption(ctx, tx, "candidate_source", *src)
		if err != nil {
			return err
		}
		if !ok {
			errs.Add("source", "is not one of your company's sources (Settings)")
		}
	}
	if s.labels != nil && len(NotInLists(nil, before, after)) > 0 { // read the lists only for words not already there
		lists, err := s.labels.Labels(ctx, tx)
		if err != nil {
			return err
		}
		errs = append(errs, NotInLists(lists, before, after)...)
	}
	return errs.Err()
}
